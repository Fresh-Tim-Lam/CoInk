import { Board, Stroke } from './Board'

// Keep the permanent layer independent of live pens. No network or bitmap readback
// is involved in the local pointer-move path.
export class Ink {
  paper: CanvasRenderingContext2D = new CanvasRenderingContext2D(new RenderingContextSettings(true))
  other: CanvasRenderingContext2D = new CanvasRenderingContext2D(new RenderingContextSettings(true))
  local: CanvasRenderingContext2D = new CanvasRenderingContext2D(new RenderingContextSettings(true))
  active?: Stroke
  private model: Board

  constructor(model: Board) {
    this.model = model
  }

  clear(ctx: CanvasRenderingContext2D): void {
    const v = this.model.view
    ctx.clearRect(0, 0, v.screenW, v.screenH)
  }

  draw(ctx: CanvasRenderingContext2D, stroke: Stroke, start: number = 0, end: number = stroke.p.length): void {
    const v = this.model.view
    const p = stroke.p
    ctx.save()
    ctx.translate(v.left(), v.top())
    ctx.scale(v.scale(), v.scale())
    ctx.beginPath()
    ctx.rect(0, 0, v.width, v.height)
    ctx.clip()
    ctx.strokeStyle = stroke.color
    ctx.fillStyle = stroke.color
    if (stroke.type === 'text') {
      const size = stroke.textScale ?? 1
      ctx.font = (26 * size).toString() + 'vp sans-serif'
      const lines = (stroke.text ?? '').split('\n')
      for (let i = 0; i < lines.length; i++) {
        ctx.fillText(lines[i], p[0][0], p[0][1] + i * size * 32)
      }
    } else {
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      for (let i = start; i < end; i++) {
        const b = p[i], a = i > 0 ? p[i - 1] : b, d = i + 1 < p.length ? p[i + 1] : b
        ctx.lineWidth = stroke.width * b[2]
        ctx.beginPath()
        ctx.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        ctx.quadraticCurveTo(b[0], b[1], (b[0] + d[0]) / 2 + 0.001, (b[1] + d[1]) / 2)
        ctx.stroke()
      }
    }
    ctx.restore()
  }

  repaint(): void {
    const v = this.model.view
    this.clear(this.paper)
    this.paper.fillStyle = '#FFFFFF'
    this.paper.fillRect(v.left(), v.top(), v.width * v.scale(), v.height * v.scale())
    for (const stroke of this.model.items) this.draw(this.paper, stroke)
    this.remote()
    this.clear(this.local)
    if (this.active) this.draw(this.local, this.active)
  }

  remote(): void {
    this.clear(this.other)
    this.model.peers.forEach((s: Stroke) => this.draw(this.other, s))
  }

  begin(p: number[], color: string, width: number): void {
    if (!this.model.view.inside(p)) return
    this.active = { id: this.model.nextId(), type: 'pen', p: [p], color: color, width: width }
    this.draw(this.local, this.active)
  }

  append(p: number[]): void {
    const s = this.active
    if (!s || s.p.length >= 39000 || !this.model.view.inside(p)) return
    const last = s.p[s.p.length - 1]
    if (p[0] === last[0] && p[1] === last[1]) return
    s.p.push(p)
    this.draw(this.local, s, s.p.length - 2, s.p.length - 1)
  }

  finish(cancel: boolean): string {
    const s = this.active
    this.active = undefined
    this.clear(this.local)
    if (!s || cancel) return this.model.end()
    this.draw(this.paper, s)
    return this.model.commit(s)
  }
}
