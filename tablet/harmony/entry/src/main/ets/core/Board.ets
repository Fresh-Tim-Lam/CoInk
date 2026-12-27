// This module is independent of ArkUI. The interoperability tests execute the
// same codec, viewport and outbox against a disposable CoInk server.
export interface Stroke {
  type: string
  id: string
  color: string
  width: number
  p: number[][]
  text?: string
  textScale?: number
  artId?: string
}

interface Art {
  id: string
  withdrawn?: boolean
}

interface Sheet {
  id: string
  revision?: number
  name?: string
  answer?: string
  width?: number
  height?: number
  items: Stroke[]
  art?: Art[]
}

interface Message {
  agent?: string
  role?: string
  text: string
  createdAt?: string
}

interface Submission {
  agent?: string
  userComment?: string
  createdAt: string
  status: string
  batch?: string
}

interface Policy {
  agent: string
  mode: string
}

interface Course {
  id: string
  name: string
  agents?: string[]
  policies?: Policy[]
  messages: Message[]
  submissions: Submission[]
}

export interface Packet {
  type: string
  id?: string
  by?: string
  ticket?: string
  pages?: number
  course?: Course
  page?: Sheet
  pageIds?: string[]
  request?: string
  error?: string
  s?: Stroke
  from?: number
  revision?: number
}

interface InkPacket {
  type: string
  page: string
  revision: number
  op?: string
  s?: Stroke
  id?: string
  from?: number
  target?: string
}

interface Login {
  type: string
  name: string
  pages: number
  ink: number
  pageId?: string
  password?: string
  ticket?: string
}

interface Request {
  type: string
  action: string
  request: string
  sessionId: string
  originId: string
  originRevision: number
  textOnly: boolean
  agent: string
  text: string
  pageId?: string
}

export interface Row {
  label: string
  text: string
  time: string
}

// Only use plain WebSocket on the local network. Never put credentials
// in the URL, persisted preferences, navigation state or a query string.
export function endpoint(input: string): string {
  const value = input.trim().replace(/^http:\/\//i, '').replace(/\/$/, '')
  const parts = value.split(':')
  if (parts.length > 2 || (parts.length === 2 && !/^[0-9]{1,5}$/.test(parts[1]))) return ''
  const port = parts.length === 2 ? Number(parts[1]) : 4786
  const octets = parts[0].split('.')
  if (port < 1 || port > 65535 || octets.length !== 4) return ''
  for (const n of octets) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(n) || Number(n) > 255) return ''
  }
  const a = Number(octets[0]), b = Number(octets[1])
  if (a !== 10 && !(a === 192 && b === 168) && !(a === 172 && b >= 16 && b < 32)) return ''
  return parts[0] + ':' + port.toString()
}

export class Viewport {
  width: number = 1600
  height: number = 1100
  screenW: number = 1
  screenH: number = 1
  zoom: number = 1
  dx: number = 0
  dy: number = 0

  scale(): number {
    return Math.min(this.screenW / this.width, this.screenH / this.height) * this.zoom
  }

  left(): number { return (this.screenW - this.width * this.scale()) / 2 + this.dx }
  top(): number { return (this.screenH - this.height * this.scale()) / 2 + this.dy }

  reset(): void {
    this.zoom = 1
    this.dx = 0
    this.dy = 0
  }

  move(x: number, y: number, nextX: number, nextY: number, ratio: number): void {
    const old = this.zoom
    this.zoom = Math.max(0.5, Math.min(8, old * ratio))
    const factor = this.zoom / old
    this.dx = nextX - this.screenW / 2 - (x - this.screenW / 2 - this.dx) * factor
    this.dy = nextY - this.screenH / 2 - (y - this.screenH / 2 - this.dy) * factor
  }

  point(x: number, y: number, force: number): number[] {
    const u = (x - this.left()) / this.scale(), v = (y - this.top()) / this.scale()
    const pressure = force > 0 ? 0.45 + Math.min(1, force) * 1.1 : 1
    return [Math.round(u * 10) / 10, Math.round(v * 10) / 10, Math.round(pressure * 100) / 100]
  }

  inside(p: number[]): boolean {
    return p[0] >= 0 && p[1] >= 0 && p[0] <= this.width && p[1] <= this.height
  }
}

export class Board {
  sheet: string = ''
  name: string = ''
  revision: number = 0
  ids: string[] = []
  items: Stroke[] = []
  peers: Map<string, Stroke> = new Map<string, Stroke>()
  view: Viewport = new Viewport()
  session: string = ''
  workspace: string = ''
  agents: string[] = []
  private course?: Course
  private confirmed: Stroke[] = []
  private history: string[] = []
  private outbox: InkPacket[] = []
  private counter: number = 0
  private device: string = Math.floor(Math.random() * 1000000000).toString()

  nextId(): string {
    this.counter++
    return Date.now().toString() + '-' + this.device + '-' + this.counter.toString()
  }

  hello(password: string, ticket: string): string {
    const msg: Login = { type: 'hello', name: '鸿蒙平板', ink: 2, pages: 1 }
    if (this.sheet.length) msg.pageId = this.sheet
    if (ticket.length) msg.ticket = ticket
    else msg.password = password
    return JSON.stringify(msg)
  }

  // Rebase only edits which belong to this exact sheet and revision.
  // Keep incompatible edits out of the new sheet and report the conflict.
  load(sheet: Sheet, ids: string[]): boolean {
    const revision = sheet.revision ?? 0
    const changed = this.sheet !== sheet.id || this.revision !== revision
    if (changed) {
      this.view.reset()
      this.history = []
      this.peers.clear()
    }
    this.sheet = sheet.id
    this.name = sheet.name || (sheet.answer ? '手稿' : '自由画板')
    this.ids = ids
    this.revision = revision
    this.view.width = sheet.width || 1600
    this.view.height = sheet.height || 1100
    const hidden = (sheet.art ?? []).filter((art: Art) => art.withdrawn === true).map((art: Art) => art.id)
    this.items = sheet.items.filter((s: Stroke) => !s.artId || !hidden.includes(s.artId))
    this.confirmed = this.items.slice()
    const old = this.outbox.length
    this.outbox = this.outbox.filter((msg: InkPacket) => msg.page === sheet.id && msg.revision === revision)
    for (const msg of this.outbox) this.apply(msg)
    return old === this.outbox.length
  }

  updateCourse(c: Course): void {
    this.course = c
    this.workspace = c.name
    this.session = c.id
    const names = new Set<string>(c.agents ?? [])
    for (const m of c.messages) names.add(m.agent || 'Codex')
    for (const s of c.submissions) names.add(s.agent || 'Codex')
    for (const p of c.policies ?? []) if (p.mode === 'paused') names.delete(p.agent)
    this.agents = Array.from(names)
  }

  recent(agent: string): Row[] {
    const c = this.course
    if (!c || !agent.length) return []
    const rows: Row[] = []
    for (const m of c.messages) {
      if ((m.agent || 'Codex') === agent) {
        rows.push({ label: m.role === 'user' ? '我' : agent, text: m.text, time: m.createdAt || '' })
      }
    }
    for (const s of c.submissions) {
      if ((s.agent || 'Codex') !== agent) continue
      const status = s.status === 'replied' ? '已回复' : s.status === 'resolved' ? '已处理' : '已投递'
      rows.push({ label: '我 · ' + status, text: s.userComment || '手稿', time: s.createdAt })
    }
    return rows.sort((a: Row, b: Row) => a.time.localeCompare(b.time)).slice(-30)
  }

  ask(id: string, agent: string, text: string, attach: boolean): string {
    if (!this.session || !this.sheet || !this.agents.includes(agent) || !text.trim() ||
      text.length > 1500 || (attach && this.pending())) return ''
    const msg: Request = {
      type: 'study', action: 'request', request: id, sessionId: this.session,
      originId: this.sheet, originRevision: this.revision, textOnly: !attach, agent: agent, text: text.trim()
    }
    if (attach) msg.pageId = this.sheet
    return JSON.stringify(msg)
  }

  turn(step: number): string {
    if (!this.sheet || this.pending()) return ''
    const target = this.ids[this.ids.indexOf(this.sheet) + step]
    if (step !== 0 && !target) return ''
    const msg: InkPacket = { type: step === 0 ? 'new' : 'goto', page: this.sheet, revision: this.revision }
    if (step !== 0) msg.target = target
    return JSON.stringify(msg)
  }

  preview(s: Stroke, from: number): string {
    const part: Stroke = { id: s.id, type: 'pen', color: s.color, width: s.width, p: s.p.slice(from) }
    const msg: InkPacket = { type: 'preview', page: this.sheet, revision: this.revision, from: from, s: part }
    return JSON.stringify(msg)
  }

  end(): string {
    const msg: InkPacket = { type: 'end', page: this.sheet, revision: this.revision }
    return JSON.stringify(msg)
  }

  private apply(msg: InkPacket): void {
    if (msg.type === 'remove') {
      this.items = this.items.filter((s: Stroke) => s.id !== msg.id)
    } else if (msg.type === 'add' && msg.s) {
      const stroke = msg.s
      if (!this.items.some((s: Stroke) => s.id === stroke.id)) this.items.push(stroke)
    }
  }

  receive(raw: string): boolean {
    const m = JSON.parse(raw) as InkPacket
    if (m.page !== this.sheet || (m.revision ?? 0) !== this.revision) return false
    // Network order defines the permanent layer. Concurrent local strokes
    // stay on top until their own acknowledgements arrive.
    if (m.op) this.outbox = this.outbox.filter((item: InkPacket) => item.op !== m.op)
    this.items = this.confirmed
    this.apply(m)
    this.confirmed = this.items
    if (this.outbox.length) {
      this.items = this.confirmed.slice()
      for (const edit of this.outbox) this.apply(edit)
    }
    return true
  }

  commit(stroke: Stroke): string {
    const op: InkPacket = { type: 'add', page: this.sheet, revision: this.revision, op: this.nextId(), s: stroke }
    if (this.items === this.confirmed) this.items = this.confirmed.slice()
    this.history.push(stroke.id)
    this.outbox.push(op)
    this.apply(op)
    return JSON.stringify(op)
  }

  undo(): string {
    const id = this.history.pop()
    if (!id) return ''
    const op: InkPacket = { type: 'remove', page: this.sheet, revision: this.revision, op: this.nextId(), id: id }
    this.outbox.push(op)
    this.apply(op)
    return JSON.stringify(op)
  }

  pending(): number { return this.outbox.length }
  replay(): string[] { return this.outbox.map((msg: InkPacket) => JSON.stringify(msg)) }
}
