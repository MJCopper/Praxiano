import { whitesBelow, type KeyView } from './keyLayout'
import { isBlackKey } from './midiParser'

// Use the visible keyboard span, independent of canvas margins and pixel density.
export function freePlayHue(pitch: number, view: KeyView): number {
  return isBlackKey(pitch) ? 254 : 196 + 32 * (whitesBelow(pitch) + 0.5 - view.v0) / view.vw
}

export function freePlayColor(hue: number): string {
  return `hsl(${hue} 72% 66%)`
}
