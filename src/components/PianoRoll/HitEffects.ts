import { Container, Graphics, BlurFilter, Sprite, Texture } from 'pixi.js'
import { AdvancedBloomFilter } from 'pixi-filters'
import { curves, EffectClock } from './effectClock'
import type { HitEffectPattern } from '../../types'

export type { HitEffectPattern }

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

export function hslToHex(h: number, s: number, l: number): number {
  h = ((h % 360) + 360) % 360
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  let r = 0, g = 0, b = 0
  if (h < 60) { r = c; g = x } else if (h < 120) { r = x; g = c }
  else if (h < 180) { g = c; b = x } else if (h < 240) { g = x; b = c }
  else if (h < 300) { r = x; b = c } else { r = c; b = x }
  const R = Math.round((r + m) * 255), G = Math.round((g + m) * 255), B = Math.round((b + m) * 255)
  return (R << 16) | (G << 8) | B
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
  // Filtered shapes retain their private filter. Never share a blur
  // between simultaneous plumes, which can have different strengths.
  private readonly blurred: { shape: Graphics; filter: BlurFilter }[] = []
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
              draw: (g: Graphics, t: number, ms: number) => void,
              blur = 0): Graphics {
    const filtered = blur > 0 && this.bloom.enabled
    const cached = filtered ? this.blurred.pop() : undefined
    const g = filtered ? cached?.shape ?? new Graphics() : this.shapes.pop() ?? new Graphics()
    g.alpha = 1
    g.x = x
    g.y = y
    const filter = filtered ? cached?.filter ?? new BlurFilter({ strength: blur }) : undefined
    if (cached) cached.filter.strength = blur
    else if (filter) g.filters = [filter]
    else g.blendMode = 'add'
    this.container.addChild(g)
    this.clock.add({
      start, duration, ease,
      draw: (t, ms) => draw(g, t, ms),
      dispose: () => {
        if (filter ? this.blurred.length >= 30 : this.shapes.length >= 96) {
          g.destroy()
          filter?.destroy()
          return
        }
        g.removeFromParent()
        g.clear()
        if (filter) this.blurred.push(cached ?? { shape: g, filter })
        else this.shapes.push(g)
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
    if (pattern === 'neonGlow' || pattern === 'mist' || pattern === 'neonMist') {
      if (sustained && !this.destroyed) {
        const width = Math.max(10, Math.min(36, keyWidth))
        if (pattern !== 'mist') this.light(color, now, 310, (sprite, t) => {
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
      const count = pattern === 'neonMist' ? 5 : pattern === 'mist' ? 3 : 2
      if (this.destroyed || this.clock.count + count > this.limit) return
      const width = Math.max(10, Math.min(36, keyWidth))
      if (pattern !== 'mist') this.neon(x, y, color, now, width)
      if (pattern !== 'neonGlow') this.mist(x, y, color, now, width)
      return
    }
    // Admit whole strikes only. Leave room for a ten-finger chord of eight
    // particles per key. Individually blurred graphics cost extra GPU passes.
    const limit = Math.min(this.limit, pattern === 'smokePlume' || pattern === 'colorAura' ? 30 : 96)
    const count = sustained ? 1 : pattern === 'particleBurst' ? Math.ceil((4 + Math.floor(Math.random() * 5)) * this.limit / 96)
      : pattern === 'smokePlume' || pattern === 'rippleRing' ? 3 : 1
    if (this.destroyed || this.clock.count + count > limit) return

    switch (pattern) {
      case 'glowBloom':
        this.add(x, y, now, 280, curves.cubicOut, (g, t) => {
          const halo = 5 + 20 * t, core = 2 + 5 * t, alpha = 0.72 * (1 - t)
          g.clear()
          g.ellipse(0, 0, halo, halo * 0.52)
          g.fill({ color, alpha: 0.32 * (1 - t) })
          g.circle(0, 0, core)
          g.fill({ color: 0xffffff, alpha: alpha * 0.28 })
          g.circle(0, 0, core)
          g.fill({ color, alpha })
        })
        break
      case 'rippleRing':
        for (let i = 0; i < count; i++) {
          this.add(x, y, now + i * 80, 450, curves.quadraticOut, (g, t) => {
            g.clear()
            g.circle(0, 0, 4 + (26 + i * 12) * t)
            g.stroke({ width: 3 - 2.5 * t, color, alpha: 0.85 * (1 - t) })
          })
        }
        break
      case 'particleBurst':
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
        break
      case 'smokePlume': {
        const base = hexToHsl(color)
        for (let i = 0; i < count; i++) {
          const blur = 6 + Math.random() * 4
          const left = x + (Math.random() - 0.5) * 10
          const drift = (Math.random() - 0.5) * 24
          const radius = 6 + Math.random() * 3, growth = 26 + Math.random() * 10 - radius
          const shift = 30 + Math.random() * 30, rise = 30 + Math.random() * 15
          this.add(left, y, now + i * 60, 750 + Math.random() * 250, curves.sineOut, (g, t) => {
            g.clear()
            g.circle(0, 0, radius + growth * t)
            g.fill({ color: hslToHex(base.h + shift * t, base.s, Math.min(0.85, base.l + 0.15)), alpha: 0.5 * (1 - t) })
            g.x = left + drift * t
            g.y = y - rise * t
          }, blur)
        }
        break
      }
      case 'colorAura': {
        const base = hexToHsl(color)
        this.add(x, y, now, 650, curves.sineInOut, (g, t) => {
          g.clear()
          g.circle(0, 0, 10 + 24 * t)
          g.fill({ color: hslToHex(base.h + 140 * t, Math.min(1, base.s + 0.2), base.l), alpha: 0.7 * (1 - t) })
        }, 10)
        break
      }
      case 'starburstNova':
        this.add(x, y, now, 320, curves.quarticOut, (g, t) => {
          const length = 4 + 30 * t
          g.clear()
          for (let i = 0; i < 8; i++) {
            const angle = i * Math.PI / 4
            g.moveTo(0, 0).lineTo(Math.cos(angle) * length, Math.sin(angle) * length)
            g.stroke({ width: 2, color, alpha: 0.9 * (1 - t) })
          }
          g.circle(0, 0, 10 - 8 * t)
          g.fill({ color: 0xffffff, alpha: 1 - t })
        })
        break
      case 'cometTrail':
        this.add(x, y, now, 500, curves.quadraticIn, (g, t, ms) => {
          g.clear()
          // Sample six positions at 60 Hz regardless of display refresh rate.
          for (let i = 0; i < 6; i++) {
            const scale = 1 - i / 6
            const past = Math.max(0, ms - i * 1000 / 60) / 500
            g.circle(0, -70 * past ** 2, 4 * scale)
            g.fill({ color, alpha: (1 - t) * scale })
          }
          g.circle(0, -70 * t, 3)
          g.fill({ color: 0xffffff, alpha: 1 - t })
        })
        break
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
    for (const { shape, filter } of this.blurred) {
      shape.destroy()
      filter.destroy()
    }
    this.blurred.length = 0
    for (const shape of this.shapes) shape.destroy()
    this.shapes.length = 0
    for (const sprite of this.lights) sprite.destroy()
    this.lights.length = 0
    this.softTexture?.destroy(true)
  }
}
