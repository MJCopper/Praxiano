import { eventCursor } from '../audio/eventCursor'
import { controllerOctaves, foldIntoRange } from '../utils/keyLayout'
import type { ParsedTrack } from '../types'
import { create } from 'zustand'
import type { Expected } from './matcher'
import type { KeyRangeLike } from './keyboardReach'

export const rangeModes = ['fold', 'skip', 'accompany', 'auto', 'guided'] as const
export type RangeMode = typeof rangeModes[number]
export function effectiveRangeMode(choice: RangeMode, wait: boolean): RangeMode {
  return !wait && choice === 'guided' ? 'fold' : choice
}

export interface RangeCue {
  mode: RangeMode
  base: KeyRangeLike
  octave: number
  previous: number
  upcoming?: number
  lanes?: ReadonlyMap<number, number>
}

// Change position before the attack so a slightly early key still sounds
// at the planned pitch. Never cross a loop boundary or switch mid-chord.
export function continuousOctave(notes: readonly Expected[], time: number, end: number, lead: number) {
  const next = eventCursor(notes, time, false)
  const before = notes[next - 1], after = notes[next]
  if (!after || after.time >= end) return before?.octave ?? 0
  if (!before || after.time - time <= Math.min(lead, (after.time - before.time) / 2)) {
    return after.octave ?? 0
  }
  return before.octave ?? 0
}

// Anchor each bar to its planned physical key, including before a shift.
// The renderer indexes keys by the current MIDI range, so only the index
// origin changes. Non-player notes at the same onset share the same position.
export function octaveLane(pitch: number, time: number, cue: RangeCue): number {
  const offset = cue.lanes?.get(time) ?? 0
  const physical = foldIntoRange(pitch - offset, cue.base.low, cue.base.high)
  return physical + cue.octave * 12
}

// Pressing both octave buttons together is one gesture on the MPK Mini
// and KeyStep mk2. Prefer a direct move when the two routes cost the same.
export function octaveRoute(from: number, to: number, base: KeyRangeLike) {
  const direct = to - from
  const size = base.high - base.low + 1
  const reset = direct !== 0 && (to === 0 ||
    (controllerOctaves(size) !== null && 1 + Math.abs(to) < Math.abs(direct)))
  return { reset, steps: reset ? to : direct }
}
export const useRangeCue = create<{ cue: RangeCue | null }>(() => ({ cue: null }))

// The stored calibration is the centre. The temporary display offset never changes it.
export function shiftedInput(pitch: number, computer = false): number {
  const cue = useRangeCue.getState().cue
  if (!cue || !(cue.mode === 'auto' || (computer && cue.mode === 'guided')) ||
      pitch < cue.base.low || pitch > cue.base.high) return pitch
  return pitch + cue.octave * 12
}

// The matcher already filters single-hand and Auto Left takes. For both hands,
// maximise right-hand coverage first, then fit as many other notes as possible.
// Only use position stability and lookahead to break ties in coverage.
export function planOctaves(notes: readonly Expected[], base: KeyRangeLike, grace: number, guided = false) {
  const size = base.high - base.low + 1
  const limit = controllerOctaves(size) ?? 10
  const min = Math.max(-limit, Math.ceil(-base.low / 12))
  const max = Math.min(limit, Math.floor((127 - base.high) / 12))
  // Each bit is a legal octave (at most 11 across MIDI 0–127). Extend a
  // phrase while one position can cover every chord optimally. Starting
  // at centre and moving only when forced minimises the number of shifts.
  let position = 0, start = 0, choices = 1 << -min
  function finishPhrase(end: number) {
    if (start === end) return
    let distance = Infinity, actions = Infinity, best = position
    for (let bits = choices; bits; bits &= bits - 1) {
      const octave = min + 31 - Math.clz32(bits & -bits)
      const steps = Math.abs(octave - position)
      // Keep the automatic view close. For hardware prefer fewer gestures,
      // using physical distance to break ties between equally short routes.
      const cost = guided && steps > 1 && octaveRoute(position, octave, base).reset
        ? 1 + Math.abs(octave) : steps
      if (cost < actions || (cost === actions && steps < distance)) {
        actions = cost
        distance = steps
        best = octave
      }
    }
    position = best
    while (start < end) notes[start++].octave = position
  }
  for (let i = 0; i < notes.length;) {
    let end = i + 1
    while (end < notes.length && notes[end].time - notes[i].time <= grace) end++
    let bestRight = -1, bestTotal = -1, options = 0
    for (let octave = min; octave <= max; octave++) {
      const low = base.low + octave * 12, high = base.high + octave * 12
      let right = 0, total = 0
      for (let j = i; j < end; j++) {
        const note = notes[j]
        if (note.midi < low || note.midi > high) continue
        if ((note.noteHand ?? note.hand) === 'R') right++
        total++
      }
      if (right > bestRight || (right === bestRight && total > bestTotal)) {
        bestRight = right
        bestTotal = total
        options = 0
      }
      if (right === bestRight && total === bestTotal) options |= 1 << (octave - min)
    }
    const common = choices & options
    if (!common) finishPhrase(i)
    choices = common || options
    i = end
  }
  finishPhrase(notes.length)
  const lanes = new Map<number, number>()
  for (const note of notes) lanes.set(note.time, (note.octave ?? 0) * 12)
  return lanes
}

export function outside(e: Expected, range: KeyRangeLike) {
  const pitch = e.midi - (e.octave ?? 0) * 12
  return pitch < range.low || pitch > range.high
}

// Restrict accompaniment to notes excluded from this player's score. Reuse
// the original velocities, durations and pedal events without rewriting MIDI.
export function rangeBacking(tracks: readonly ParsedTrack[], notes: readonly Expected[], cue: RangeCue | null, transpose: number) {
  if (!cue || cue.mode === 'fold' || cue.mode === 'skip') return []
  const excluded = new Map<number, Map<number, Set<number>>>()
  for (const e of notes) {
    if (e.track === undefined || !outside(e, cue.base)) continue
    let times = excluded.get(e.track)
    if (!times) excluded.set(e.track, times = new Map())
    let pitches = times.get(e.time)
    if (!pitches) times.set(e.time, pitches = new Set())
    pitches.add(e.midi)
  }
  return tracks.flatMap(track => {
    const times = excluded.get(track.index)
    return times ? [{ ...track, notes: track.notes.filter(n => times.get(n.time)?.has(n.midi + transpose)) }] : []
  })
}
