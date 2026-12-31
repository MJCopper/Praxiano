import { applyPlan, type HandPlan } from './handPlan'
import { parseMidiBuffer } from '../utils/midiParser'
import { songKey } from '../utils/songIdentity'
import type { Analysis, Hand, Reach } from './curriculum'
export function analyse(
  bytes: ArrayBuffer,
  path: string,
  options: { rhMaxFingers?: number; lhMaxFingers?: number; handPlan?: HandPlan } = {},
): Analysis {
  const song = applyPlan(parseMidiBuffer(bytes, path.split(/[\\/]/).at(-1)!, path, options), options.handPlan)
  const notes = song.tracks
    .filter((t) => !t.isDrum)
    .flatMap((t) => t.notes)
    .sort((a, b) => a.time - b.time)
  if (!notes.length) throw Error('No playable notes')
  const a: Analysis = {
    revision: songKey(bytes),
    hands: 0,
    low: 128,
    high: -1,
    span: 0,
    chord: 0,
    leaps: 0,
    seconds: song.duration,
    density: notes.length / Math.max(1, song.duration),
    tempo: song.bpm,
    rhythm: 0,
    independence: 0,
  }
  const last = new Map<string, number>()
  let groups = 0,
    independent = 0,
    off = 0
  for (let i = 0; i < notes.length;) {
    const at = notes[i].time,
      start = i
    const spans = new Map<string, Reach>()
    while (i < notes.length && notes[i].time - at < 0.03) {
      const n = notes[i++],
        key = n.midi,
        h = n.hand ?? '?'
      a.low = Math.min(a.low, key)
      a.high = Math.max(a.high, key)
      a.hands |= h === 'L' ? 1 : h === 'R' ? 2 : 4
      const side = h === 'L' ? 'left' : 'right'
      const range = spans.get(h) ?? { low: key, high: key }
      range.low = Math.min(range.low, key)
      range.high = Math.max(range.high, key)
      spans.set(h, range)
      a.span = Math.max(a.span, range.high - range.low)
      if (h !== '?') {
        const r = (a[side] ??= { low: key, high: key })
        r.low = Math.min(r.low, key)
        r.high = Math.max(r.high, key)
      }
    }
    for (const [hand, r] of spans) {
      const prev = last.get(hand)
      if (prev !== undefined && Math.abs(prev - r.high) >= 7) a.leaps++
      last.set(hand, r.high)
    }
    if (spans.size === 1) independent++
    const beat = (at * song.bpm) / 60
    if (Math.abs(beat - Math.round(beat)) > 0.1) off++
    groups++
    a.chord = Math.max(a.chord, i - start)
  }
  a.leaps /= groups
  a.rhythm = off / groups
  a.independence = a.hands === 3 ? independent / groups : 0
  return a
}
export type Cue = { time: number; keys: number[] }
export function passage(
  notes: { time: number; midi: number; hand?: string }[],
  start: number,
  end: number,
  hand: Hand,
) {
  const cues: Cue[] = []
  for (const n of notes
    .filter((n) => n.time >= start && n.time < end && (hand === 'B' || n.hand === hand))
    .sort((a, b) => a.time - b.time)) {
    const last = cues.at(-1)
    if (last && n.time - last.time < 0.035) {
      if (!last.keys.includes(n.midi)) last.keys.push(n.midi)
    } else cues.push({ time: n.time, keys: [n.midi] })
  }
  return cues
}
