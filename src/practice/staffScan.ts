// Approximate filled noteheads on straight five-line staves. Coordinates are
// normalised to line spacing, so scans need no device-specific DPI setting.
export function staffScan({ data, width, height }: ImageData, clef: string, beat: number) {
  const ink = new Uint8Array(width * height)
  const lines: number[] = []
  let first = -1
  for (let y = 0; y < height; y++) {
    let count = 0
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      count += ink[i] = Number(data[i * 4 + 3] > 120 && data[i * 4 + 1] < 140)
    }
    if (count > width * 0.32) {
      if (first < 0) first = y
    } else if (first >= 0) {
      lines.push(Math.floor((first + y - 1) / 2))
      first = -1
    }
  }
  const notes: { midi: number; time: number; duration: number; hand: 'L' | 'R' }[] = []
  let staff = 0,
    time = -beat
  let system: { x: number; step: number; score: number; bass: boolean }[] = []
  function flush(gap: number) {
    let x0 = Infinity
    for (const { x, step, bass } of system.sort((a, b) => a.x - b.x)) {
      if (Math.abs(x - x0) > gap * 0.65) {
        time += beat
        x0 = x
      }
      const degree = (bass ? 4 : 2) + step
      const midi = (bass ? 36 : 60) + Math.floor(degree / 7) * 12 + [0, 2, 4, 5, 7, 9, 11][(degree + 7) % 7]
      notes.push({ midi, time, duration: beat * 0.9, hand: bass ? 'L' : 'R' })
    }
    system = []
  }
  for (let i = 0; i + 4 < lines.length; i++) {
    const top = lines[i],
      gap = (lines[i + 4] - top) / 4
    if (
      gap < 5 ||
      gap > width / 20 ||
      lines.slice(i, i + 5).some((y, j) => Math.abs(y - top - j * gap) > gap * 0.2)
    )
      continue
    const bass = clef === 'bass' || (clef === 'pair' && staff % 2 === 1)

    const candidates: { x: number; step: number; score: number }[] = []
    const r = Math.round(gap * 0.36)
    for (let step = -2; step <= 10; step++) {
      const y = Math.round(top + ((8 - step) * gap) / 2)
      if (y < gap || y >= height - gap) continue
      for (let x = Math.ceil(gap); x < width - gap; x++) {
        if (!ink[y * width + x]) continue
        let core = 0,
          edge = 0,
          total = 0
        for (let j = -r; j <= r; j++) {
          if (Math.abs(j) <= gap * 0.13 && step % 2 === 0) continue
          const p = (y + j) * width + x
          for (let k = -r; k <= r; k++) {
            core += ink[p + k]
            total++
          }
          edge += ink[p - 2 * r] + ink[p + 2 * r]
        }
        const score = core / total - edge / (r * 6)
        if (score > 0.74) candidates.push({ x, step, score })
      }
    }
    const found: typeof candidates = []
    for (const c of candidates.sort((a, b) => b.score - a.score)) {
      if (!found.some((p) => Math.abs(p.x - c.x) < gap && Math.abs(p.step - c.step) < 2)) found.push(c)
    }
    system.push(...found.map((c) => ({ ...c, bass })))
    if (bass || clef !== 'pair' || i + 9 >= lines.length) flush(gap)
    staff++
    i += 4
  }
  if (system.length) flush(10)
  return notes
}
