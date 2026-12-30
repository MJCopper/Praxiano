// Display-only lighting. Keep saved hand and track colours unchanged.
export const ORANGE_SOURCE = 0xf17a35
export const ORANGE_NOTE = { body: 0xff7108, rim: 0xffb749, halo: 0xff6000, held: 0xff901c }

export function waterfallColor(rgb: number): number {
  if (rgb === ORANGE_SOURCE) return 0xffa120
  if (rgb === 0x579fe4) return 0x32caff
  const r = rgb >> 16, g = (rgb >> 8) & 255, b = rgb & 255
  const peak = Math.max(r, g, b)
  // Lift darker tracks and deepen the low channels of already-bright colours.
  const gain = 1 + (255 - peak) / 510
  const channel = (value: number) => Math.max(0, Math.round((value - (peak - value) * 0.07) * gain))
  return (channel(r) << 16) | (channel(g) << 8) | channel(b)
}
