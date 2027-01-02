import { DEFAULT_HAND_LH, DEFAULT_HAND_RH } from '../utils/handPalette'
import { HAND_LH_CSS, HAND_RH_CSS } from '../utils/handColors'
import { isBlackKey, whitesBelow, type KeyView } from '../utils/keyLayout'

const BLACK_KEY_HUE = 254
const ORANGE_BLACK_KEY_HUE = 10

// Use the visible keyboard span, independent of canvas margins and pixel density.
function freePlayHue(pitch: number, view: KeyView): number {
  return isBlackKey(pitch) ? BLACK_KEY_HUE : 210 + 18 * (whitesBelow(pitch) + 0.5 - view.v0) / view.vw
}

export function hslToHex(h: number, s: number, l: number): number {
  h = ((h % 360) + 360) % 360
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  let r = 0, g = 0, b = 0
  if (h < 60) { r = c; g = x } else if (h < 120) { r = x; g = c }
  else if (h < 180) { g = c; b = x } else if (h < 240) { g = x; b = c }
  else if (h < 300) { r = x; b = c } else { r = c; b = x }
  const R = Math.round((r + m) * 255), G = Math.round((g + m) * 255), B = Math.round((b + m) * 255)
  return (R << 16) | (G << 8) | B
}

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


function palette(hue: number) {
  const body = hslToHex(hue, .72, .66)
  const halo = hslToHex(hue, .95, .62)
  return { body, halo, css: '#' + body.toString(16).padStart(6, '0'), light: '#' + halo.toString(16).padStart(6, '0') }
}
const violet = palette(BLACK_KEY_HUE)
const redOrange = palette(ORANGE_BLACK_KEY_HUE)
// Cache by displayed pitch. Zoom or rotation replaces only the affected entries.
const live: { hue: number; value: ReturnType<typeof palette> }[] = []
export function livePalette(pitch: number, view: KeyView) {
  const hue = freePlayHue(pitch, view)
  if (hue === BLACK_KEY_HUE) return violet
  const cached = live[pitch]
  if (cached?.hue === hue) return cached.value
  const value = palette(hue)
  live[pitch] = { hue, value }
  return value
}

export function notePalette(source: number, black: boolean) {
  if (black) return source === ORANGE_SOURCE ? redOrange : violet
  return source === ORANGE_SOURCE ? ORANGE_NOTE : undefined
}

export function noteHalo(source: number, black: boolean) {
  return notePalette(source, black)?.halo ?? waterfallColor(source)
}

const blue = '#' + WHITE_KEY_BLUE.toString(16)
const orange = '#' + ORANGE_NOTE.body.toString(16)

export function keyLight(source: string, black: boolean) {
  if (source === HAND_LH_CSS || source === DEFAULT_HAND_LH) return black ? redOrange.light : orange
  if (source === HAND_RH_CSS || source === DEFAULT_HAND_RH) return black ? violet.light : blue
  return source
}
