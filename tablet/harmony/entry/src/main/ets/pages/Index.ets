import { Board, endpoint, Packet, Row as ChatRow, Stroke } from '../core/Board'
import { Link } from '../core/Link'
import { Ink } from '../core/Ink'

@Entry
@Component
struct Index {
  private board: Board = new Board()
  private ink: Ink = new Ink(this.board)
  private link: Link = new Link(this.board,
    (m: Packet, raw: string) => this.receive(m, raw),
    (message: string, locked: boolean) => this.connection(message, locked))
  private palette: string[] = ['#243632', '#167E6A', '#4374D9', '#E66455', '#F1A827']
  private penId: number = -1
  private lastSample: number[] = []
  private previous: number[] = []
  private previousCount: number = 0
  private sentPoints: number = 0
  private previewAt: number = 0
  private request: string = ''
  private responseTimer: number = -1
  private turnTimer: number = -1
  private bottom: Scroller = new Scroller()

  @State address: string = ''
  @State password: string = ''
  @State locked: boolean = true
  @State connecting: boolean = false
  @State status: string = ''
  @State online: boolean = false
  @State pending: number = 0
  @State title: string = ''
  @State position: number = 1
  @State total: number = 1
  @State turning: boolean = false
  @State zoom: number = 100
  @State color: string = '#243632'
  @State weight: number = 4
  @State finger: boolean = false
  @State chat: boolean = false
  @State agent: string = ''
  @State agents: string[] = []
  @State messages: ChatRow[] = []
  @State text: string = ''
  @State attached: boolean = false
  @State sending: boolean = false
  @State delivery: string = ''

  aboutToDisappear(): void {
    this.link.close()
    clearTimeout(this.responseTimer)
    clearTimeout(this.turnTimer)
  }

  private login(): void {
    const server = endpoint(this.address)
    if (!server) {
      this.status = '请输入局域网 IPv4 地址和端口，例如 192.168.1.8:4786'
      return
    }
    if (!this.password.length || this.connecting) return
    this.address = server
    this.connecting = true
    this.status = '正在连接电脑…'
    this.link.login(server, this.password)
    this.password = ''
  }

  private connection(message: string, locked: boolean): void {
    this.status = message
    this.online = this.link.online
    this.connecting = false
    this.locked = locked
    this.sentPoints = 0
    this.board.peers.clear()
    if (!this.online) {
      this.turning = false
      if (this.sending) this.uncertain()
      if (this.ink.active && locked) this.finish(false)
      if (!locked) this.ink.remote()
    }
  }

  private refreshChat(): void {
    this.messages = this.board.recent(this.agent)
    if (this.chat) setTimeout(() => this.bottom.scrollEdge(Edge.Bottom), 30)
  }

  private receive(m: Packet, raw: string): void {
    if (m.type === 'study' && m.course) {
      const changed = this.board.session !== m.course.id
      this.board.updateCourse(m.course)
      this.agents = this.board.agents
      if (changed || !this.agents.includes(this.agent)) {
        this.agent = this.agents.length === 1 ? this.agents[0] : ''
        this.attached = false
      }
      if (this.chat) this.refreshChat()
      return
    }
    if (m.type === 'result' && this.request && m.request === this.request) {
      clearTimeout(this.responseTimer)
      this.sending = false
      this.request = ''
      this.delivery = m.error || '已投递'
      if (!m.error) {
        this.text = ''
        this.attached = false
      }
      return
    }
    if (m.type === 'state' && m.page && m.pageIds) {
      const pageChanged = this.board.sheet !== m.page.id || this.board.revision !== (m.page.revision ?? 0)
      if (pageChanged) {
        this.ink.active = undefined
        this.penId = -1
        this.previousCount = 0
        this.attached = false
      }
      if (!this.board.load(m.page, m.pageIds)) this.status = '原页已变更，未同步的笔迹没有写到其他页'
      this.title = this.board.workspace + '  /  ' + this.board.name
      this.zoom = Math.round(this.board.view.zoom * 100)
      this.position = m.pageIds.indexOf(m.page.id) + 1
      this.total = m.pageIds.length
      this.pending = this.board.pending()
      this.turning = false
      clearTimeout(this.turnTimer)
      this.ink.repaint()
      return
    }
    if (m.type === 'preview' && m.by && m.s) {
      const old = this.board.peers.get(m.by)
      if (!m.from) this.board.peers.set(m.by, m.s)
      else if (old && old.id === m.s.id && old.p.length === m.from) {
        for (const p of m.s.p) old.p.push(p)
      }
      this.ink.remote()
      return
    }
    if (m.type === 'end' && m.by && this.board.peers.delete(m.by)) this.ink.remote()
    if (m.type !== 'add' && m.type !== 'remove') return
    const before = this.board.items.length
    if (!this.board.receive(raw)) return
    this.pending = this.board.pending()
    if (m.by && this.board.peers.delete(m.by)) this.ink.remote()
    if (m.type === 'remove' || (this.pending > 0 && this.board.items.length > before)) this.ink.repaint()
    else if (m.s && this.board.items.length > before) this.ink.draw(this.ink.paper, m.s)
  }

  private uncertain(): void {
    clearTimeout(this.responseTimer)
    this.sending = false
    this.request = ''
    this.delivery = '未收到确认，重发前请查看会话'
  }

  private sendQuestion(): void {
    if (!this.online || this.sending || this.ink.active || this.turning) return
    const id = this.board.nextId()
    const msg = this.board.ask(id, this.agent, this.text, this.attached)
    if (!msg) {
      this.delivery = '请先选择接收人、输入文字，并等待笔迹同步'
      return
    }
    this.sending = true
    this.request = id
    this.delivery = '投递中…'
    this.link.send(msg)
    this.responseTimer = setTimeout(() => this.uncertain(), 18000)
  }

  private turn(step: number): void {
    if (!this.online || this.ink.active || this.turning || this.sending) return
    const json = this.board.turn(step)
    if (!json) return
    this.turning = true
    this.link.send(json)
    this.turnTimer = setTimeout(() => {
      this.turning = false
      this.status = '翻页未确认，请检查连接'
    }, 8000)
  }

  private preview(): void {
    const stroke = this.ink.active
    if (!stroke || !this.online || Date.now() < this.previewAt || stroke.p.length === this.sentPoints) return
    this.link.send(this.board.preview(stroke, this.sentPoints))
    this.sentPoints = stroke.p.length
    this.previewAt = Date.now() + 36
  }

  private finish(cancel: boolean): void {
    this.penId = -1
    this.link.send(this.ink.finish(cancel))
    this.pending = this.board.pending()
  }

  private touch(event: TouchEvent): void {
    if (!this.board.sheet || this.turning || !event.changedTouches.length) return
    const t = event.changedTouches[0]
    const v = this.board.view
    const pen = event.sourceTool === SourceTool.Pen
    const down = event.type === TouchType.Down
    const move = event.type === TouchType.Move
    const count = event.touches.length
    if (this.ink.active && t.id !== this.penId) {
      if (pen && down) this.finish(true)
      else if (!this.finger || !down || count < 2) return
      else this.finish(true)
    }
    if (this.ink.active || pen || (this.finger && count === 1 && down)) {
      const p = v.point(t.x, t.y, event.pressure)
      if (down && !this.ink.active) {
        this.ink.begin(p, this.color, this.weight)
        if (!this.ink.active) return
        this.penId = t.id
        this.previousCount = 0
        this.sentPoints = 0
        this.previewAt = 0
      } else if (this.ink.active && t.id === this.penId) {
        if ((!event.pressure || !move) && this.lastSample.length) p[2] = this.lastSample[2]
        if (event.type !== TouchType.Cancel) this.ink.append(p)
        if (!move) {
          this.finish(event.type === TouchType.Cancel)
          return
        }
      }
      this.lastSample = p
      this.preview()
      return
    }

    // Finger motion stays local. Rebase the gesture when the finger count changes.
    if (!count || count > 2 || (!move && !down)) {
      this.previousCount = 0
      return
    }
    const a = event.touches[0], b = count > 1 ? event.touches[1] : a
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2
    const d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
    if (move && count === this.previousCount) {
      const last = this.previous
      v.move(last[0], last[1], x, y, d / last[2])
      this.zoom = Math.round(v.zoom * 100)
      this.ink.repaint()
    }
    this.previousCount = count
    this.previous = [x, y, d]
  }

  @Builder
  private welcome() {
    Column({ space: 16 }) {
      Text('CoInk').fontSize(36).fontWeight(FontWeight.Bold).fontColor('#106658')
      Text('连接电脑').fontSize(22).fontWeight(FontWeight.Medium)
      Text('电脑和平板连接同一网络，在电脑端点「连接平板」。')
        .fontSize(14).fontColor('#506862')
      TextInput({ placeholder: '电脑 IP 及端口', text: this.address })
        .enabled(!this.connecting && !this.pending).onChange((s: string) => this.address = s)
      TextInput({ placeholder: '局域网连接密码', text: this.password })
        .type(InputType.Password).enabled(!this.connecting)
        .onChange((s: string) => this.password = s).onSubmit(() => this.login())
      Button(this.connecting ? '正在连接…' : '进入画板')
        .width('100%').height(48).backgroundColor('#106658').onClick(() => this.login())
        .enabled(!this.connecting && this.password.length > 0)
      Text(this.status).fontSize(14).fontColor('#99602A')
      if (this.pending) {
        Text('有未同步的笔迹，请重新连接原电脑。').fontSize(14).fontColor('#99602A')
      }
    }
    .width('88%').constraintSize({ maxWidth: 450 }).backgroundColor(Color.White)
    .borderRadius(24).padding(32)
  }

  @Builder
  private chip(label: string, selected: boolean, action: () => void) {
    Button(label, { type: ButtonType.Capsule })
      .fontSize(15).fontColor(selected ? '#FFFFFF' : '#165E54')
      .height(40).backgroundColor(selected ? '#106658' : '#EDF5F2')
      .onClick(action)
  }

  @Builder
  private header() {
    Row({ space: 14 }) {
      Text('CoInk').fontColor('#11675A').fontSize(24).fontWeight(FontWeight.Bold)
      Text(this.title).layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      Text(this.pending ? '待同步 ' + this.pending.toString() + ' 笔' : this.status)
        .fontSize(13).fontColor(this.online && !this.pending ? '#106658' : '#A06127')
        .constraintSize({ maxWidth: '34%' })
      this.chip('会话', this.chat, () => {
        if (this.ink.active) return
        this.chat = !this.chat
        if (this.chat) this.refreshChat()
      })
      this.chip('断开', false, () => {
        if (this.pending || this.sending || this.ink.active) {
          this.status = '请等待本次操作同步'
          return
        }
        this.link.close()
        this.locked = true
        this.online = false
        this.status = ''
        this.text = ''
        this.agent = ''
        this.attached = false
        this.chat = false
        this.delivery = ''
        this.board.sheet = ''
        this.board.session = ''
        this.board.items = []
        this.board.peers.clear()
      })
    }.width('100%').height(64).padding({ left: 22, right: 16 }).backgroundColor(Color.White)
  }

  @Builder
  private sidebar() {
    Column({ space: 12 }) {
      Scroll() {
        Row({ space: 6 }) {
          ForEach(this.agents, (name: string) => {
            this.chip(name, this.agent === name, () => {
              if (this.sending) return
              this.agent = name
              this.delivery = ''
              this.refreshChat()
            })
          }, (name: string) => name)
        }
      }.scrollable(ScrollDirection.Horizontal).width('100%').align(Alignment.Start)
      if (!this.agent) {
        Text(this.agents.length ? '选择这次对话的 Agent' : '请先在电脑端接入 Agent')
          .fontSize(15).fontColor('#627A74')
      }
      List({ space: 14, scroller: this.bottom }) {
        ForEach(this.messages, (item: ChatRow) => {
          ListItem() {
            Column({ space: 6 }) {
              Text(item.label).fontSize(13).fontWeight(FontWeight.Medium).fontColor('#106658')
              Text(item.text).fontSize(16).lineHeight(24).fontColor('#203C36').copyOption(CopyOptions.InApp)
            }.width('100%').alignItems(HorizontalAlign.Start)
          }
        })
      }.layoutWeight(1).width('100%')
      TextArea({ placeholder: '输入问题…', text: this.text }).height(92).fontSize(16)
        .maxLength(1500).enabled(!this.sending).onChange((s: string) => this.text = s)
      Row() {
        this.chip(this.attached ? '已附本页' : '附上本页', this.attached, () => {
          if (!this.sending) this.attached = !this.attached
        })
        Blank()
        Button(this.sending ? '发送中' : '发送').height(40).backgroundColor('#106658')
          .enabled(this.online && !this.sending && this.agent.length > 0 && this.text.trim().length > 0)
          .onClick(() => this.sendQuestion())
      }.width('100%')
      if (this.delivery) {
        Text(this.delivery).fontColor('#506862').fontSize(13)
      }
    }
    .width('34%').constraintSize({ maxWidth: 420, minWidth: 242 }).height('100%')
    .padding(14).backgroundColor(Color.White)
  }

  @Builder
  private toolbar() {
    Scroll() {
      Row({ space: 10 }) {
        this.chip(this.finger ? '手指书写' : '手指移动', this.finger, () => {
          if (!this.ink.active) this.finger = !this.finger
        })
        ForEach(this.palette, (c: string) => {
          Button('', { type: ButtonType.Circle }).width(36).height(36).backgroundColor(c)
            .border({ color: '#FFFFFF', width: 3 })
            .outline({ color: c, width: this.color === c ? 2 : 0, radius: 18 })
            .accessibilityText('笔色 ' + c).onClick(() => this.color = c)
        }, (c: string) => c)
        this.chip(this.weight === 4 ? '中' : this.weight === 2 ? '细' : '粗', false, () => {
          this.weight = this.weight === 4 ? 7 : this.weight === 7 ? 2 : 4
        })
        this.chip('撤销', false, () => {
          if (this.ink.active || this.turning) return
          this.link.send(this.board.undo())
          this.pending = this.board.pending()
          this.ink.repaint()
        })
      }.padding(8)
    }.width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
  }

  @Builder
  private desk() {
    Column() {
      this.toolbar()
      Stack() {
        Canvas(this.ink.paper).width('100%').height('100%').onReady(() => this.ink.repaint())
        Canvas(this.ink.other).width('100%').height('100%').onReady(() => this.ink.remote())
        Canvas(this.ink.local).width('100%').height('100%')
          .onAreaChange((oldSize: Area, size: Area) => {
            this.board.view.screenW = Math.max(1, Number(size.width))
            this.board.view.screenH = Math.max(1, Number(size.height))
            this.ink.repaint()
          })
          .onTouch((event: TouchEvent) => this.touch(event))
      }.width('100%').layoutWeight(1).clip(true)
      Row({ space: 8 }) {
        Button('‹').fontSize(23).width(44).height(40).backgroundColor('#106658')
          .enabled(this.position > 1 && !this.pending && !this.turning).onClick(() => this.turn(-1))
        Text(this.position.toString() + ' / ' + this.total.toString()).fontColor('#245448')
        Button('›').fontSize(23).width(44).height(40).backgroundColor('#106658')
          .enabled(this.position < this.total && !this.pending && !this.turning).onClick(() => this.turn(1))
        this.chip('＋ 新页', false, () => this.turn(0))
        Blank()
        this.chip(this.zoom.toString() + '%', false, () => {
          if (this.ink.active) return
          this.board.view.reset()
          this.zoom = 100
          this.ink.repaint()
        })
      }.width('100%').height(64)
    }.layoutWeight(1).height('100%').padding({ left: 14, right: 14 })
  }

  build() {
    Stack() {
      if (this.locked) {
        this.welcome()
      } else {
        Column() {
          this.header()
          Row() {
            if (this.chat) {
              this.sidebar()
            }
            this.desk()
          }.layoutWeight(1).width('100%')
        }.width('100%').height('100%')
      }
    }.width('100%').height('100%').backgroundColor('#F2F6F4')
  }
}
