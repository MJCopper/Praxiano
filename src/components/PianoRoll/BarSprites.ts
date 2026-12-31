import { Container, NineSliceSprite, Texture } from 'pixi.js'
import { hexToHsl } from './HitEffects'
import { edgeWaterfallBar, glowLayers, barRadius, shadeWaterfallBar } from './waterfallColor'

type Artwork = {
  texture: Texture; halo?: Texture; pad: number; cap: number; used: number
  color: number; tint: number; w: number; neon: boolean; quality: number; sounding: boolean
}

// Stretch only the middle. The gradient, rounded ends and halo are rasterised
// once per style at twice CSS resolution, regardless of the song's duration.
export class BarSprites {
  readonly whiteGlow = new Container()
  readonly blackGlow = new Container()
  readonly white = new Container()
  readonly black = new Container()
  private cache = new Map<string, Artwork>()
  private slots: Artwork[][] = [[], []]
  private frame = 0
  private counts = [0, 0, 0, 0]
  private pools: NineSliceSprite[][] = [[], [], [], []]

  private scale = 1

  begin(scale = 1) {
    this.scale = scale
    this.frame++
    this.counts.fill(0)
  }

  draw(black: boolean, x: number, y: number, width: number, height: number,
       color: number, halo: number, neon: boolean, sounding: boolean, glow: number,
       strength: number, alpha: number) {
    if (neon && width * this.scale >= 4) {
      const right = Math.round((x + width) * this.scale)
      x = Math.round(x * this.scale) / this.scale
      width = right / this.scale - x
    }
    // Approach changes only the halo sprite's opacity. Keep one pair of
    // textures per style instead of rasterising each brightness step.
    const quality = !glow ? 0 : sounding ? glow : 1
    const w = Math.ceil(width * 2)
    // During scrolling most pooled bars keep their artwork between frames.
    const layer = Number(black)
    const slots = this.slots[layer]
    const index = this.counts[layer]
    let art = slots[index]
    if (!art || art.color !== color || art.tint !== halo || art.w !== w ||
        art.neon !== neon || art.quality !== quality || art.sounding !== sounding) {
      art = slots[index] = this.artwork(color, halo, w, neon, quality, sounding, glow)
    }
    art.used = this.frame
    if (art.halo) this.place(art, art.halo, black ? 3 : 2, x, y, width, height, sounding ? alpha : alpha * strength)
    this.place(art, art.texture, Number(black), x, y, width, height, alpha)
  }

  private artwork(color: number, halo: number, w: number, neon: boolean, quality: number,
                  sounding: boolean, glow: number): Artwork {
    const key = color + '/' + halo + '/' + w + '/' + Number(neon) + '/' + quality + '/' + Number(sounding)
    let art = this.cache.get(key)
    if (!art) {
      const layers = glow === 0 ? [] : glowLayers(sounding, glow)
      const pad = layers[0]?.pad ?? 0
      const canvas = document.createElement('canvas')
      canvas.width = w + 4 * pad
      canvas.height = 32 + 4 * pad
      let ctx = canvas.getContext('2d')!
      ctx.scale(2, 2)
      const radius = barRadius(w / 2, 16)
      const contour = (p: number) => {
        ctx.beginPath()
        const left = pad - p, right = pad + w / 2 + p, bottom = pad + 16 + p
        const r = radius + p
        ctx.moveTo(left + r, left)
        ctx.arcTo(right, left, right, bottom, r)
        ctx.arcTo(right, bottom, left, bottom, r)
        ctx.arcTo(left, bottom, left, left, r)
        ctx.arcTo(left, left, right, left, r)
        ctx.closePath()
        ctx.fill()
      }
      ctx.fillStyle = '#' + halo.toString(16).padStart(6, '0')
      for (const layer of layers) {
        ctx.globalAlpha = layer.alpha * (sounding ? 1.75 : 1)
        contour(layer.pad)
      }
      let light: Texture | undefined
      if (pad) {
        ctx.globalAlpha = 1
        ctx.globalCompositeOperation = 'destination-out'
        contour(0)
        light = Texture.from(canvas, true)
        const face = document.createElement('canvas')
        face.width = canvas.width
        face.height = canvas.height
        ctx = face.getContext('2d')!
        ctx.scale(2, 2)
      }
      const gradient = ctx.createLinearGradient(pad, 0, pad + w / 2, 0)
      const { h, s } = hexToHsl(color)
      shadeWaterfallBar(gradient, h, neon, sounding, Math.min(1, s / .72))
      ctx.fillStyle = gradient
      contour(0)
      if (pad) edgeWaterfallBar(ctx, w / 2, 16, sounding)
      art = { color, tint: halo, w, neon, quality, sounding, texture: Texture.from(ctx.canvas, true), halo: light, pad, cap: (pad + Math.ceil(radius)) * 2, used: this.frame }
      this.cache.set(key, art)
    }
    return art
  }

  private place(art: Artwork, texture: Texture, layer: number, x: number, y: number, width: number, height: number, alpha: number) {
    const index = this.counts[layer]++
    let sprite = this.pools[layer][index]
    if (!sprite) {
      sprite = new NineSliceSprite({ texture, leftWidth: 0, rightWidth: 0 })
      sprite.scale.set(.5)
      this.pools[layer].push(sprite)
      const parent = layer === 0 ? this.white : layer === 1 ? this.black : layer === 2 ? this.whiteGlow : this.blackGlow
      parent.addChild(sprite)
    }
    sprite.visible = true
    if (sprite.texture !== texture) sprite.texture = texture
    if (sprite.topHeight !== art.cap) sprite.topHeight = sprite.bottomHeight = art.cap
    const targetWidth = (width + 2 * art.pad) * 2
    const targetHeight = Math.round((height + 2 * art.pad) * 200) / 100
    if (sprite.width !== targetWidth) sprite.width = targetWidth
    if (sprite.height !== targetHeight) sprite.height = targetHeight
    sprite.position.set(x - art.pad, y - art.pad)
    sprite.alpha = alpha
  }

  end() {
    for (let i = 0; i < this.pools.length; i++) {
      const pool = this.pools[i]
      while (pool.length > this.counts[i] + 64) pool.pop()!.destroy()
      for (let j = this.counts[i]; j < pool.length && pool[j].visible; j++) {
        pool[j].visible = false
        pool[j].texture = Texture.EMPTY
      }
    }
    for (let i = 0; i < 2; i++) this.slots[i].length = this.counts[i]
    // Never evict a texture still on screen, even in unusually dense scores.
    if (this.cache.size > 96) {
      for (const [key, art] of this.cache) {
        if (art.used === this.frame) continue
        art.halo?.destroy(true)
        art.texture.destroy(true)
        this.cache.delete(key)
        if (this.cache.size <= 64) break
      }
    }
  }

  destroy() {
    this.whiteGlow.destroy({ children: true })
    this.blackGlow.destroy({ children: true })
    this.white.destroy({ children: true })
    this.black.destroy({ children: true })
    for (const art of this.cache.values()) { art.halo?.destroy(true); art.texture.destroy(true) }
    this.slots.length = 0
    this.cache.clear()
  }
}
