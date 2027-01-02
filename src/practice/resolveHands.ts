import type { Hand } from '../types'
import { lessonReader } from './lessonReader'
import modelWeights from './lessonWeights.json'
import type { HandInput } from '../utils/handAssignment'
import { chordEffort } from './suggestFingering'
import type { Limits } from './handAnalysis'

type Note = { midi: number; time: number; duration: number }
type Position = { keys: number[]; time: number; centre: number }
type State = {
  score: number
  L?: Position
  R?: Position
  held: (Note & { hand: Hand })[]
  path?: Path
}
type Path = { previous?: Path; hands: Hand[]; start: number }
const sides = ['L', 'R'] as const
const span = (keys: number[]) => (keys.length ? keys[keys.length - 1] - keys[0] : 0)
export const defaults = { movement: 1, physical: 1, model: 0.35, continuity: 2 }

const predictLesson = lessonReader(modelWeights)
type Reading = { hand: Hand; confidence: number }
type Prediction = Reading & { rule: Hand; model: Hand; lessonRight: number }

// V4 supplies the only neural score. Resolve whole chords and phrases
// against the rule split, playable reach, held notes and hand movement.
export function resolveHands(
  input: readonly HandInput[],
  engine: Reading[],
  limits: Limits,
  width = 4,
  weights = defaults,
) {
  const notes = input.map(({ midi, time, duration }) => ({ midi, time, duration: duration ?? 0 }))
  return decodeScores(notes, engine, predictLesson(notes), limits, width, weights)
}

// Offline evaluation uses this exact decoder for candidate and installed scores.
export function decodeScores(
  input: readonly Note[],
  engine: Reading[],
  lesson: Float32Array,
  limits: Limits,
  width = 4,
  weights = defaults,
) {
  if (input.length !== lesson.length || input.length !== engine.length || !Number.isInteger(width) || width < 1)
    throw Error('Invalid hand decoder input')
  const notes = input.map((n, i) => ({ midi: n.midi, time: n.time, duration: n.duration, i }))
  notes.sort((a, b) => a.time - b.time || a.midi - b.midi || a.duration - b.duration)
  const output = new Array<Prediction>(notes.length)
  let beam: State[] = [{ score: 0, held: [] }]
  for (let start = 0, end = 0; start < notes.length; start = end) {
    const time = notes[start].time
    end = start + 1
    while (end < notes.length && notes[end].time - time <= 0.001) end++
    const group = notes.slice(start, end).sort((a, b) => a.midi - b.midi || a.time - b.time)
    const rule = group.map((n) => engine[n.i].hand)
    const neural = group.map(({ i }): Hand => lesson[i] >= 0.5 ? 'R' : 'L')
    const options = [rule, neural]
    if (group.length <= 10)
      for (let split = 0; split <= group.length; split++)
        options.push(group.map((_, i) => (i < split ? 'L' : 'R')))
    const seen = new Set<string>()
    const next: State[] = []
    for (const prev of beam) prev.held = prev.held.filter((n) => n.time + n.duration > time + 0.09)
    for (const hands of options) {
      const code = hands.join('')
      if (seen.has(code)) continue
      seen.add(code)
      let cost = 0
      const pos: Partial<Record<Hand, Position>> = {}
      group.forEach((n, i) => {
        if (hands[i] !== rule[i]) cost += 2
        if (hands[i] !== neural[i]) cost += weights.model * (4 + 10 * Math.abs(2 * lesson[n.i] - 1))
      })
      for (const h of sides) {
        const keys = [...new Set(group.filter((_, j) => hands[j] === h).map((n) => n.midi))]
        if (!keys.length) continue
        pos[h] = { keys, time, centre: keys[0] + span(keys) / 2 }
        const max = h === 'L' ? limits.lhMaxFingers : limits.rhMaxFingers
        if (keys.length > 5 || span(keys) > 15) cost += 500
        cost += weights.physical * (3 * Math.max(0, keys.length - max) + Math.max(0, span(keys) - 10) ** 2)
        if (keys.length > 1 && keys.length <= 5)
          cost += weights.physical * Math.min(20, chordEffort(keys, [], h, limits.handSize ?? 'medium'))
      }
      if (pos.L && pos.R) {
        if (pos.L.keys.some((k) => pos.R!.keys.includes(k))) cost += 100
        if (pos.L.centre > pos.R.centre) cost += 4
      }
      for (const prev of beam) {
        let score = prev.score + cost
        for (const h of sides) {
          const p = pos[h],
            last = prev[h],
            other = prev[h === 'L' ? 'R' : 'L']
          if (!p) continue
          if (last && time - last.time < 1) {
            const d = Math.abs(last.centre - p.centre)
            score += weights.movement * Math.min(24, d * (1 - time + last.time))
            if (
              p.keys.length === last.keys.length &&
              p.keys.every((k, i) => k - p.keys[0] === last.keys[i] - last.keys[0])
            )
              score -= weights.continuity * 2
          }
          if (other && time - other.time < 0.8 && p.keys.some((k) => other.keys.includes(k)))
            score += weights.continuity * 3
          // MIDI lengths may include pedal. Treat impossible holds as soft evidence.
          if (prev.held.length) {
            let low = p.keys[0], high = p.keys[p.keys.length - 1], count = p.keys.length
            for (let i = 0; i < prev.held.length; i++) {
              const n = prev.held[i]
              if (n.hand !== h || p.keys.includes(n.midi)) continue
              low = Math.min(low, n.midi)
              high = Math.max(high, n.midi)
              let duplicate = false
              for (let j = 0; j < i; j++) {
                if (prev.held[j].hand === h && prev.held[j].midi === n.midi) {
                  duplicate = true
                  break
                }
              }
              if (!duplicate) count++
            }
            if (count > 5 || high - low > 15) score += 7 * weights.physical
          }
        }
        next.push({
          score,
          L: pos.L ?? prev.L,
          R: pos.R ?? prev.R,
          held: prev.held,
          path: { previous: prev.path, hands, start },
        })
      }
    }
    beam = next.sort((a, b) => a.score - b.score).slice(0, width)
    for (const s of beam) {
      const held = group.map((n, i) => ({ ...n, hand: s.path!.hands[i] }))
      s.held = s.held.concat(held).slice(-16)
    }
    // Paths refer to the pitch order within this onset.
    group.forEach((n, i) => {
      notes[start + i] = n
    })
  }
  for (let path = beam[0].path; path; path = path.previous) {
    const start = path.start
    path.hands.forEach((hand, i) => {
      const n = notes[start + i],
        right = lesson[n.i]
      output[n.i] = {
        hand,
        rule: engine[n.i].hand,
        lessonRight: right,
        model: right >= 0.5 ? 'R' : 'L',
        confidence: Math.abs(2 * right - 1),
      }
    })
  }
  return output
}
