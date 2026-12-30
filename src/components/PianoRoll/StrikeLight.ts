import { Container, Sprite, Texture } from 'pixi.js'
import { MIST_FRAMES, MIST_HEIGHT, MIST_PERIOD, MIST_WIDTH, paintMist } from './mistField'

export class StrikeLight {
  private sprite?: Sprite
  private veil?: Sprite
  private haze?: { ctx: CanvasRenderingContext2D; pixels: ImageData; frame: number }
  private key = ''

  constructor(private readonly stage: Container, private readonly index: number) {}

  show(width: number, y: number, left: number, right: number, neon: boolean, mist: boolean) {
    const key = left + '/' + right + '/' + neon + '/' + mist
    if (key !== this.key) {
      const canvas = document.createElement('canvas')
      canvas.width = 1024
      canvas.height = 80
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const pixels = ctx.createImageData(canvas.width, canvas.height)
      for (let x = 0; x < canvas.width; x++) {
        const u = x / (canvas.width - 1)
        const mix = u * u * (3 - 2 * u)
        const channel = (shift: number) =>
          ((left >> shift) & 255) * (1 - mix) + ((right >> shift) & 255) * mix
        const red = channel(16), green = channel(8), blue = channel(0)
        for (let row = 0; row < canvas.height; row++) {
          const h = 64 - row
          const offset = (row * canvas.width + x) * 4
          let alpha = neon ? 0.56 * Math.exp(-Math.abs(h) / 4) + 0.18 * Math.exp(-Math.abs(h) / 14) : 0
          if (mist && h > 0) alpha += 0.11 * Math.exp(-((h / 19) ** 2))
          pixels.data[offset] = red
          pixels.data[offset + 1] = green
          pixels.data[offset + 2] = blue
          pixels.data[offset + 3] = alpha * 255 * (h < 0 ? 1 + h / 15 : 1)
        }
      }
      ctx.putImageData(pixels, 0, 0)
      this.destroy()
      this.sprite = new Sprite(Texture.from(canvas, true))
      this.sprite.anchor.set(0, 0.8)
      this.sprite.blendMode = 'add'
      this.stage.addChildAt(this.sprite, this.index)
      if (mist) this.createMist(pixels)
      this.key = key
    }
    if (!this.sprite) return
    this.sprite.visible = true
    this.sprite.width = width
    this.sprite.height = Math.min(96, y * 0.36)
    this.sprite.y = y
    if (this.veil) {
      this.veil.visible = true
      this.veil.y = y
      this.veil.width = width
      this.veil.height = Math.min(110, y * 0.4)
    }
  }

  get moving() {
    return !!this.veil?.visible
  }

  private createMist(line: ImageData) {
    const canvas = document.createElement('canvas')
    canvas.width = MIST_WIDTH
    canvas.height = MIST_HEIGHT
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const pixels = ctx.createImageData(MIST_WIDTH, MIST_HEIGHT)
    for (let x = 0; x < MIST_WIDTH; x++) {
      const source = Math.round(x * (line.width - 1) / (MIST_WIDTH - 1)) * 4
      for (let i = x * 4; i < pixels.data.length; i += MIST_WIDTH * 4) {
        pixels.data[i] = line.data[source]
        pixels.data[i + 1] = line.data[source + 1]
        pixels.data[i + 2] = line.data[source + 2]
      }
    }
    this.haze = { ctx, pixels, frame: -1 }
    this.veil = new Sprite(Texture.from(canvas, true))
    this.veil.anchor.set(0, 1)
    this.veil.blendMode = 'add'
    this.stage.addChildAt(this.veil, this.index + 1)
  }

  update(now: number) {
    if (!this.veil?.visible || !this.haze) return
    const frame = Math.floor((now % MIST_PERIOD) * MIST_FRAMES / MIST_PERIOD)
    if (frame === this.haze.frame) return
    this.haze.frame = frame
    const { ctx, pixels } = this.haze
    paintMist(pixels.data, frame)
    ctx.putImageData(pixels, 0, 0)
    this.veil.texture.source.update()
  }

  hide() {
    if (this.veil) this.veil.visible = false
    if (this.sprite) this.sprite.visible = false
  }

  destroy() {
    this.veil?.destroy({ texture: true, textureSource: true })
    this.veil = undefined
    this.haze = undefined
    this.sprite?.destroy({ texture: true, textureSource: true })
    this.sprite = undefined
    this.key = ''
  }
}
