import { legacyHandApprovalPath } from '../utils/handMetadata'
import { chordEffort, type HandSize } from './suggestFingering'
import type { Hand, ParsedMidi, ParsedNote } from '../types'
import { blindHands } from './blindHands'
import { handReaderVersion } from '../utils/handModelReader'
import { cacheAnalysis } from '../utils/handReadCache'
import { trackHand } from '../utils/practiceReadiness'

export const engineVersion = 'hands8-' + handReaderVersion
export type Limits = { lhMaxFingers: number; rhMaxFingers: number; handSize?: HandSize }
export const isFingerExercise = (name: string) => /exercise|hanon|finger drill/i.test(name)
export const analysisKey = (key: string, limits: Limits, name = '', path = '') =>
  engineVersion +
  ':' +
  key +
  ':' +
  limits.lhMaxFingers +
  '/' +
  limits.rhMaxFingers +
  ':' +
  (limits.handSize ?? 'medium') +
  (isFingerExercise(name) ? ':exercise' : '') +
  (legacyHandApprovalPath(path || name) ? ':legacy' : '')

// Stable ordinals are in file track order, independent of display range and tempo.
export function pianoPart(song: ParsedMidi) {
  const tracks = song.tracks.filter((t) => !t.isDrum && t.group === 'piano' && t.notes.length)
  if (!tracks.length || tracks.length > 2) return
  const pair = song._stavePairs?.find((p) => p.every((i) => tracks.some((t) => t.index === i)))
  const hands = tracks.map((t) => (pair ? (pair[0] === t.index ? 'R' : 'L') : trackHand(t)))
  if (tracks.length === 2 && (!hands[0] || !hands[1] || hands[0] === hands[1])) return
  const notes = tracks.flatMap((t) => t.notes)
  if (!notes.some((n) => n.hand === 'L') || !notes.some((n) => n.hand === 'R')) return
  return { tracks, hands, notes }
}

export const issues = [
  'More than five keys',
  'Stretch over 15 semitones',
  'Stretch over an octave',
  'Shared key',
  'Hands crossed',
  'Fast leap',
  'Finger conflict',
  'Overlapping pitch',
]
export const locked = (n: ParsedNote) => n.handSource === 'manual' || !!n.finger
// MIDI note-offs identify a pitch and channel, not a particular attack. Merging
// overlapping voices on the same key can silently swap their release times.
export function overlappingNotes(notes: ParsedNote[]) {
  const overlap = new Set<ParsedNote>()
  const held = new Map<number, ParsedNote>()
  for (const n of notes.slice().sort((a, b) => a.time - b.time)) {
    const prev = held.get(n.midi)
    if (prev && prev.time + prev.duration > n.time + 1e-6) {
      overlap.add(n)
      overlap.add(prev)
      if (prev.time + prev.duration > n.time + n.duration) continue
    }
    held.set(n.midi, n)
  }
  return overlap
}
type Point = { i: number; n: ParsedNote; rule: Hand; model: Hand; confidence: number }
type Shape = { L: number[]; R: number[]; time: number }
function shape(group: { n: ParsedNote }[], hands: Hand[]): Shape {
  const s: Shape = { L: [], R: [], time: group[0].n.time }
  group.forEach(({ n }, j) => s[hands[j]].push(n.midi))
  return s
}

function evaluate(group: { n: ParsedNote }[], hands: Hand[], neighbours: Shape[], limits: Limits) {
  const s = shape(group, hands)
  let flags = 0,
    cost = 0
  for (const h of ['L', 'R'] as const) {
    const keys = [...new Set(s[h])]
    if (!keys.length) continue
    const span = keys[keys.length - 1] - keys[0]
    if (keys.length > 5) flags |= 1
    if (span > 15) flags |= 2
    else if (span > 12) flags |= 4
    cost += 3 * Math.max(0, keys.length - (h === 'L' ? limits.lhMaxFingers : limits.rhMaxFingers))
    cost += Math.max(0, span - 9) ** 2
    if (keys.length > 1 && keys.length <= 5) {
      const fixed = keys.map(
        (k) => group.find((p, j) => p.n.midi === k && hands[j] === h && p.n.finger)?.n.finger,
      )
      const effort = chordEffort(keys, fixed, h, limits.handSize ?? 'medium')
      if (!Number.isFinite(effort)) flags |= 64
      cost += Math.min(20, effort)
    }
    for (const other of neighbours) {
      const dt = Math.abs(other.time - s.time)
      const prev = other[h]
      if (!prev.length || dt > 1) continue
      const distance = Math.abs(keys[0] + keys[keys.length - 1] - prev[0] - prev[prev.length - 1]) / 2
      if (dt < 0.14 && distance > 12) flags |= 32
      cost += Math.min(20, distance * (1 - dt))
      // Reward recurring bass/chord shapes and stable ownership of repeated keys.
      if (keys.length === prev.length && keys.every((k, i) => k - keys[0] === prev[i] - prev[0])) cost -= 2
      for (const key of keys) if (other[h === 'L' ? 'R' : 'L'].includes(key)) cost += 4
    }
  }
  if (s.L.some((k) => s.R.includes(k))) flags |= 8
  if (s.L.length && s.R.length && s.L[s.L.length - 1] > s.R[0]) flags |= 16
  return { flags, cost: cost + (flags & 1 ? 200 : 0) + (flags & 8 ? 100 : 0) + (flags & 16 ? 16 : 0) }
}

// Recheck a proposed split against the actual neighbouring assignments.
// Uses the same chord and motion rules as the offline reader, without inference.
export function previewFlags(
  notes: ParsedNote[],
  groups: number[][],
  at: number,
  selected: (i: number) => Hand,
  limits: Limits,
) {
  const neighbours: Shape[] = []
  for (let j = Math.max(0, at - 2); j <= Math.min(groups.length - 1, at + 2); j++) {
    if (j === at) continue
    const group = groups[j]
    neighbours.push(
      shape(
        group.map((i) => ({ n: notes[i] })),
        group.map(selected),
      ),
    )
  }
  const group = groups[at]
  return evaluate(
    group.map((i) => ({ n: notes[i] })),
    group.map(selected),
    neighbours,
    limits,
  ).flags
}

// Three bytes per note. Source, rule, model, Smart, guarded Reanalyse and raw blind prediction are independent
// fields. Confidence is the model's internal score, not a calibrated probability.
export function analyseHands(song: ParsedMidi, key: string, limits: Limits) {
  const part = pianoPart(song)
  if (!part) return
  const notes = part.notes
  const predictions = blindHands(notes, limits)
  const groups: Point[][] = []
  const overlap = overlappingNotes(part.notes)
  const sorted = part.notes
    .map((n, i) => ({ n, i, ...predictions[i] }))
    .sort((a, b) => a.n.time - b.n.time || a.n.midi - b.n.midi)
  for (const p of sorted) {
    if (!groups.length || p.n.time - groups[groups.length - 1][0].n.time > 0.001) groups.push([])
    groups[groups.length - 1].push(p)
  }
  const exercise = isFingerExercise(song.fileName)
  const shapes = groups.map((g) =>
    shape(
      g,
      g.map((p) => p.n.hand!),
    ),
  )
  const bytes = new Uint8Array(notes.length * 3)
  groups.forEach((g, index) => {
    const neighbours = shapes.slice(Math.max(0, index - 2), index).concat(shapes.slice(index + 1, index + 3))
    const original = g.map((p) => p.n.hand!)
    const base = evaluate(g, original, neighbours, limits)
    let smart = original,
      best = base.cost
    const rebuilt = g.map(({ n, i }) =>
      exercise || overlap.has(n) || locked(n) ? n.hand! : predictions[i].hand,
    )
    // Locks are applied only after prediction. A partially locked chord may
    // no longer support the proposed split. Keep the original in that case.
    if (rebuilt.some((h, j) => h !== original[j]) && g.some((p) => overlap.has(p.n) || locked(p.n))) {
      const risk = evaluate(g, rebuilt, [], limits).flags
      if (risk & ~base.flags & (1 | 2 | 8 | 64)) rebuilt.splice(0, rebuilt.length, ...original)
    }
    const candidates = [rebuilt, g.map((p) => p.model), g.map((p) => p.rule), original]
    if (g.length <= 10 && base.flags) {
      for (let j = 0; j <= g.length; j++) candidates.push(g.map((_, k) => (k < j ? 'L' : 'R')))
    }
    const seen = new Set<string>()
    for (const proposal of candidates) {
      const hands = proposal.map((h, j) =>
        exercise || overlap.has(g[j].n) || locked(g[j].n) ? original[j] : h,
      )
      const signature = hands.join('')
      if (seen.has(signature)) continue
      seen.add(signature)
      const { flags, cost } = hands.every((h, j) => h === original[j])
        ? base
        : evaluate(g, hands, neighbours, limits)
      if (flags & ~base.flags & (1 | 2 | 8 | 64)) continue
      let score = cost,
        changes = 0,
        supported = true
      hands.forEach((h, j) => {
        const p = g[j]
        if (h !== p.model) score += 4 + 10 * p.confidence
        if (h !== p.rule) score += 2
        if (h !== original[j]) {
          changes++
          // Smart needs a second reason to disturb the recorded split.
          if (h !== predictions[p.i].hand || (h !== p.rule && (h !== p.model || p.confidence < 0.75)))
            supported = false
        }
      })
      // Only repair clear physical problems. Never trade one severe fault for another.
      const penalty = changes * (song._handsApproved ? 10 : song._handTagsRestored ? 8 : 5)
      if (
        !song._handsVerified &&
        supported &&
        base.flags & 3 &&
        !(flags & (1 | 2 | 4 | 8 | 16 | 32 | 64)) &&
        score + penalty < best
      ) {
        best = score + penalty
        smart = hands
      }
    }
    g.forEach((p, j) => {
      bytes[3 * p.i] = [original[j], p.rule, p.model, smart[j], rebuilt[j], predictions[p.i].hand].reduce(
        (b, h, k) => b | (h === 'R' ? 1 << k : 0),
        0,
      )
      // Mark strong neural votes for review when the physical decoder disagrees.
      const right = predictions[p.i].lessonRight
      if (right >= 0.9 || right <= 0.1) bytes[3 * p.i] |= 128
      bytes[3 * p.i + 1] = Math.round(255 * p.confidence)
      bytes[3 * p.i + 2] = base.flags | (overlap.has(p.n) ? 128 : 0)
    })
  })
  cacheAnalysis(analysisKey(key, limits, song.fileName, song._filePath), bytes)
  return bytes
}
