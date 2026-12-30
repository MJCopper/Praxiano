// Display-only lighting. Keep saved hand and track colours unchanged.
export const WHITE_KEY_BLUE = 0x318aff
export const ORANGE_SOURCE = 0xf17a35
export const ORANGE_NOTE = { body: 0xff7108, halo: 0xff6000 }

export function waterfallColor(rgb: number): number {
  if (rgb === ORANGE_SOURCE) return 0xffa120
  if (rgb === 0x579fe4) return WHITE_KEY_BLUE
  const r = rgb >> 16, g = (rgb >> 8) & 255, b = rgb & 255
  const peak = Math.max(r, g, b)
  // Lift darker tracks and deepen the low channels of already-bright colours.
  const gain = 1 + (255 - peak) / 510
  const channel = (value: number) => Math.max(0, Math.round((value - (peak - value) * 0.07) * gain))
  return (channel(r) << 16) | (channel(g) << 8) | channel(b)
}

// Draw outside-in with very low opacity at the boundary. The same padding
// expands the corner radii so short bars get the same falloff at their ends.
export const barHalo = [
  { pad: 3, alpha: 0.008 },
  { pad: 2, alpha: 0.12 },
  { pad: 1, alpha: 0.44 },
] as const
export const heldHalo = [
  { pad: 21, alpha: 0.008 },
  { pad: 16.5, alpha: 0.015 },
  { pad: 12, alpha: 0.03 },
  { pad: 9, alpha: 0.055 },
  { pad: 6, alpha: 0.10 },
  { pad: 3.75, alpha: 0.18 },
  { pad: 1.5, alpha: 0.34 },
] as const


export const barWidth = (keyWidth: number) => Math.max(2, keyWidth * 0.87)
export const barRadius = (width: number, height: number) => Math.min(width * 0.24, height / 2, 5)

// Shared by Canvas Free Play trails and Pixi song bars. Keep the sides bright
// while the centre lifts on a played note. Neutral tracks stay neutral.
export function shadeWaterfallBar(
  gradient: { addColorStop(offset: number, color: string): unknown },
  hue: number, neon: boolean, sounding: boolean, saturation = 1,
) {
  const tint = (s: number, l: number) => `hsl(${hue} ${s * saturation}% ${l}%)`
  const edge = tint(72, 66)
  gradient.addColorStop(0, edge)
  gradient.addColorStop(0.14, tint(82, 60))
  if (neon) gradient.addColorStop(0.54, sounding ? tint(88, 47) : tint(82, 31))
  gradient.addColorStop(0.90, tint(78, 51))
  gradient.addColorStop(1, edge)
}
