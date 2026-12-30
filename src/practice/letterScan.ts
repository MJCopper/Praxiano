// Local template OCR for high-contrast, separated keyboard glyphs. Normalise
// each glyph independently to tolerate different font sizes across pages.
export async function scanLetters(file: File, layout: string) {
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height))
  const w = (canvas.width = Math.round(bitmap.width * scale))
  const h = (canvas.height = Math.round(bitmap.height * scale))
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()
  function pixels() {
    const { width, height } = canvas
    const data = ctx.getImageData(0, 0, width, height).data
    const mask = new Uint8Array(width * height)
    let n = 0
    for (let i = 0; i < mask.length; i++) n += mask[i] = Number(data[4 * i + 1] < 140)
    if (n > mask.length / 2) for (let i = 0; i < mask.length; i++) mask[i] = 1 - mask[i]
    return mask
  }
  function runs(length: number, has: (i: number) => boolean) {
    let start = -1
    const ranges: number[][] = []
    for (let i = 0; i <= length; i++) {
      if (i < length && has(i)) {
        if (start < 0) start = i
      } else if (start >= 0) {
        ranges.push([start, i])
        start = -1
      }
    }
    return ranges
  }
  function glyph(mask: Uint8Array, width: number, left: number, right: number, top: number, bottom: number) {
    let x1 = right,
      x2 = left,
      y1 = bottom,
      y2 = top
    for (let y = top; y < bottom; y++)
      for (let x = left; x < right; x++)
        if (mask[y * width + x]) {
          x1 = Math.min(x1, x)
          x2 = Math.max(x2, x)
          y1 = Math.min(y1, y)
          y2 = Math.max(y2, y)
        }
    const dx = x2 - x1 + 1,
      dy = y2 - y1 + 1
    const grid = Uint8Array.from(
      { length: 144 },
      (_, i) =>
        mask[
          (y1 + Math.floor(((Math.floor(i / 12) + 0.5) * dy) / 12)) * width +
            x1 +
            Math.floor((((i % 12) + 0.5) * dx) / 12)
        ],
    )
    return { grid, ratio: dx / dy }
  }
  const source = pixels()
  canvas.width = canvas.height = 64
  const templates = []
  for (const font of ['sans-serif', 'monospace', 'serif'])
    for (const key of new Set(layout + '[]+')) {
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, 64, 64)
      ctx.font = '44px ' + font
      ctx.fillStyle = 'black'
      ctx.fillText(key, 5, 48)
      templates.push({ key, ...glyph(pixels(), 64, 0, 64, 0, 64) })
    }
  const lines: string[] = []
  let count = 0
  for (const [a, b] of runs(h, (y) => source.subarray(y * w, (y + 1) * w).includes(1))) {
    if (b - a < 6) continue
    let line = ''
    for (const [l, r] of runs(w, (x) => {
      for (let y = a; y < b; y++) if (source[y * w + x]) return true
      return false
    })) {
      if (++count > 5000) throw Error('Too many symbols')
      const sample = glyph(source, w, l, r, a, b)
      let best = 0.38,
        letter = '�'
      for (const template of templates) {
        let cost = Math.abs(Math.log(template.ratio / sample.ratio)) * 0.18
        for (let i = 0; i < 144 && cost < best; i++) cost += Number(template.grid[i] !== sample.grid[i]) / 144
        if (cost < best) {
          best = cost
          letter = template.key
        }
      }
      line += letter
    }
    if (line) lines.push(line)
  }
  return lines.join('\n')
}
