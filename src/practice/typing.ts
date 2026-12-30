export type LetterCue = { time: number; keys: number[] }
export function parseLetters(text: string, layout: string, base: number, bpm: number) {
  const cues: LetterCue[] = []
  let time = 0,
    invalid = 0
  for (const line of text.split(/\r?\n/)) {
    const stamp = /^\s*(\d+\.\d+)\s+/.exec(line)
    if (stamp) time = (Number(stamp[1]) * 90) / bpm
    const tokens = stamp
      ? [line.slice(stamp[0].length).trim()]
      : (line.match(/\[[^\]]+\]|(?:↑|↓)?\?\d+|(?:↑|↓)?.(?:\+(?:↑|↓)?.)*/gu) ?? [])
    for (let token of tokens) {
      if (!token.trim()) continue
      if (!stamp && token.length > 2 && token.startsWith('[') && token.endsWith(']')) token = token.slice(1, -1)
      const keys: number[] = []
      for (const raw of token.match(/\?\d+|[↑↓]?.|./gu) ?? []) {
        if (raw === '+' || !raw.trim()) continue
        const index = layout.indexOf(raw.slice(-1).toUpperCase())
        const key = raw.startsWith('?')
          ? +raw.slice(1)
          : base + index + (raw.startsWith('↑') ? 12 : raw.startsWith('↓') ? -12 : 0)
        if ((index < 0 && !raw.startsWith('?')) || key < 0 || key > 127) {
          invalid++
          continue
        }
        if (!keys.includes(key)) keys.push(key)
      }
      if (keys.length) {
        cues.push({ time, keys })
        time += 60 / bpm
      }
    }
  }
  return { cues: cues.sort((a, b) => a.time - b.time), invalid }
}
// Keep a chord on one physical layer where possible. Penalise jumps between positions.
export function recommendedShift(keys: number[], base: number, width: number, upper: boolean, previous: number) {
  let best = 0,
    cost = Infinity
  for (let s = -60; s <= 60; s++) {
    const indexes = keys.map((k) => k - base - s)
    const outside = indexes.filter((n) => n < 0 || n >= width + (upper ? 12 : 0)).length
    const mixed = indexes.some((n) => n >= width) && indexes.some((n) => n < 12)
    const score =
      outside * 10000 +
      Number(mixed) * 120 +
      Math.abs(s - previous) * 1.8 +
      Math.abs(s) * 0.25 +
      (s % 12 === 0 ? 0 : 3)
    if (score < cost) {
      cost = score
      best = s
    }
  }
  return best
}
export function keyVelocity(mode: string, nominal: number, gap: number, random = Math.random()) {
  const delta =
    mode === 'random'
      ? (random - 0.5) * 30
      : mode === 'predictive'
        ? gap < 45
          ? -4
          : gap < 170
            ? 10
            : gap > 650
              ? -8
              : 0
        : 0
  return Math.min(127, Math.max(1, Math.round(nominal + delta)))
}
