import { pianoClock } from '../../piano/pianoClock'
import type { WaterfallBars } from './WaterfallBars'
import { foldIntoRange, isBlackKey, type KeyLayout, type KeyView } from '../../utils/keyLayout'
import { barHalo } from './waterfallColor'
import { livePalette } from '../../piano/noteVisuals'

type Trail = { note: number; start: number; end: number; slot: number; black: boolean }

// The live timeline supplies attack/release times. Song timelines use
// the same WaterfallBars batch with a transport clock and note durations.
export function liveTimeline() {
  const held = new Map<number, Trail>()
  const trails: Trail[] = []
  const spare: Trail[] = []
  function recycle(trail: Trail) {
    if (spare.length < 256) spare.push(trail)
  }
  // Start and release timestamps stay in the GPU instance buffer.
  // A moving trail usually only needs a new clock uniform.
  let nextBoundary = 0
  const layers: [Trail[], Trail[]] = [[], []]
  const changed = new Set<Trail>()
  const evicted: Trail[] = []
  let marker: { current: HTMLElement | null } | null = null
  let geometry: {
    h: number; speed: number; layout: KeyLayout[]; lo: number; keyView: KeyView
    fold: { min: number; max: number } | null; hitEffectsEnabled: boolean
  } | undefined

  function reset() {
    for (const trail of trails) recycle(trail)
    for (const trail of evicted) recycle(trail)
    held.clear()
    changed.clear()
    trails.length = evicted.length = layers[0].length = layers[1].length = 0
    nextBoundary = 0
    geometry = undefined
    marker?.current?.removeAttribute('data-playing')
    marker = null
  }

  function start(element: { current: HTMLElement | null }, notes: Set<number>) {
    marker = element
    pianoClock.startLive()
    sync(notes)
  }

  // Geometry comes from the same frame as the strike line and key lights.
  function configure(frame: NonNullable<typeof geometry>) { geometry = frame }

  function draw(bars: WaterfallBars, now: number, rebuild: boolean) {
    if (!marker || !geometry) return false
    const { h, speed, layout, lo, keyView, fold, hitEffectsEnabled } = geometry
    const incremental = bars.incremental
    const clock = pianoClock.live(now)
    if (incremental && !rebuild && !changed.size && !evicted.length && now < nextBoundary) {
      bars.advance(clock)
      return nextBoundary !== Infinity
    }
    if (!rebuild) bars.advance(clock)
    if (rebuild || !incremental) {
      rebuild = true
      layers[0].length = layers[1].length = 0
      nextBoundary = Infinity
    }

    // Keep CPU slot ownership in sync with the GPU's swap-and-pop.
    function remove(t: Trail) {
      if (!incremental || rebuild || t.slot < 0) return
      const layer = layers[Number(t.black)]
      const index = bars.remove(t.black, t.slot)
      const last = layer.pop()!
      if (last !== t) {
        last.slot = t.slot
        layer[index] = last
      }
      t.slot = -1
    }
    for (const t of evicted) { remove(t); recycle(t) }
    evicted.length = 0
    const boundary = (t: Trail) => t.end === Infinity
      ? t.start + (h + 24) * 1000 / speed : t.end + (h + barHalo[0].pad + 1) * 1000 / speed
    if (rebuild || now >= nextBoundary || (changed.size && !Number.isFinite(nextBoundary))) {
      nextBoundary = Infinity
      // Compact in attack order. GPU slots are tracked independently, so
      // expiring a chord never shifts the rest of the array for each note.
      let kept = 0
      for (const t of trails) {
        const until = boundary(t)
        if (until > now) nextBoundary = Math.min(nextBoundary, until)
        else if (t.end !== Infinity) {
          remove(t)
          changed.delete(t)
          recycle(t)
          continue
        }
        trails[kept++] = t
      }
      trails.length = kept
    }
    for (const t of rebuild ? trails : changed) {
      const until = boundary(t)
      if (until > now) nextBoundary = Math.min(nextBoundary, until)
      if (incremental && !rebuild && t.slot >= 0) {
        bars.release(t.black, t.slot, pianoClock.live(t.end))
        continue
      }
      t.slot = -1
      const pitch = fold ? foldIntoRange(t.note, fold.min, fold.max) : t.note
      const key = layout[pitch-lo]
      if (!key) continue
      const palette = livePalette(pitch, keyView)
      const sounding = hitEffectsEnabled && t.end === Infinity
      t.black = isBlackKey(pitch)
      t.slot = bars.draw(key, t.black, pianoClock.live(t.start),
        t.end === Infinity ? 1e9 : pianoClock.live(t.end),
        palette.body, palette.halo, sounding, hitEffectsEnabled)
      if (incremental) layers[Number(t.black)].push(t)
    }
    changed.clear()
    bars.end()
    marker.current?.toggleAttribute('data-playing', trails.length > 0)
    return nextBoundary !== Infinity
  }
  function sync(notes: Set<number>) {
    if (!marker) return false
    const now = performance.now()
    for (const [note, trail] of held)
      if (!notes.has(note)) {
        trail.end = now
        changed.add(trail)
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
        changed.add(trail)
        trails.push(trail)
        held.set(note, trail)
      }
    // Bound work for high-rate controllers without removing held notes.
    if (trails.length > 256) {
      let excess = trails.length - 256, kept = 0
      for (const trail of trails) {
        if (excess && trail.end !== Infinity) {
          excess--
          changed.delete(trail)
          if (trail.slot >= 0) evicted.push(trail)
          else recycle(trail)
        } else trails[kept++] = trail
      }
      trails.length = kept
    }
    return true
  }
  return { start, reset, configure, sync, draw, get count() { return trails.length } }
}
