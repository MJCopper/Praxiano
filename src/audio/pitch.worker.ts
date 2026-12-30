// Single-voice pitch estimation using cumulative mean normalised differences.
import { detectChords } from './polyphonic'
self.onmessage = ({ data }: MessageEvent<Float32Array | { samples: Float32Array }>) => {
  if ('samples' in data) {
    self.postMessage({ notes: detectChords(data.samples, (progress) => self.postMessage({ progress })) })
    return
  }
  const rate = 8000
  const hop = 160
  const frame = 320
  const difference = new Float32Array(128)
  const notes: { midi: number; time: number; duration: number; confidence: number }[] = []
  let last = -1
  for (let start = 0; start + frame + difference.length < data.length; start += hop) {
    if (start % rate === 0) self.postMessage({ progress: start / data.length })
    let energy = 0
    for (let i = 0; i < frame; i++) energy += data[start + i] ** 2
    if (energy / frame < 0.00002) {
      last = -1
      continue
    }
    let total = 0
    let lag = 0
    for (let tau = 1; tau < difference.length; tau++) {
      let sum = 0
      for (let i = 0; i < frame; i++) sum += (data[start + i] - data[start + i + tau]) ** 2
      total += sum
      difference[tau] = total ? (sum * tau) / total : 1
      if (tau >= 7 && difference[tau - 1] < 0.21 && difference[tau] >= difference[tau - 1]) {
        lag = tau - 1
        break
      }
    }
    if (!lag) {
      last = -1
      continue
    }
    const a = difference[lag - 1],
      b = difference[lag],
      c = difference[lag + 1]
    const period = lag + (a - c) / (2 * (a - 2 * b + c) || 1)
    const pitch = Math.round(69 + 12 * Math.log2(rate / period / 440))
    const previous = notes.at(-1)
    if (previous && pitch === last) {
      previous.duration = (start + hop) / rate - previous.time
      previous.confidence = Math.min(previous.confidence, 1 - b)
    } else notes.push({ midi: pitch, time: start / rate, duration: hop / rate, confidence: 1 - b })
    last = pitch
  }
  self.postMessage({ notes: notes.filter((n) => n.duration >= 0.079) })
}
