import type { FingerModel } from './fingerLearning'
import { Midi } from '@tonejs/midi'
import { parseMidi, writeMidi, type MidiEvent } from 'midi-file'
import { encodeHandMapMeta } from '../utils/handMetadata'
import { fingerMeta } from '../utils/fingering'
import { suggestFingering, type HandSize } from './suggestFingering'
import type { ParsedMidi } from '../types'

export const levels = ['Simple', 'Easy', 'Medium', 'Hard'] as const
export type Fit = { min: number; max: number }
type Voice = { midi: number; time: number; duration: number; velocity: number; finger?: number }
type Source = Voice & { track: number; hand?: string }
export function phraseBars(notes: { time: number; duration: number }[], starts: number[], duration: number) {
  const last = starts.filter((t) => t < duration).length
  const sorted = [...notes].sort((a, b) => a.time - b.time)
  const gaps: number[] = []
  let end = 0,
    i = 0
  for (const t of starts) {
    while (i < sorted.length && sorted[i].time < t - 0.02) {
      const n = sorted[i++]
      end = Math.max(end, n.time + n.duration)
    }
    gaps.push((sorted[i]?.time ?? duration) - end)
  }
  const ranges: { from: number; to: number }[] = []
  let from = 0
  while (from < last) {
    let to = last
    if (last - from > 6) {
      let best = -Infinity
      for (let j = from + 2; j <= Math.min(last - 2, from + 6); j++) {
        const score = Math.min(2, gaps[j]) - 0.16 * Math.abs(j - from - 4)
        if (score > best) {
          best = score
          to = j
        }
      }
    }
    ranges.push({ from: from + 1, to })
    from = to
  }
  return ranges
}
export function makeLesson(
  song: ParsedMidi,
  level: number,
  fit: Fit | null,
  lead: number,
  size: HandSize,
  weak: number[] = [],
  starts: number[] = [],
  learned?: FingerModel,
) {
  if (
    !Number.isInteger(level) ||
    level < 0 ||
    level > 3 ||
    (fit && (fit.min < 0 || fit.max > 127 || fit.max - fit.min < 11))
  )
    throw Error('Invalid settings')
  const source: Source[] = []
  for (const track of song.tracks)
    if (!track.isDrum)
      for (const n of track.notes) {
        if (n.duration > 0)
          source.push({
            midi: n.midi,
            time: n.time,
            duration: n.duration,
            velocity: n.velocity,
            hand: n.hand,
            track: track.index,
            finger: n.finger,
          })
      }
  source.sort((a, b) => a.time - b.time || a.midi - b.midi)
  if (!source.length) throw Error('Empty song')
  const voices: { L: Voice[]; R: Voice[] } = { L: [], R: [] }
  const last = { L: -Infinity, R: -Infinity }
  const center = {
    L: fit ? fit.min + (fit.max - fit.min) * 0.26 : 48,
    R: fit ? fit.min + (fit.max - fit.min) * 0.74 : 72,
  }
  const held = new Map<number, Voice>()
  let shifted = 0,
    bar = 1
  const weakSet = new Set(weak)
  const raw = song._unmovedRaw ?? song._raw
  const out = new Midi()
  if (raw) {
    const header = new Midi(raw).header.toJSON()
    out.header.fromJSON({ ...header, meta: header.meta.filter((m) => !m.text.startsWith('PRAXIANO_')) })
  }
  let tempoIndex = -1
  const tempos = out.header.tempos
  const hasRight = source.some((n) => n.hand === 'R')
  for (let i = 0; i < source.length;) {
    const at = source[i].time,
      group: Source[] = []
    while (i < source.length && source[i].time - at < 0.028) group.push(source[i++])
    while (tempoIndex + 1 < tempos.length && (tempos[tempoIndex + 1].time ?? 0) <= at) tempoIndex++
    const beat = 60 / (tempos[tempoIndex]?.bpm || 120)
    while (bar < starts.length && starts[bar] <= at + 0.001) bar++
    const density = Math.max(level ? 1 : 0, level - (weakSet.has(bar) ? 1 : 0))
    const used = new Set<number>()
    const right = group.filter((n) => (lead < 0 ? n.hand !== 'L' : n.track === lead))
    const melody = (
      right.length ? right : lead < 0 && !hasRight && (!level || group.length > 1) ? group : []
    ).sort((a, b) => b.midi - a.midi)
    const bass = group
      .filter((n) => n !== melody[0] && (n.hand === 'L' || n.midi < (melody[0]?.midi ?? 60)))
      .sort((a, b) => a.midi - b.midi)
    for (const hand of ['R', 'L'] as const) {
      const candidates = hand === 'R' ? melody : bass
      const max = hand === 'R' ? [1, 1, 2, 4][density] : [0, 1, 2, 3][density]
      const gap = (hand === 'R' ? [0.4, 0.3, 0.15, 0] : [0, 1, 0.5, 0])[density] * beat
      if (!max || (at - last[hand] < gap - 0.002 && i < source.length)) continue
      const keys: number[] = []
      for (const n of candidates) {
        if (keys.length >= max) break
        const options = fit
          ? Array.from({ length: 11 }, (_, j) => (n.midi % 12) + 12 * j).filter(
              (k) => k >= fit.min && k <= fit.max,
            )
          : [n.midi]
        const pitch = options
          .filter(
            (k) =>
              !used.has(k) &&
              keys.every((x) => Math.abs(x - k) <= (size === 'small' ? 9 : 12)) &&
              (hand === 'R' || [...used].every((v) => k < v || keys.includes(v))),
          )
          .sort((a, b) => {
            const cost = (k: number) =>
              Math.abs(k - n.midi) +
              0.55 * Math.abs(k - center[hand]) +
              (held.has(k) && held.get(k)!.time + held.get(k)!.duration > at ? 6 : 0)
            return cost(a) - cost(b)
          })[0]
        if (pitch === undefined) continue
        const prev = held.get(pitch)
        if (prev && prev.time + prev.duration > at) prev.duration = Math.max(0.001, at - prev.time)
        const note = { ...n, time: at, midi: pitch, finger: pitch === n.midi ? n.finger : undefined }
        if (pitch !== n.midi) shifted++
        voices[hand].push(note)
        held.set(pitch, note)
        keys.push(pitch)
        used.add(pitch)
        last[hand] = at
      }
      if (keys.length) center[hand] = keys[0]
    }
  }
  const tags: string[] = ['PRAXIANO_HANDS_APPROVED']
  let count = 0
  for (const h of ['R', 'L'] as const) {
    const notes = voices[h]
    if (!notes.length) continue
    count += notes.length
    const track = out.addTrack()
    track.channel = h === 'R' ? 0 : 1
    track.name = h === 'R' ? 'Piano Right Hand' : 'Piano Left Hand'
    const index = out.tracks.length - 1
    const fingers = suggestFingering(
      notes.map((n) => ({ ...n, dur: n.duration })),
      h,
      size,
      undefined,
      learned,
    )
    notes.forEach((n) => track.addNote({ midi: n.midi, time: n.time, duration: n.duration, velocity: n.velocity }))
    tags.push(
      encodeHandMapMeta(
        index,
        notes.map(() => h),
        notes.map(() => 'manual'),
      ).text,
    )
    const hint = fingerMeta(
      index,
      notes.map((n, i) => ({ finger: n.finger ?? fingers[i] })),
    )
    if (hint) tags.push(hint.text)
  }
  if (!count) throw Error('Empty selection')
  const file = parseMidi(out.toArray())
  const meta: MidiEvent[] = tags.map((text) => ({ deltaTime: 0, meta: true, type: 'text', text }))
  file.tracks[0].unshift(...meta)
  return { bytes: new Uint8Array(writeMidi(file)), shifted, count, left: voices.L.length, right: voices.R.length }
}
