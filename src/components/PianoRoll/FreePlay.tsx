import { barHalo, heldHalo, barRadius, barWidth, shadeWaterfallBar } from './waterfallColor'
import { useEffect, useRef } from 'react'
import { isBlackKey } from '../../utils/midiParser'
import { useStore } from '../../store'
import { foldIntoRange, foldRange } from '../../utils/keyView'
import { buildKeyLayoutViewPx } from '../../utils/keyLayout'
import { rollGeometry } from '../../utils/rollGeometry'
import { freePlayColor, freePlayHue } from '../../utils/freePlayColor'

type Trail = { note: number; start: number; end: number }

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
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const held = new Map<number, Trail>()
    const trails: Trail[] = []
    let frame = 0,
      width = 0,
      height = 0
    let layout: ReturnType<typeof buildKeyLayoutViewPx> = []
    let layoutKey = ''
    const request = () => {
      if (!frame) frame = requestAnimationFrame(draw)
    }
    function draw(now: number) {
      frame = 0
      if (!ctx || !canvas || !width || !height) return
      const state = useStore.getState()
      const { keyView, keyViewLo: lo, keyViewHi: hi, zoomLevel, hitEffectsEnabled } = state
      const neon = hitEffectsEnabled && (state.hitEffectPattern === 'neonGlow' || state.hitEffectPattern === 'neonMist')
      const floating =
        state.keyboardMode === 'floating'
          ? document.querySelector('[data-keyboard-keys]')?.getBoundingClientRect()
          : null
      const offset = floating ? floating.left - canvas.getBoundingClientRect().left : 0
      const span = floating?.width || width
      const keyId = [span, lo, hi, keyView.v0, keyView.vw].join('/')
      if (keyId !== layoutKey) {
        layout = buildKeyLayoutViewPx(span, keyView, lo, hi)
        layoutKey = keyId
      }
      let moving = false
      const fold = foldRange(state)
      const speed = rollGeometry(height, zoomLevel, height).pps / 1000
      ctx.clearRect(0, 0, width, height)
      // Match the falling waterfall even when a black key was pressed last.
      for (let layer = 0; layer < 2; layer++) {
        for (let i = trails.length - 1; i >= 0; i--) {
          const { note, start, end } = trails[i]
          const bottom = height - Math.max(0, now - end) * speed
          if (bottom <= (neon ? -barHalo[0].pad : 0)) {
            trails.splice(i, 1)
            continue
          }
          const pitch = fold ? foldIntoRange(note, fold.min, fold.max) : note
          if (isBlackKey(pitch) !== (layer === 1)) continue
          const key = layout[pitch - lo]
          if (!key) {
            if (end !== Infinity) moving = true
            continue
          }
          const top = Math.max(-24, Math.min(bottom - 8, height - (now - start) * speed))
          if (top > -24 || end !== Infinity) moving = true
          const w = barWidth(key.width)
          const x = offset + key.x + (key.width - w) / 2
          const hue = freePlayHue(pitch, keyView)
          const color = freePlayColor(hue)
          const sounding = hitEffectsEnabled && end === Infinity
          const h = bottom - top
          const radius = barRadius(w, h)
          if (neon || sounding) {
            const layers = sounding ? heldHalo : barHalo
            ctx.fillStyle = 'hsl(' + hue + (sounding ? ' 100% 65%)' : ' 95% 62%)')
            for (const layer of layers) {
              const pad = layer.pad
              ctx.globalAlpha = layer.alpha * (sounding ? 1.25 : 0.55)
              contour(ctx, x - pad, top - pad, w + 2 * pad, h + 2 * pad, radius + pad)
            }
            ctx.globalAlpha = 1
          }
          const fill = ctx.createLinearGradient(x, 0, x + w, 0)
          shadeWaterfallBar(fill, hue, neon, sounding)
          ctx.fillStyle = fill
          contour(ctx, x, top, w, h, radius)
          ctx.lineWidth = 1
          ctx.strokeStyle = 'hsl(' + hue + ' 70% 78% / 65%)'
          ctx.stroke()
          if (sounding) {
            const cx = x + w / 2,
              r = Math.min(38, w * 1.35)
            const glow = ctx.createRadialGradient(cx, height, 0, cx, height, r)
            glow.addColorStop(0, color)
            glow.addColorStop(0.32, 'hsl(' + hue + ' 95% 65% / 46%)')
            glow.addColorStop(1, 'transparent')
            ctx.fillStyle = glow
            ctx.fillRect(cx - r, height - r, r * 2, r)
          }
        }
      }
      canvas.toggleAttribute('data-playing', trails.length > 0)
      if (moving || (floating && trails.length)) request()
    }
    function sync(notes: Set<number>) {
      const now = performance.now()
      for (const [note, trail] of held)
        if (!notes.has(note)) {
          trail.end = now
          held.delete(note)
        }
      for (const note of notes)
        if (!held.has(note)) {
          const trail = { note, start: now, end: Infinity }
          trails.push(trail)
          held.set(note, trail)
        }
      // Bound work for high-rate controllers without removing held notes.
      while (trails.length > 256)
        trails.splice(
          trails.findIndex((t) => t.end !== Infinity),
          1,
        )
      request()
    }
    const observer = new ResizeObserver(([entry]) => {
      width = entry.contentRect.width
      height = entry.contentRect.height
      const scale = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.round(width * scale)
      canvas.height = Math.round(height * scale)
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      request()
    })
    observer.observe(canvas)
    const unsubscribe = useStore.subscribe((s, p) => {
      if (s.midiHeldKeys !== p.midiHeldKeys) sync(s.midiHeldKeys)
      else if (
        trails.length &&
        (s.keyView !== p.keyView ||
          s.keyboardMode !== p.keyboardMode ||
          s.zoomLevel !== p.zoomLevel ||
          s.hitEffectsEnabled !== p.hitEffectsEnabled || s.hitEffectPattern !== p.hitEffectPattern)
      )
        request()
    })
    sync(useStore.getState().midiHeldKeys)
    return () => {
      observer.disconnect()
      unsubscribe()
      cancelAnimationFrame(frame)
    }
  }, [])
  return <canvas ref={ref} className="free-play-trails" aria-hidden="true" />
}
