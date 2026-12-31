import { assignHands } from '../utils/handAssignment'
import { defaults, resolveHands } from './resolveHands'
import type { Limits } from './handAnalysis'

export { defaults }
type Note = { midi: number; time: number; duration: number }

// Strip track identity before either reader sees the notes.
export function blindHands(input: readonly Note[], limits: Limits, width = 4, weights = defaults) {
  const notes = input.map(({ midi, time, duration }, i) => ({ midi, time, duration, i }))
    .sort((a, b) => a.time - b.time || a.midi - b.midi || a.duration - b.duration)
  if (!notes.length) return []
  const rules = assignHands(notes, { ...limits, secondReading: false }).assignments
  const predictions = resolveHands(notes, rules, limits, width, weights)
  const output = new Array<(typeof predictions)[number]>(notes.length)
  notes.forEach((n, i) => { output[n.i] = predictions[i] })
  return output
}
