import { Container, Graphics, Rectangle, Sprite, Texture } from 'pixi.js'

type Page = { ctx: CanvasRenderingContext2D; texture: Texture; x: number; y: number; row: number; dirty: boolean }
type Stamp = { texture: Texture; width: number; height: number }

// Pack text into small texture pages on demand. The note layer moves as one
// unit between window rebuilds. Bar numbers reuse a separate sprite pool.
export class RollLabels {
  readonly layer = new Container()
  private readonly notes = new Container()
  private readonly bars = new Container()
  private readonly clip = new Graphics()
  private readonly cache = new Map<string, Stamp>()
  private readonly pages: Page[] = []
  private dpr = 1
  private noteCount = 0
  private barCount = 0
  private width = 0
  private height = 0

  constructor() {
    this.layer.addChild(this.notes, this.bars, this.clip)
  }

  resize(dpr: number) {
    const scale = Math.min(3, dpr)
    if (scale !== this.dpr) this.clear()
    this.dpr = scale
  }

  begin(width: number, height: number, shared: boolean) {
    // Reclaim old pages only when all retained labels are being replaced.
    if (this.cache.size > 192) this.clear()
    if (width !== this.width || height !== this.height) {
      this.width = width
      this.height = height
      this.clip.clear().rect(0, 0, width, height).fill(0xffffff)
    }
    if (shared !== !!this.layer.mask) this.layer.mask = shared ? this.clip : null
    this.clip.visible = shared
    this.noteCount = 0
    this.scroll(0)
  }

  scroll(dy: number) {
    this.notes.y = Math.round(dy * this.dpr) / this.dpr
    this.barCount = 0
  }

  moveBars(dy: number) {
    this.bars.y = dy
  }

  private place(w: number, h: number) {
    let page = this.pages.at(-1)
    if (page && page.x + w + 1 > page.ctx.canvas.width) {
      page.x = 1
      page.y += page.row + 2
      page.row = 0
    }
    if (!page || page.y + h + 1 > page.ctx.canvas.height) {
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(512, w + 2)
      canvas.height = 256
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      page = { ctx, texture: Texture.from(canvas, true), x: 1, y: 1, row: 0, dirty: false }
      this.pages.push(page)
    }
    return page
  }

  private measure = document.createElement('canvas').getContext('2d')
  private prepare(text: string, font: string, foreground: string, background?: string) {
    const id = text + '|' + font + '|' + foreground + '|' + (background ?? '')
    const cached = this.cache.get(id)
    if (cached) return cached
    if (!this.measure) return
    this.measure.font = font
    const width = Math.min(256, Math.ceil(this.measure.measureText(text).width) + 8)
    const height = background ? 16 : 20
    const w = Math.ceil(width * this.dpr), h = Math.ceil(height * this.dpr)
    const page = this.place(w, h)
    if (!page) return
    const { ctx, x, y } = page
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(this.dpr, this.dpr)
    ctx.beginPath()
    ctx.rect(0, 0, width, height)
    ctx.clip()
    ctx.font = font
    if (background) {
      ctx.fillStyle = background
      ctx.beginPath()
      if (ctx.roundRect) ctx.roundRect(0, 0, width, height, 3)
      else ctx.rect(0, 0, width, height)
      ctx.fill()
      ctx.fillStyle = foreground
      ctx.fillText(text, 4, 13)
    } else {
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.lineWidth = 3
      ctx.strokeStyle = 'rgba(0,0,0,0.75)'
      ctx.fillStyle = foreground
      ctx.strokeText(text, width/2, height/2)
      ctx.fillText(text, width/2, height/2)
    }
    ctx.restore()
    const texture = new Texture({ source: page.texture.source, frame: new Rectangle(x, y, w, h) })
    const stamp = { texture, width, height }
    this.cache.set(id, stamp)
    page.x += w + 2
    page.row = Math.max(page.row, h)
    page.dirty = true
    return stamp
  }

  draw(text: string, x: number, y: number, font: string, color: string, bg?: string, alpha = 1) {
    const item = this.prepare(text, font, color, bg)
    if (!item) return
    const pool = bg ? this.bars : this.notes
    const index = bg ? this.barCount++ : this.noteCount++
    const sprite = (pool.children[index] as Sprite | undefined) ?? pool.addChild(new Sprite())
    sprite.visible = true
    sprite.texture = item.texture
    sprite.scale.set(1 / this.dpr)
    sprite.alpha = alpha
    sprite.x = Math.round((bg ? x : x - item.width / 2) * this.dpr) / this.dpr
    sprite.y = Math.round((bg ? y : y - item.height / 2) * this.dpr) / this.dpr
  }

  finish() {
    for (const page of this.pages) if (page.dirty) {
      page.texture.source.update()
      page.dirty = false
    }
    for (let i = this.noteCount; i < this.notes.children.length && this.notes.children[i].visible; i++)
      this.notes.children[i].visible = false
    for (let i = this.barCount; i < this.bars.children.length && this.bars.children[i].visible; i++)
      this.bars.children[i].visible = false
    this.layer.visible = !!(this.noteCount || this.barCount)
  }

  private clear() {
    for (const pool of [this.notes, this.bars]) for (const sprite of pool.removeChildren()) sprite.destroy()
    for (const item of this.cache.values()) item.texture.destroy(false)
    for (const page of this.pages) page.texture.destroy(true)
    this.pages.length = 0
    this.cache.clear()
  }

  destroy() {
    this.clear()
    this.layer.destroy({ children: true })
  }
}
