import { isAndroidApp } from '../../platform/android/runtime'
import { onKeyboardMove } from '../Keyboard/keyboardGeometry'
import { useSurface, type TrailDraw } from './sharedSurface'
import { hslToHex } from './HitEffects'
import { useLiveKeys } from '../../store/liveKeys'
import { GraphicsBudget } from '../../utils/graphicsQuality'
import { edgeWaterfallBar, barHalo, glowLayers, barRadius, barWidth, shadeWaterfallBar } from './waterfallColor'
import { useEffect, useRef } from 'react'
import { isBlackKey } from '../../utils/midiParser'
import { useStore } from '../../store'
import { foldIntoRange, foldRange } from '../../utils/keyView'
import { buildKeyLayoutViewPx } from '../../utils/keyLayout'
import { rollGeometry } from '../../utils/rollGeometry'
import { freePlayColor, freePlayHue } from '../../utils/freePlayColor'

type Trail = { note: number; start: number; end: number; slot: number; black: boolean }

function contour(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r)
  else {
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, y + h, r)
    ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
  }
  ctx.fill()
}

// Follow the keyboard itself, including its octave and range transitions.
// Keep live input off the React render path and stop drawing after the last tail.
export default function FreePlay() {
  const ref = useRef<HTMLCanvasElement>(null)
  const surface = useSurface(s => s.current)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || surface === undefined) return
    const ctx = surface ? null : canvas.getContext('2d')
    if (!surface && !ctx) return
    const budget = new GraphicsBudget(useStore.getState().graphicsQuality)
    const fills = new Map<number, CanvasGradient>()
    let previous = 0, scale = 0
    function resize() {
      if (!canvas || !ctx) return
      scale = Math.max(1, budget.resolution(width, height, window.devicePixelRatio || 1, isAndroidApp))
      canvas.width = Math.round(width * scale)
      canvas.height = Math.round(height * scale)
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      fills.clear()
    }
    const held = new Map<number, Trail>()
    const trails: Trail[] = []
    const spare: Trail[] = []
    function recycle(trail: Trail) {
      if (spare.length < 256) spare.push(trail)
    }
    let frame = 0,
      width = 0,
      height = 0
    let layout: ReturnType<typeof buildKeyLayoutViewPx> = []
    let lastSpan = -1, lastLo = -1, lastHi = -1, lastV0 = NaN, lastVw = NaN
    let geometryDirty = true
    let span = 0, offset = 0
    function measure(w: number) {
      const keyboard = useStore.getState().keyboardMode === 'floating'
        ? document.querySelector('[data-keyboard-keys]')?.getBoundingClientRect() : null
      span = keyboard?.width || w
      offset = keyboard ? keyboard.left - canvas!.getBoundingClientRect().left : 0
      fills.clear()
      geometryDirty = false
    }
    const moved = () => {
      geometryDirty = true
      if (trails.length) request()
    }
    const offMove = onKeyboardMove(moved)
    const request = () => {
      if (surface) return surface.wake()
      if (!frame && !document.hidden) frame = requestAnimationFrame(draw)
    }
    function draw(now: number) {
      frame = 0
      if (!ctx || !canvas || !width || !height) return
      const state = useStore.getState()
      const level = budget.level
      if (previous) budget.sample(now - previous, state.hitEffectsEnabled)
      if (level !== budget.level && scale !== Math.max(1, budget.resolution(width, height, window.devicePixelRatio || 1, isAndroidApp))) resize()
      previous = now
      const { keyView, keyViewLo: lo, keyViewHi: hi, zoomLevel, hitEffectsEnabled } = state
      const neon = hitEffectsEnabled && (state.hitEffectPattern === 'neonGlow' || state.hitEffectPattern === 'neonMist')
      if (geometryDirty) measure(width)
      if (span !== lastSpan || lo !== lastLo || hi !== lastHi || keyView.v0 !== lastV0 || keyView.vw !== lastVw) {
        fills.clear()
        layout = buildKeyLayoutViewPx(span, keyView, lo, hi)
        lastSpan = span
        lastLo = lo
        lastHi = hi
        lastV0 = keyView.v0
        lastVw = keyView.vw
      }
      let moving = false
      const fold = foldRange(state)
      const speed = rollGeometry(height, zoomLevel, height).pps / 1000
      ctx.clearRect(0, 0, width, height)
      // Match the falling waterfall even when a black key was pressed last.
      for (let layer = hitEffectsEnabled && budget.profile.glow ? -1 : 0; layer < 2; layer++) {
        for (let i = trails.length - 1; i >= 0; i--) {
          const { note, start, end } = trails[i]
          const bottom = height - Math.max(0, now - end) * speed
          if (bottom <= (neon ? -barHalo[0].pad : 0)) {
            recycle(trails[i])
            trails.splice(i, 1)
            continue
          }
          const pitch = fold ? foldIntoRange(note, fold.min, fold.max) : note
          if (layer >= 0 && isBlackKey(pitch) !== (layer === 1)) continue
          const key = layout[pitch - lo]
          if (!key) {
            if (end !== Infinity) moving = true
            continue
          }
          const top = Math.max(-24, Math.min(bottom - 8, height - (now - start) * speed))
          if (top > -24 || end !== Infinity) moving = true
          let w = barWidth(key.width)
          let x = offset + key.x + (key.width - w) / 2
          if (neon && w * scale >= 4) {
            const right = Math.round((x + w) * scale)
            x = Math.round(x * scale) / scale
            w = right / scale - x
          }
          const hue = freePlayHue(pitch, keyView)
          const sounding = hitEffectsEnabled && end === Infinity
          const h = bottom - top
          const radius = barRadius(w, h)
          if (layer < 0) {
            if (!neon && !sounding) continue
            const layers = glowLayers(sounding, budget.profile.glow)
            ctx.fillStyle = 'hsl(' + hue + (sounding ? ' 100% 65%)' : ' 95% 62%)')
            for (const layer of layers) {
              const pad = layer.pad
              ctx.globalAlpha = layer.alpha * (sounding ? 1.25 : 0.55)
              contour(ctx, x - pad, top - pad, w + 2 * pad, h + 2 * pad, radius + pad)
            }
            ctx.globalAlpha = 1
            continue
          }
          const id = pitch * 4 + Number(neon) * 2 + Number(sounding)
          let fill = fills.get(id)
          if (!fill) {
            fill = ctx.createLinearGradient(x, 0, x + w, 0)
            shadeWaterfallBar(fill, hue, neon, sounding)
            fills.set(id, fill)
          }
          ctx.fillStyle = fill
          contour(ctx, x, top, w, h, radius)
          if ((neon || sounding) && budget.profile.glow) edgeWaterfallBar(ctx, w, h, sounding)
          else {
            ctx.lineWidth = 1
            ctx.strokeStyle = 'hsl(' + hue + ' 70% 78% / 65%)'
            ctx.stroke()
          }
          if (sounding) {
            const cx = x + w / 2,
              r = Math.min(38, w * 1.35)
            // Negative IDs keep strike gradients separate from bar fills.
            const glowId = -1 - pitch
            let glow = fills.get(glowId)
            if (!glow) {
              glow = ctx.createRadialGradient(cx, height, 0, cx, height, r)
              glow.addColorStop(0, freePlayColor(hue))
              glow.addColorStop(0.32, 'hsl(' + hue + ' 95% 65% / 46%)')
              glow.addColorStop(1, 'transparent')
              fills.set(glowId, glow)
            }
            ctx.fillStyle = glow
            ctx.fillRect(cx - r, height - r, r * 2, r)
          }
        }
      }
      canvas.toggleAttribute('data-playing', trails.length > 0)
      if (moving) request()
      else previous = 0
    }
    // Start and release timestamps stay in the GPU instance buffer.
    // A moving trail usually only needs a new clock uniform.
    const epoch = performance.now()
    let nextBoundary = 0
    const layers: [Trail[], Trail[]] = [[], []]
    const changed = new Set<Trail>()
    const evicted: Trail[] = []
    const drawTrails: TrailDraw = (gpu, now, glow, w, h, screenH, rebuild) => {
      const clock = (now - epoch) / 1000
      rebuild ||= geometryDirty
      if (!rebuild && !changed.size && !evicted.length && now < nextBoundary) {
        gpu.advanceTime(clock)
        return nextBoundary !== Infinity
      }
      const state = useStore.getState()
      const { keyView, keyViewLo: lo, keyViewHi: hi, zoomLevel, hitEffectsEnabled, hitEffectPattern } = state
      const neon = hitEffectsEnabled && (hitEffectPattern === 'neonGlow' || hitEffectPattern === 'neonMist')
      const speed = rollGeometry(h, zoomLevel, h).pps
      if (rebuild) {
        measure(w)
        layout = buildKeyLayoutViewPx(span, keyView, lo, hi)
        gpu.begin(w, screenH, clock, speed, h, neon, true)
        layers[0].length = layers[1].length = 0
        nextBoundary = Infinity
      } else gpu.advanceTime(clock)

      // Keep CPU slot ownership in sync with the GPU's swap-and-pop.
      function remove(t: Trail) {
        if (rebuild || t.slot < 0) return
        const layer = layers[Number(t.black)]
        gpu.removeTrail(t.black, t.slot)
        const last = layer.pop()!
        if (last !== t) {
          last.slot = t.slot
          layer[t.slot / 8] = last
        }
        t.slot = -1
      }
      for (const t of evicted) { remove(t); recycle(t) }
      evicted.length = 0
      const boundary = (t: Trail) => t.end === Infinity
        ? t.start + (h + 24) * 1000 / speed : t.end + (h + barHalo[0].pad + 1) * 1000 / speed
      if (rebuild || now >= nextBoundary || (changed.size && !Number.isFinite(nextBoundary))) {
        nextBoundary = Infinity
        for (let i = trails.length - 1; i >= 0; i--) {
          const t = trails[i]
          const until = boundary(t)
          if (until > now) nextBoundary = Math.min(nextBoundary, until)
          else if (t.end !== Infinity) {
            remove(t)
            changed.delete(t)
            recycle(trails[i])
            trails.splice(i, 1)
          }
        }
      }
      const fold = foldRange(state)
      for (const t of rebuild ? trails : changed) {
        const until = boundary(t)
        if (until > now) nextBoundary = Math.min(nextBoundary, until)
        if (!rebuild && t.slot >= 0) {
          gpu.releaseTrail(t.black, t.slot, (t.end - epoch) / 1000, neon && !!glow)
          continue
        }
        t.slot = -1
        const pitch = fold ? foldIntoRange(t.note, fold.min, fold.max) : t.note
        const key = layout[pitch-lo]
        if (!key) continue
        const width = barWidth(key.width)
        const hue = freePlayHue(pitch, keyView)
        const sounding = hitEffectsEnabled && t.end === Infinity
        t.black = isBlackKey(pitch)
        t.slot = gpu.draw(t.black, offset + key.x + (key.width-width)/2, (t.start-epoch)/1000,
          width, t.end === Infinity ? 1e9 : (t.end-epoch)/1000, hslToHex(hue,.72,.66),
          hslToHex(hue,.95,.62), sounding, sounding || neon ? glow : 0, 1)
        layers[Number(t.black)].push(t)
      }
      changed.clear()
      gpu.end()
      canvas.toggleAttribute('data-playing', trails.length > 0)
      return nextBoundary !== Infinity
    }
    surface?.trails(drawTrails)
    function sync(notes: Set<number>) {
      const now = performance.now()
      for (const [note, trail] of held)
        if (!notes.has(note)) {
          trail.end = now
          if (surface) changed.add(trail)
          held.delete(note)
        }
      for (const note of notes)
        if (!held.has(note)) {
          const trail = spare.pop() ?? {} as Trail
          trail.note = note
          trail.start = now
          trail.end = Infinity
          trail.slot = -1
          trail.black = false
          if (surface) changed.add(trail)
          trails.push(trail)
          held.set(note, trail)
        }
      // Bound work for high-rate controllers without removing held notes.
      while (trails.length > 256) {
        const [old] = trails.splice(trails.findIndex(t => t.end !== Infinity), 1)
        changed.delete(old)
        if (surface && old.slot >= 0) evicted.push(old)
        else recycle(old)
      }
      request()
    }
    const observer = new ResizeObserver(([entry]) => {
      width = entry.contentRect.width
      height = entry.contentRect.height
      geometryDirty = true
      resize()
      request()
    })
    if (!surface) observer.observe(canvas)
    const visibility = () => {
      cancelAnimationFrame(frame)
      previous = frame = 0
      if (!document.hidden) request()
    }
    document.addEventListener('visibilitychange', visibility)
    const unsubscribe = useStore.subscribe((s, p) => {
      if (s.graphicsQuality !== p.graphicsQuality) {
        budget.select(s.graphicsQuality)
        resize()
        request()
      }
      if (
        trails.length &&
        (s.keyView !== p.keyView ||
          s.keyboardMode !== p.keyboardMode ||
          s.zoomLevel !== p.zoomLevel ||
          s.hitEffectsEnabled !== p.hitEffectsEnabled || s.hitEffectPattern !== p.hitEffectPattern)
      ) moved()
    })
    const offKeys = useLiveKeys.subscribe((s, p) => {
      if (s.midiHeldKeys !== p.midiHeldKeys) sync(s.midiHeldKeys)
    })
    sync(useLiveKeys.getState().midiHeldKeys)
    return () => {
      offMove()
      surface?.trails(null)
      ctx?.clearRect(0, 0, width, height)
      canvas.removeAttribute('data-playing')
      observer.disconnect()
      document.removeEventListener('visibilitychange', visibility)
      offKeys()
      unsubscribe()
      cancelAnimationFrame(frame)
    }
  }, [surface])
  return <canvas data-trail-renderer={surface ? "webgl2" : "canvas"} ref={ref} className="free-play-trails" aria-hidden="true" />
}
