// Offline 8 kHz analysis. Reuse the FFT buffers across overlapping windows.
export function detectChords(samples: Float32Array, report = (_fraction: number) => {}) {
  const n = 2048,
    hop = 256,
    rate = 8000
  const re = new Float32Array(n),
    im = new Float32Array(n),
    amp = new Float32Array(n / 2)
  const win = re.map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n))
  const notes: { midi: number; time: number; duration: number; confidence: number }[] = []
  const active = new Map<number, (typeof notes)[number]>()
  for (let start = 0; start + n <= samples.length; start += hop) {
    if (start % (hop * 32) === 0) report(start / samples.length)
    im.fill(0)
    for (let i = 0, j = 0; i < n; i++) {
      re[j] = samples[start + i] * win[i]
      let bit = n >> 1
      while (bit && j & bit) {
        j ^= bit
        bit >>= 1
      }
      j |= bit
    }
    for (let h = 1; h < n; h *= 2) {
      const c = Math.cos(Math.PI / h),
        s = Math.sin(Math.PI / h)
      for (let base = 0; base < n; base += 2 * h) {
        let x = 1,
          y = 0
        for (let a = base; a < base + h; a++) {
          const b = a + h,
            r = x * re[b] - y * im[b],
            v = x * im[b] + y * re[b]
          re[b] = re[a] - r
          im[b] = im[a] - v
          re[a] += r
          im[a] += v
          const next = x * c - y * s
          y = x * s + y * c
          x = next
        }
      }
    }
    let peak = 0
    for (let i = 0; i < n / 2; i++) peak = Math.max(peak, (amp[i] = Math.hypot(re[i], im[i])))
    const peaks: number[] = []
    for (let i = 7; i < amp.length - 1; i++) {
      const l = amp[i - 1],
        m = amp[i],
        r = amp[i + 1]
      if (m < Math.max(1, peak * 0.16) || m <= l || m <= r) continue
      const bin = i + (0.5 * (l - r)) / (l - 2 * m + r)
      if (peaks.some((p) => amp[Math.round(p)] > 1.6 * m && Math.abs(bin - p * Math.round(bin / p)) < 1.2))
        continue
      peaks.push(bin)
      const midi = Math.round(69 + 12 * Math.log2((bin * rate) / n / 440))
      const time = (start + n / 2) / rate
      const last = active.get(midi)
      if (last && time - last.time - last.duration <= (hop * 1.1) / rate)
        last.duration = time - last.time + hop / rate
      else {
        const note = { midi, time, duration: hop / rate, confidence: m / peak }
        active.set(midi, note)
        notes.push(note)
      }
      if (peaks.length >= 10) break
    }
  }
  return notes.filter((n) => n.duration >= 0.064)
}
