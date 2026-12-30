// Local categorical transition model. It biases the existing ergonomic search,
// so learned preferences cannot override fixed fingers or a held-key constraint.
export type FingerModel = Record<string, number[]>
export function learnTransitions(
  notes: { midi: number; time: number; finger?: number }[],
  hand: string,
  counts: FingerModel,
) {
  let examples = 0
  for (let i = 1; i < notes.length; i++) {
    const a = notes[i - 1],
      b = notes[i]
    if (!a.finger || !b.finger || b.time - a.time < 0.04 || b.time - a.time > 2 || Math.abs(a.midi - b.midi) > 12)
      continue
    if ((notes[i - 2] && a.time - notes[i - 2].time < 0.04) || (notes[i + 1] && notes[i + 1].time - b.time < 0.04))
      continue
    const key = [hand, b.midi - a.midi, a.finger].join('/')
    const row = (counts[key] ??= Array(5).fill(0))
    row[b.finger - 1]++
    examples++
  }
  return examples
}
export function fingerBias(model: FingerModel | undefined, hand: string, delta: number, from: number, to: number) {
  const row = model?.[[hand, delta, from].join('/')]
  if (!Array.isArray(row) || row.length !== 5) return 0
  const n = row.reduce((a, b) => a + b, 0)
  return Number.isFinite(n) && n > 0 ? (-1.5 * (row[to - 1] - n / 5)) / (n + 5) : 0
}
