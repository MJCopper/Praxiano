import { Container, Graphics, Sprite, Texture } from 'pixi.js'
import { AdvancedBloomFilter } from 'pixi-filters'
import { curves, EffectClock } from './effectClock'
import type { HitEffectPattern } from '../../types'


// ── Note-hit visual effects (Phase 2) — additive layer over the falling
// notes. The shared queue supplies playback, live input, and accepted
// practice hits to the active view.
const GRAVITY_PX_PER_S2 = 220

// ── Small color helpers — hex int <-> HSL, for the color-shifting effects.
export function hexToHsl(hex: number): { h: number; s: number; l: number } {
  const r = ((hex >> 16) & 0xff) / 255, g = ((hex >> 8) & 0xff) / 255, b = (hex & 0xff) / 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  let h = 0, s = 0
  const l = (max + min) / 2
  const d = max - min
  if (d !== 0) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0))
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
  }
  return { h, s, l }
}

export interface BloomParams {
  threshold: number  // 0-1 — how bright a pixel must be before it blooms
  intensity: number  // bloomScale — glow strength
  spread: number     // blur — halo radius
}

export class HitEffectsRenderer {
  private container: Container
  private readonly clock = new EffectClock()
  private destroyed = false
  private softTexture?: Texture
  private readonly shapes: Graphics[] = []
  private readonly lights: Sprite[] = []
  private bloom: AdvancedBloomFilter

  constructor(stage: Container) {
    this.container = new Container()
    // ── Real bloom (pixi-filters' AdvancedBloomFilter — luminance-threshold
    // extract, blur, additive composite), applied once to the whole effects
    // container rather than per-effect-instance. Same technique three.js's
    // UnrealBloomPass uses; this gets most of that visual quality without a
    // second WebGL rendering pipeline. Official PixiJS-team package, direct
    // v8 peer-dep compat — see chat for the research behind this choice.
    this.bloom = new AdvancedBloomFilter({ threshold: 0.4, bloomScale: 1.5, blur: 4 })
    this.container.filters = [this.bloom]
    this.container.visible = false
    stage.addChild(this.container)
  }

  setBloomParams(params: BloomParams): void {
    if (this.bloom.threshold !== params.threshold) this.bloom.threshold = params.threshold
    if (this.bloom.bloomScale !== params.intensity) this.bloom.bloomScale = params.intensity
    if (this.bloom.blur !== params.spread) this.bloom.blur = params.spread
  }

  private limit = 96
  setBudget(limit: number, bloom: boolean) {
    this.limit = limit
    if (this.bloom.enabled !== bloom) this.bloom.enabled = bloom
  }

  get count() { return this.clock.count }
  get animating(): boolean { return this.clock.count > 0 }

  update(now: number): void {
    if (!this.animating) return
    this.clock.update(now)
    this.container.visible = this.animating
  }

  private add(x: number, y: number, start: number, duration: number,
              ease: (t: number) => number,
              draw: (g: Graphics, t: number, ms: number) => void): Graphics {
    const g = this.shapes.pop() ?? new Graphics()
    g.alpha = 1
    g.x = x
    g.y = y
    g.blendMode = 'add'
    this.container.addChild(g)
    this.clock.add({
      start, duration, ease,
      draw: (t, ms) => draw(g, t, ms),
      dispose: () => {
        if (this.shapes.length >= 96) return g.destroy()
        g.removeFromParent()
        g.clear()
        this.shapes.push(g)
      },
    })
    return g
  }

  // One feathered mask per renderer. Transform and tint sprites rather than
  // rebuilding paths or running a blur filter for every wisp on every frame.
  private light(color: number, start: number, duration: number,
                draw: (sprite: Sprite, t: number) => void) {
    if (!this.softTexture) {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 96
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const gradient = ctx.createRadialGradient(48, 48, 0, 48, 48, 48)
      gradient.addColorStop(0, '#ffffffff')
      gradient.addColorStop(0.25, '#ffffffad')
      gradient.addColorStop(0.55, '#ffffff40')
      gradient.addColorStop(1, '#ffffff00')
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, 96, 96)
      this.softTexture = Texture.from(canvas, true)
    }
    const sprite = this.lights.pop() ?? new Sprite(this.softTexture)
    sprite.rotation = 0
    sprite.anchor.set(0.5)
    sprite.blendMode = 'add'
    sprite.tint = color
    sprite.alpha = 0
    this.container.addChild(sprite)
    this.clock.add({
      start, duration, ease: curves.linear,
      draw: t => draw(sprite, t),
      dispose: () => {
        sprite.removeFromParent()
        if (this.lights.length < 96) this.lights.push(sprite)
        else sprite.destroy()
      },
    })
  }

  private neon(x: number, y: number, color: number, now: number, width: number) {
    this.light(color, now, 430, (sprite, t) => {
      const spread = curves.cubicOut(t)
      sprite.position.set(x, y - 2 - 3 * spread)
      sprite.width = width * (1.7 + 1.4 * spread)
      sprite.height = 19 + 23 * spread
      sprite.alpha = 0.86 * (1 - t) ** 2
    })
    this.light(color, now, 290, (sprite, t) => {
      sprite.position.set(x, y - 1)
      sprite.width = width * (1.1 + 0.6 * curves.sineOut(t))
      sprite.height = 6 - 3 * t
      sprite.alpha = 1 - t
    })
  }

  private mist(x: number, y: number, color: number, now: number, width: number) {
    const phase = x * 0.07 + now * 0.001
    for (let i = 0; i < 3; i++) {
      const side = i - 1
      const rise = (side === 0 ? 43 : 30) + 5 * Math.sin(phase + i)
      this.light(color, now + i * 45, 820, (sprite, t) => {
        const drift = Math.sin(phase + i + t * 5) * width * 0.22
        sprite.position.set(x + side * width * (0.1 + 0.38 * t) + drift * t, y - 4 - rise * curves.sineOut(t))
        sprite.width = width * (0.85 + t * 1.3)
        sprite.height = 17 + 32 * t
        sprite.rotation = (0.24 * side + 0.18 * Math.sin(phase + 4 * t)) * t
        sprite.alpha = 0.23 * Math.min(1, 0.35 + 5 * t) * (1 - t) ** 1.6
      })
    }
  }

  spawn(pattern: HitEffectPattern, x: number, y: number, color: number, now = performance.now(), keyWidth = 24, sustained = false, _velocity?: number): void {
    if (sustained && this.clock.count >= Math.floor(this.limit * 2 / 3)) return // Reserve room for fresh attacks.
    if (pattern !== 'particleBurst') {
      if (sustained && !this.destroyed) {
        const width = Math.max(10, Math.min(36, keyWidth))
        this.light(color, now, 310, (sprite, t) => {
          sprite.position.set(x, y - 2)
          sprite.width = width * (1.7 + t)
          sprite.height = 14 + 10 * t
          sprite.alpha = 0.48 * Math.sin(Math.PI * t)
        })
        if (pattern !== 'neonGlow') this.light(color, now, 550, (sprite, t) => {
          sprite.position.set(x + Math.sin(now * 0.01 + x) * width * t, y - 3 - 34 * t)
          sprite.width = width * (0.8 + t)
          sprite.height = 16 + 22 * t
          sprite.alpha = 0.17 * Math.sin(Math.PI * t)
        })
        return
      }
      const count = pattern === 'neonMist' ? 5 : 2
      if (this.destroyed || this.clock.count + count > this.limit) return
      const width = Math.max(10, Math.min(36, keyWidth))
      this.neon(x, y, color, now, width)
      if (pattern !== 'neonGlow') this.mist(x, y, color, now, width)
      return
    }
    const count = sustained ? 1 : Math.ceil((4 + Math.floor(Math.random() * 5)) * this.limit / 96)
    if (this.destroyed || this.clock.count + count > Math.min(this.limit, 96)) return
    for (let i = 0; i < count; i++) {
      const size = 2 + Math.random()
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.7
      const speed = 50 + Math.random() * 70
      const vx = Math.cos(angle) * speed, vy = Math.sin(angle) * speed
      const particle = this.add(x, y, now, 400 + Math.random() * 100, curves.quadraticIn, (g, t, ms) => {
        const seconds = ms / 1000
        g.x = x + vx * seconds
        g.y = y + vy * seconds + 0.5 * GRAVITY_PX_PER_S2 * seconds ** 2
        g.alpha = 1 - t
      })
      particle.rect(-size / 2, -size / 2, size, size)
      particle.fill({ color })
    }
  }

  clear(): void {
    if (this.destroyed) return
    this.clock.clear()
    this.container.visible = false
  }

  destroy(): void {
    if (this.destroyed) return
    this.clear()
    this.destroyed = true
    this.container.destroy()
    this.bloom.destroy()
    for (const shape of this.shapes) shape.destroy()
    this.shapes.length = 0
    for (const sprite of this.lights) sprite.destroy()
    this.lights.length = 0
    this.softTexture?.destroy(true)
  }
}
