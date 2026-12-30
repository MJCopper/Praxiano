// ── Step through a song one played event at a time (→ / ←) ────────────────────
// → jumps to the next moment any note on the roll starts — a single note or a
// whole chord — sounds it, lights it and moves the playhead there; ← goes
// back one. No tempo, no loop: the player's own pace. Shift + arrow jumps a
// bar. Built for learning fast solos and transcribing, including MIDI made
// from audio, whose "chords" start a few ms apart: notes starting within
// CHORD_GRACE_SEC of the first note of a step count as that one step.

import { handColouredTracksOf } from './handColouredTracks'
import { useStore } from '../store'
import { NES } from './noteEditorState'
import { amberHex } from './hitEffectQueue'
import { isShown } from './trackShown'
import { CHORD_GRACE_SEC } from './midiParser'
import { isHomogeneousHandTrack } from './handColors'
import { liveHandColor } from '../audio/liveHandColor'
import type { Hand } from '../types'

const EPS = 1e-4
const MIN_MS = 120
const MAX_MS = 2500

// color: the track's own; with `hand`, the key lights in the hand's colour where
// the roll shows it (liveHandColor, the same rule as playback and the roll)
interface StepNote { midi: number; velocity: number; duration: number; channel: number; color: string; hand?: Hand; handTrack?: boolean }
interface Step { time: number; notes: StepNote[] }

type StepState = ReturnType<typeof useStore.getState>
let cache: { midi: unknown; tracks: StepState['tracks']; editRevision: number; steps: Step[] } | null = null

export function buildSteps(midi: any, tracks: StepState['tracks']): Step[] {
  if (!midi) return []
  const hasSolo = tracks.some(t => t.solo)
  const shown = new Map(tracks.filter(track => isShown(track, hasSolo)).map(track => [track.index, track]))
  const handTracks = handColouredTracksOf(midi, tracks)
  const all: (StepNote & { time: number })[] = []
  for (const track of midi.tracks) {
    const ts = shown.get(track.index)
    if (!ts || ts.isDrum || track.isDrum) continue
    // hand colours: a one-hand track, or the piano you'd play (handColouredTracks.ts)
    const handTrack = isHomogeneousHandTrack(track.notes) || handTracks.has(track.index)
    const color = ts.color ?? amberHex()
    for (const n of track.notes) {
      all.push({ time: n.time, midi: n.midi, velocity: n.velocity, duration: n.duration, channel: track.channel, color, hand: n.hand, handTrack })
    }
  }
  all.sort((a, b) => a.time - b.time)
  const steps: Step[] = []
  for (const n of all) {
    const last = steps[steps.length - 1]
    if (last && n.time - last.time <= CHORD_GRACE_SEC) last.notes.push(n)
    else steps.push({ time: n.time, notes: [n] })
  }
  return steps
}

function steps(state: StepState): Step[] {
  const edited = NES.dirty ? NES.editMidi : null
  const midi = edited ?? state.midi
  const { tracks } = state
  const editRevision = edited ? NES.editRevision : 0
  if (!cache || cache.midi !== midi || cache.tracks !== tracks || cache.editRevision !== editRevision) {
    cache = { midi, tracks, editRevision, steps: buildSteps(midi, tracks) }
  }
  return cache.steps
}

// First step at or after `t` (binary search; steps are time-ordered)
function indexAtOrAfter(list: Step[], t: number): number {
  let lo = 0, hi = list.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].time < t) lo = mid + 1; else hi = mid }
  return lo
}

// Bar starts are in time order. Before the first start, treat it as bar 0.
function barAt(barStarts: number[], time: number): number {
  let low = 1, high = barStarts.length
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2)
    if (barStarts[mid] <= time + EPS) low = mid + 1
    else high = mid
  }
  return low - 1
}

// ── Which step an arrow press lands on, from the playhead at `now` ──────────
export function targetStep(list: Step[], barStarts: number[], now: number, dir: 1 | -1, byBar: boolean): Step | null {
  if (!list.length) return null
  if (byBar && barStarts.length) {
    if (dir === 1) {
      const from = barStarts[barAt(barStarts, now) + 1]
      return from === undefined ? null : list[indexAtOrAfter(list, from - EPS)] ?? null
    }
    const previous = list[indexAtOrAfter(list, now - EPS) - 1]
    if (!previous) return null
    const from = barStarts[barAt(barStarts, previous.time)]
    return previous.time < from - EPS ? list[0] : list[indexAtOrAfter(list, from - EPS)]
  }
  if (dir === 1) return list[indexAtOrAfter(list, now + EPS)] ?? null
  const i = indexAtOrAfter(list, now - EPS) - 1
  return i >= 0 ? list[i] : null
}

// ── Prepare General MIDI's track instruments once per song (Samples sets
// each channel's instrument itself on the first note) ─────────────────────
let _warmedFor: unknown = null

export function stepEvents(dir: 1 | -1, byBar = false): boolean {
  const s = useStore.getState()
  if (!s.midi) return false
  const list = steps(s)
  const step = targetStep(list, s.barStarts, s.currentTime, dir, byBar)
  if (!step) return false

  if (s.audioEngine === 'gm' && _warmedFor !== s.midi) {
    _warmedFor = s.midi
    ;(window as any).__praxianoWarmupEditChannels?.()
  }

  // Playing: stop there (the song continues from this step on Play)
  useStore.setState(s.playbackState === 'playing'
    ? { currentTime: step.time, playbackState: 'paused' }
    : { currentTime: step.time })

  const ratio = s.bpm / s.originalBpm || 1
  const transpose = s.detectedKey?.transpose ?? 0
  const play = (window as any).__praxianoPlayNote as ((m: number, v: number, d: number, ch?: number, visual?: boolean, color?: string) => void) | undefined
  for (const n of step.notes) {
    const durMs = Math.max(MIN_MS, Math.min(MAX_MS, (n.duration / ratio) * 1000))
    play?.(n.midi + transpose, n.velocity, durMs, n.channel, true, liveHandColor(n, n.color, !!n.handTrack))
  }
  return true
}
