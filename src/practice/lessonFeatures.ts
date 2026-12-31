// Training and inference share canonical order. Track order, channel, existing
// hands, model predictions and controller range never enter a feature vector.
type Note = { time: number; duration: number; midi: number }
export const windowSize = 128
export const featureCount = 16
export function lessonFeatures(input: readonly Note[]) {
  const notes = input
    .map(({ time, midi, duration }, i) => ({ time, midi, duration, i }))
    .sort((a, b) => a.time - b.time || a.midi - b.midi || a.duration - b.duration)
  const rows: number[][] = []
  const clip = (v: number) => Math.max(-1, Math.min(1, v))
  for (let i = 0, end = 0; i < notes.length; i = end) {
    const time = notes[i].time
    end = i + 1
    while (end < notes.length && notes[end].time - time <= 0.001) end++
    let low = 127,
      high = 0
    for (let j = i; j < end; j++) {
      low = Math.min(low, notes[j].midi)
      high = Math.max(high, notes[j].midi)
    }
    const from = Math.max(0, i - 24),
      to = Math.min(notes.length, end + 24)
    let min = low,
      max = high,
      sum = 0,
      count = 0
    for (let j = from; j < to; j++) {
      const n = notes[j]
      if (Math.abs(n.time - time) > 2) continue
      min = Math.min(min, n.midi)
      max = Math.max(max, n.midi)
      sum += n.midi
      count++
    }
    for (let j = i; j < end; j++) {
      const n = notes[j],
        k = n.midi
      const prev = notes[j - 1],
        next = notes[j + 1]
      let below = 0,
        above = 0
      for (let p = from; p < i; p++) {
        const a = notes[p]
        if (a.time + a.duration > time + 0.05) {
          if (a.midi < k) below++
          if (a.midi > k) above++
        }
      }
      rows.push(
        [
          (k - 60) / 24,
          n.duration,
          (end - i - 1) / 4,
          (k - low) / 12,
          (high - k) / 12,
          (k - min) / 24,
          (max - k) / 24,
          (k - sum / count) / 12,
          prev ? (k - prev.midi) / 12 : 0,
          next ? (next.midi - k) / 12 : 0,
          prev ? n.time - prev.time : 1,
          next ? next.time - n.time : 1,
          below / 4,
          above / 4,
          Number(k === low),
          Number(k === high),
        ].map(clip),
      )
    }
  }
  return { notes, rows }
}
