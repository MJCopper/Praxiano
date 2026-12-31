// SPDX-License-Identifier: GPL-3.0-or-later
import { Container, RenderTexture, Sprite, Buffer, BufferUsage, Geometry, Mesh, Shader, type Renderer, WebGLRenderer } from 'pixi.js'
import type { HitEffectPattern } from '../../types'
import type { BloomParams } from './HitEffects'
import { blackKeyHeight } from '../Keyboard/keyboardGeometry'
import { keyLightSpan, type LightBounds } from '../../utils/keyLayout'
import { haloPadding } from './waterfallColor'
import { keyShader, lightShader, noteShader, strikeShader } from './waterfallShaders'

// Pixi owns the context, render ordering and context restoration. Each mesh
// submits one instanced quad batch, including when only a single key is held.
class Batch {
  readonly view = new Float32Array(4)
  readonly params = new Float32Array(4)
  readonly mesh: Mesh<Geometry, Shader>
  readonly halo?: Mesh<Geometry, Shader>
  private readonly buffer: Buffer
  private data: Float32Array
  private used = 0
  private glowing = 0
  private first = Infinity
  private last = 0

  constructor(source: typeof noteShader, private stride = 8, initial = 128) {
    this.data = new Float32Array(initial * stride)
    this.buffer = new Buffer({ data: this.data, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST })
    const attribute = (offset: number) => ({
      buffer: this.buffer, format: 'float32x4' as const, offset, stride: stride * 4, instance: true,
    })
    const geometry = new Geometry({
      attributes: {
        aPosition: { buffer: new Float32Array([0,0, 1,0, 0,1, 1,1]), format: 'float32x2' },
        aRect: attribute(0), aStyle: attribute(16),
        ...(stride === 12 ? { aMotion: attribute(32) } : {}),
      },
      indexBuffer: new Uint16Array([0,1,2, 2,1,3]),
    })
    const shader = (halo = false) => Shader.from({ gl: source, resources: { frame: {
      ...(source === noteShader ? { uHaloPass: { type: 'f32' as const, value: Number(halo) } } : {}),
      uBottom: { type: 'f32', value: 0 },
      uView: { type: 'vec4<f32>', value: this.view },
      uParams: { type: 'vec4<f32>', value: this.params },
    } } })
    // Share the instance buffer and clock. A separate pass prevents the
    // halo of a later note from tinting an earlier note's face.
    if (source === noteShader) {
      this.halo = new Mesh({ geometry, shader: shader(true) })
      this.halo.visible = false
    }
    this.mesh = new Mesh({ geometry, shader: shader() })
    this.mesh.visible = false
  }

  clipAt(y: number) {
    this.mesh.shader!.resources.frame.uniforms.uBottom = y
    if (this.halo) this.halo.shader!.resources.frame.uniforms.uBottom = y
  }

  begin() {
    this.used = 0
    this.glowing = 0
  }

  add(x: number, y: number, w: number, h: number, a: number, b: number, c: number, d: number,
      start = 0, duration = 0, dx = 0, dy = 0) {
    const i = this.used
    if (i === this.data.length) {
      const next = new Float32Array(i * 2)
      next.set(this.data)
      this.buffer.data = this.data = next
      this.first = 0
    }
    // Count even reused instances. Hand markers occupy the upper bits.
    if (this.halo && (d & 31)) this.glowing++
    this.used += this.stride
    const v = this.data
    const motionSame = this.stride !== 12 || (v[i+8] === Math.fround(start) &&
      v[i+9] === Math.fround(duration) && v[i+10] === Math.fround(dx) && v[i+11] === Math.fround(dy))
    if (this.stride === 12) {
      v[i+8] = start
      v[i+9] = duration
      v[i+10] = dx
      v[i+11] = dy
    }
    if (motionSame && v[i] === Math.fround(x) && v[i+1] === Math.fround(y) &&
        v[i+2] === Math.fround(w) && v[i+3] === Math.fround(h) &&
        v[i+4] === a && v[i+5] === Math.fround(b) && v[i+6] === Math.fround(c) && v[i+7] === Math.fround(d)) return
    this.first = Math.min(this.first, i)
    this.last = this.used
    v[i] = x
    v[i+1] = y
    v[i+2] = w
    v[i+3] = h
    v[i+4] = a
    v[i+5] = b
    v[i+6] = c
    v[i+7] = d
  }

  get offset() { return this.used }

  // Additive strikes can be reordered. Move just the last instance into
  // the expired slot instead of shifting every later particle.
  removeUnordered(index: number) {
    const i = index * this.stride
    if (this.halo && (this.data[i+7] & 31)) this.glowing--
    this.used -= this.stride
    if (i !== this.used) {
      this.data.copyWithin(i, this.used, this.used + this.stride)
      this.first = Math.min(this.first, i)
      this.last = Math.max(this.last, i + this.stride)
    }
    this.last = Math.min(this.last, this.used)
  }

  release(offset: number, end: number, pad: number) {
    this.data[offset + 3] = end
    this.first = Math.min(this.first, offset + 3)
    this.last = Math.max(this.last, offset + 4)
    this.sounding(offset, false, pad)
  }

  // A held Wait cue changes only the signed opacity and halo padding.
  sounding(offset: number, on: boolean, pad: number, opacity?: number) {
    const data = this.data
    pad += Math.floor(data[offset+7] / 32) * 32
    const alpha = (opacity ?? Math.abs(data[offset+6])) * (on ? -1 : 1)
    if (data[offset+6] === alpha && data[offset+7] === pad) return
    this.glowing += Number(!!(pad & 31)) - Number(!!(data[offset+7] & 31))
    data[offset+6] = alpha
    data[offset+7] = pad
    this.first = Math.min(this.first, offset+6)
    this.last = Math.max(this.last, offset+8)
  }

  flush() {
    this.mesh.visible = this.used > 0
    if (this.halo) this.halo.visible = this.glowing > 0
    this.mesh.geometry.instanceCount = this.used / this.stride
    if (this.last > this.first) this.buffer.update((this.last - this.first) * 4, this.first * 4)
    this.first = Infinity
    this.last = 0
  }

  destroy() {
    const { geometry, shader } = this.mesh
    this.halo?.shader?.destroy()
    this.halo?.destroy()
    this.mesh.destroy()
    geometry.destroy(true)
    shader?.destroy()
  }
}

export type KeyLightInstance = LightBounds & { x: number; width: number; black: boolean; rgb: number }

export class GpuWaterfall {
  private natural = new Batch(noteShader)
  private accidental = new Batch(noteShader)
  private light = new Batch(lightShader, 8, 1)
  private strikes = new Batch(strikeShader, 12)
  private keyboard = new Batch(keyShader)
  private mist = new Batch(lightShader, 8, 1)
  private haze = new Sprite()
  readonly line = new Container()
  private mistPass?: {
    container: Batch['mesh']; target: RenderTexture; clear: true; clearColor: [0, 0, 0, 0]
  }
  private phase = -1
  private lineWidth = -1
  private lineY = -1
  private lineLeft = -1
  private lineRight = -1
  private lineNeon = false
  private field?: { width: number; y: number; left: number; right: number }
  private expires: number[] = []
  private limit = 96
  private bloom = true
  private spread = 4
  private strength = 1
  private origin = performance.now()
  private changed = false
  private nextExpiry = Infinity
  moving = false

  static create(renderer: Renderer) {
    if (!(renderer instanceof WebGLRenderer) || renderer.context.webGLVersion !== 2) return null
    let gpu: GpuWaterfall | undefined
    try {
      gpu = new GpuWaterfall(renderer)
      const gl = renderer.gl
      for (const batch of gpu.batches) {
        const program = renderer.shader._getProgramData(batch.mesh.shader!.glProgram).program
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('Shader link failed')
      }
      gpu.warmUp()
      return gpu
    } catch (error) {
      gpu?.destroy()
      console.warn('Waterfall shaders unavailable, using cached graphics', error)
      return null
    }
  }

  private batches = [this.light, this.natural, this.accidental, this.strikes, this.keyboard, this.mist]
  get whiteGlow() { return this.natural.halo! }
  get blackGlow() { return this.accidental.halo! }
  get white() { return this.natural.mesh }
  get black() { return this.accidental.mesh }
  get keys() { return this.keyboard.mesh }
  get effects() { return this.strikes.mesh }
  get count() { return this.expires.length }
  get animating() { return this.count > 0 }

  constructor(private renderer: Renderer) {
    this.effects.blendMode = 'add'
    this.light.mesh.blendMode = 'add'
    this.haze.blendMode = 'add'
    this.haze.visible = false
    this.line.addChild(this.haze, this.light.mesh)
  }

  // Linking alone doesn't bind vertex arrays, upload buffers or exercise
  // the driver's first draw. On rotation the caller rebuilds the live
  // scene synchronously before the browser presents the resized canvas.
  warmUp(stage?: Container) {
    if (this.animating) return
    // Use the screen buffer itself. Android drivers can compile a
    // different pipeline for a texture than for the default framebuffer.
    const { width, height } = this.renderer.screen
    const scene = stage ?? new Container()
    const now = performance.now()
    try {
      if (!stage) scene.addChild(this.whiteGlow, this.blackGlow, this.white, this.black, this.effects, this.keys)
      const lights = [{ left: -.2, right: .2, x: .25, width: .25, black: false, rgb: 0x318aff }]
      // Pixi uses different GL entry points for one instance and a chord.
      for (const reverse of [false, true]) {
        this.begin(width, height, .5, 48, 44, true, reverse)
        this.draw(false, 8, 0, 16, 1, 0x318aff, 0x318aff, true, 2, 1, 'R')
        this.draw(true, 26, 0, 10, 1, 0x6340ff, 0x6340ff, true, 2, 1)
        if (reverse) {
          this.draw(false, 40, .25, 16, .5, 0xff8200, 0xff5200, false, 2, 1, 'L')
          this.draw(true, 48, .25, 10, .5, 0xff5200, 0xff5200, false, 2, 1)
          lights.push({ left: -1, right: 1, x: .5, width: .15, black: true, rgb: 0x6340ff })
        }
        this.keyBatch(width, height, 44, 20, 0, 64, lights)
        this.spawn(reverse ? 'neonMist' : 'glowBloom', 32, 44, 0x318aff, now, 12)
        this.update(now + 80)
        this.end()
        this.renderer.render({ container: scene, clear: !reverse })
      }
    } catch (error) {
      console.warn('Waterfall warm-up skipped', error)
    } finally {
      if (!stage) {
        scene.removeChildren()
        scene.destroy()
      }
      this.clear()
      this.begin(width, height, 0, 0, 0, false)
      this.end()
      this.keyBatch(width, height, 0, 0, 0, 0, [])
      this.renderer.clear({ clearColor: [0, 0, 0, 0] })
    }
  }

  clipAt(height: number) {
    this.natural.clipAt(height)
    this.accidental.clipAt(height)
    this.light.clipAt(height)
    this.strikes.clipAt(height)
  }

  keyBatch(w: number, h: number, top: number, height: number, x: number, width: number,
           lights: readonly KeyLightInstance[]) {
    const batch = this.keyboard
    batch.view[0] = w
    batch.view[1] = h
    batch.begin()
    for (const light of lights) {
      const span = width * light.width * keyLightSpan
      batch.add(x + width * light.x - span / 2, top, span, height * (light.black ? blackKeyHeight : 1), light.rgb, light.left, light.right, blackKeyHeight)
    }
    batch.flush()
  }

  begin(w: number, h: number, time: number, pps: number, py: number, neon: boolean, reverse = false) {
    for (const layer of this.batches) {
      if (layer === this.mist) continue
      layer.view[0] = w
      layer.view[1] = h
    }
    for (const layer of [this.natural, this.accidental]) {
      layer.begin()
      layer.view[2] = time
      layer.view[3] = pps
      layer.params[0] = py
      layer.params[1] = Number(neon)
      layer.params[2] = Number(reverse)
      layer.params[3] = this.renderer.resolution
    }
  }

  advanceTime(time: number) {
    this.natural.view[2] = this.accidental.view[2] = time
  }

  draw(black: boolean, x: number, start: number, w: number, duration: number,
       color: number, halo: number, sounding: boolean, glow: number, alpha: number, hand?: string) {
    const pad = haloPadding(sounding, glow)
    const layer = black ? this.accidental : this.natural
    const offset = layer.offset
    // The low five bits hold the halo radius, the next two the hand cue.
    const cue = hand === 'L' ? 32 : hand === 'R' ? 64 : 0
    layer.add(x, start, w, duration, color, halo, sounding ? -alpha : alpha, pad + cue)
    return offset
  }

  releaseTrail(black: boolean, offset: number, end: number, halo: boolean) {
    const layer = black ? this.accidental : this.natural
    layer.release(offset, end, haloPadding(false, Number(halo)))
  }

  removeTrail(black: boolean, offset: number) {
    const layer = black ? this.accidental : this.natural
    layer.removeUnordered(offset / 8)
  }

  updateNote(black: boolean, offset: number, sounding: boolean, glow: number, opacity?: number) {
    const pad = haloPadding(sounding, glow)
    const layer = black ? this.accidental : this.natural
    layer.sounding(offset, sounding, pad, opacity)
  }

  end() {
    this.natural.flush()
    this.accidental.flush()
  }

  show(width: number, y: number, left: number, right: number, neon: boolean, mist: boolean) {
    const h = Math.min(95, y * .4)
    this.line.visible = true
    const sameLine = this.lineWidth === width && this.lineY === y && this.lineLeft === left &&
      this.lineRight === right && this.lineNeon === neon
    if (sameLine && this.haze.visible === mist) {
      this.moving = mist
      return
    }
    this.lineWidth = width
    this.lineY = y
    this.lineLeft = left
    this.lineRight = right
    this.lineNeon = neon
    this.light.begin()
    this.light.add(0, y-h, width, h+12, left, right, Number(neon), 0)
    this.haze.visible = mist
    const field = this.field
    if (mist && (!field || field.width !== width || field.y !== y || field.left !== left || field.right !== right)) {
      this.field = { width, y, left, right }
      this.phase = -1
      // Keep the thin strike line at full resolution. Only the soft field
      // is rendered into a small, linearly filtered GPU texture.
      const tw = Math.max(1, Math.min(768, Math.ceil(width / 2)))
      const th = Math.max(1, Math.ceil((h+12) / 2))
      // The sprite must recompute its bounds when the same texture changes
      // size on rotation. A static texture can retain the portrait quad.
      if (!this.mistPass) {
        const target = RenderTexture.create({ width: tw, height: th, scaleMode: 'linear', dynamic: true })
        this.mistPass = { container: this.mist.mesh, target, clear: true, clearColor: [0, 0, 0, 0] }
      } else this.mistPass.target.resize(tw, th)
      this.haze.texture = this.mistPass.target
      this.haze.width = width
      this.haze.height = h+12
      this.haze.y = y-h
      this.mist.view.set([width, h+12])
      this.mist.params[1] = 1
      this.mist.begin()
      this.mist.add(0, 0, width, h+12, left, right, 0, 1)
      this.mist.flush()
    }
    this.light.flush()
    this.moving = mist
  }
  hide() {
    this.line.visible = this.moving = false
  }
  restore() { this.phase = -1 }
  drift(now: number) {
    const phase = (now % 15000) / 15000
    if (!this.moving || !this.mistPass || phase === this.phase) return
    this.phase = phase
    this.mist.params[0] = phase
    this.renderer.render(this.mistPass)
  }
  setBudget(limit: number, bloom: boolean) {
    this.limit = limit
    this.bloom = bloom
    this.strikes.params[0] = bloom ? this.strength : 0
  }
  setBloomParams(params: BloomParams) {
    this.spread = params.spread
    this.strength = params.intensity
    this.strikes.params[0] = this.bloom ? this.strength : 0
    this.strikes.params[1] = params.threshold
  }

  spawn(pattern: HitEffectPattern, x: number, y: number, color: number, now: number,
        width: number, sustained = false, velocity = 90) {
    const cap = sustained ? Math.floor(this.limit * .67) : this.limit
    if (this.count >= cap) return
    const key = Math.max(10, Math.min(38, width))
    const speed = Number.isFinite(velocity) ? Math.max(0, Math.min(127, velocity)) : 90
    const intensity = (.48 + speed / 170) * (sustained ? .45 : 1)
    const add = (kind: number, w: number, h: number, duration: number, dx: number, dy: number, alpha: number) => {
      if (this.count >= cap) return
      this.strikes.add(x, y, w, h, color, kind, intensity * alpha, 0, now - this.origin, duration, dx, dy)
      this.expires.push(now + duration)
      this.nextExpiry = Math.min(this.nextExpiry, now + duration)
      this.changed = true
    }
    const size = key * 2 + (this.bloom ? this.spread * 3 : 0)
    switch (pattern) {
      case 'particleBurst':
        for (let i = 0; i < (sustained ? 1 : Math.ceil(this.limit / 16)); i++)
          add(2, 5, 5, 480, Math.random()*54-27, -55-Math.random()*40, 1)
        break
      case 'rippleRing': add(1, 72, 72, 500, 0, -4, 1); break
      case 'starburstNova': add(4, 76, 76, 410, 0, -6, 1); break
      case 'cometTrail': add(5, 24, 64, 520, 0, -72, 1); break
      case 'colorAura': add(0, 100, 90, 700, 0, -12, .65); break
      case 'glowBloom': add(0, size, 48, 300, 0, -3, 1); break
      default:
        if (pattern === 'neonGlow' || pattern === 'neonMist') {
          add(0, size, 34, 360, 0, -2, 1)
          add(5, key, 62, 320, 0, -10, .45)
        }
        if (pattern !== 'neonGlow') {
          for (let i = -1; i <= 1; i++)
            add(3, key*1.8, 52, 740+i*80, i*key*.55, -35-i*7, pattern === 'smokePlume' ? .5 : .26)
        }
    }
  }

  update(now: number) {
    this.strikes.view[2] = now - this.origin
    if (!this.changed && now < this.nextExpiry) return
    this.changed = false
    if (now >= this.nextExpiry) {
      this.nextExpiry = Infinity
      // Traverse backwards so a swapped-in survivor was already counted.
      for (let i = this.count - 1; i >= 0; i--) {
        const end = this.expires[i]
        if (end > now) {
          this.nextExpiry = Math.min(end, this.nextExpiry)
          continue
        }
        this.strikes.removeUnordered(i)
        this.expires[i] = this.expires[this.count - 1]
        this.expires.pop()
      }
    }
    this.strikes.flush()
  }
  clear() {
    if (!this.count) return
    this.expires.length = 0
    this.strikes.begin()
    this.strikes.flush()
    this.nextExpiry = Infinity
    this.changed = false
  }
  destroy() {
    this.haze.destroy()
    this.mistPass?.target.destroy(true)
    for (const batch of this.batches) batch.destroy()
    this.line.destroy()
  }
}
