import { whitesBelow, type KeyView } from './keyLayout'
import { isBlackKey } from './midiParser'

export const BLACK_KEY_HUE = 254
export const ORANGE_BLACK_KEY_HUE = 10

// Use the visible keyboard span, independent of canvas margins and pixel density.
export function freePlayHue(pitch: number, view: KeyView): number {
  return isBlackKey(pitch) ? BLACK_KEY_HUE : 210 + 18 * (whitesBelow(pitch) + 0.5 - view.v0) / view.vw
}

export function freePlayColor(hue: number): string {
  return `hsl(${hue} 72% 66%)`
}
