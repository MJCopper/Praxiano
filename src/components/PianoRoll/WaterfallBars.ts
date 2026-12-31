import type { BarSprites } from './BarSprites'
import type { GpuWaterfall } from './GpuWaterfall'
import { barWidth } from './waterfallColor'
import type { KeyLayout } from '../../utils/keyLayout'

// One batch per roll. Times are seconds, positions are CSS pixels. A live
// note's second timestamp is its release, a song note supplies its duration.
export class WaterfallBars {
  private width = 0
  private height = 0
  private scale = 1
  private clock = 0
  private speed = 0
  private line = 0
  private reverse = false
  private neon = false
  private glow = 0
  private readonly gpu: GpuWaterfall | null

  constructor(private readonly target: GpuWaterfall | BarSprites) {
    this.gpu = 'advanceTime' in target ? target : null
  }

  begin(width: number, height: number, scale: number, clock: number, speed: number,
        line: number, neon: boolean, glow: number, reverse = false) {
    this.width = width
    this.height = height
    this.scale = scale
    this.clock = clock
    this.speed = speed
    this.line = line
    this.reverse = reverse
    this.neon = neon
    this.glow = glow
    if ('advanceTime' in this.target) this.target.begin(width, height, clock, speed, line, neon, reverse)
    else this.target.begin(scale)
  }

  draw(key: KeyLayout, black: boolean, start: number, durationOrRelease: number,
       color: number, halo: number, sounding: boolean, lit: boolean, alpha = 1, hand?: string) {
    const width = barWidth(key.width)
    const x = key.x + (key.width - width) / 2
    const glow = sounding || (this.neon && lit) ? this.glow : 0
    if ('advanceTime' in this.target) {
      return this.target.draw(black, x, start, width, durationOrRelease, color, halo, sounding, glow, alpha, hand)
    }
    // Mirror the shader's projection, including the minimum attack height.
    const travel = (this.clock - start) * this.speed
    const bottom = this.reverse
      ? this.line - Math.max(0, this.clock - durationOrRelease) * this.speed
      : this.line + travel
    const height = this.reverse
      ? Math.max(8, bottom - this.line + travel)
      : durationOrRelease * this.speed
    const top = this.reverse ? Math.max(-24, bottom - height) : bottom - height
    const approach = !this.reverse && this.neon && lit && width >= 7 && height >= 9 && bottom < this.line
      ? Math.max(0, 1 - (this.line - bottom) / 96) : 0
    this.target.draw(black, x, top, width, Math.max(4, bottom - top), color, halo, this.neon, sounding, glow,
      glow ? .55 + approach * .45 : 0, alpha)
    return -1
  }

  get incremental() { return !!this.gpu }

  advance(clock: number) {
    this.clock = clock
    if (this.incremental) this.gpu?.advanceTime(clock)
    else this.begin(this.width, this.height, this.scale, clock, this.speed, this.line, this.neon, this.glow, this.reverse)
  }

  setSounding(black: boolean, slot: number, sounding: boolean) {
    this.gpu?.updateNote(black, slot, sounding, sounding || this.neon ? this.glow : 0)
  }

  setAccompaniment(black: boolean, slot: number, sounding: boolean, dimAlpha: number, playAlpha = .72) {
    this.gpu?.updateNote(black, slot, sounding, sounding ? this.glow : 0, sounding ? playAlpha : dimAlpha)
  }

  release(black: boolean, slot: number, end: number) {
    this.gpu?.releaseTrail(black, slot, end, this.neon && !!this.glow)
  }

  // Removing a bar moves the final instance into its slot.
  remove(black: boolean, slot: number) {
    this.gpu?.removeTrail(black, slot)
    return slot / 8
  }

  end() { this.target.end() }
}
