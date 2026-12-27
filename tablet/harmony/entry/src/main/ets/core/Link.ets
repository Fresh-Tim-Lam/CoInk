import { webSocket } from '@kit.NetworkKit'
import { Board, Packet } from './Board'

interface Headers {
  Origin: string
}

// A single transport owns retries. Never replay an Agent question automatically.
export class Link {
  private socket?: webSocket.WebSocket
  private retry: number = -1
  private attempts: number = 0
  private ticket: string = ''
  private address: string = ''
  private model: Board
  private handle: (packet: Packet, raw: string) => void
  private report: (message: string, locked: boolean) => void
  online: boolean = false

  constructor(board: Board, handle: (packet: Packet, raw: string) => void,
    report: (message: string, locked: boolean) => void) {
    this.model = board
    this.handle = handle
    this.report = report
  }

  send(json: string): void {
    if (!json || !this.online) return
    const ws = this.socket
    if (ws) this.write(ws, json)
  }

  private write(ws: webSocket.WebSocket, json: string): void {
    ws.send(json).then((ok: boolean) => {
      if (!ok) this.lost(ws, 0)
    }).catch(() => this.lost(ws, 0))
  }

  close(): void {
    clearTimeout(this.retry)
    const ws = this.socket
    this.socket = undefined
    this.online = false
    this.ticket = ''
    if (ws) ws.close().catch(() => {})
  }

  login(address: string, password: string): void {
    this.close()
    this.address = address
    this.attempts = 0
    this.open(password)
  }

  private lost(ws: webSocket.WebSocket, code: number): void {
    if (ws !== this.socket) return
    this.socket = undefined
    this.online = false
    ws.close().catch(() => {})
    if (code === 4003 || code === 4004 || !this.ticket || this.attempts >= 6) {
      this.ticket = ''
      const problem = code === 4003 ? '请核对连接密码或重新登录' :
        code === 4004 ? '电脑已断开连接' : '连接中断，请检查网络与电脑地址'
      this.report(problem, true)
      return
    }
    this.report('连接中断，正在重连', false)
    this.attempts++
    this.retry = setTimeout(() => this.open(''), Math.min(10000, this.attempts * 1500))
  }

  private open(password: string): void {
    const ws = webSocket.createWebSocket()
    this.socket = ws
    const headers: Headers = { Origin: 'http://' + this.address }
    ws.on('open', () => {
      if (this.socket !== ws) return
      this.write(ws, this.model.hello(password, this.ticket))
      password = ''
    })
    ws.on('message', (err, data: string | ArrayBuffer) => {
      if (this.socket !== ws || err || typeof data !== 'string') return
      try {
        const msg = JSON.parse(data) as Packet
        if (msg.type === 'hello') {
          if (msg.pages !== 1 || !msg.ticket) {
            this.close()
            this.report('请更新电脑端 CoInk 并通过局域网配对', true)
            return
          }
          this.ticket = msg.ticket
        }
        const joined = msg.type === 'state' && !this.online
        if (joined) {
          this.online = true
          this.attempts = 0
          this.report('已连接', false)
        }
        this.handle(msg, data)
        if (joined) for (const pending of this.model.replay()) this.send(pending)
      } catch (_) {
        this.close()
        this.report('同步数据异常，请重新连接', true)
      }
    })
    ws.on('close', (err, result) => this.lost(ws, result?.code ?? 0))
    ws.on('error', () => this.lost(ws, 0))
    ws.connect('ws://' + this.address + '/', { header: headers }).then((ok: boolean) => {
      if (!ok) this.lost(ws, 0)
    }).catch(() => this.lost(ws, 0))
  }
}
