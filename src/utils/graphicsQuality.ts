export const graphicsModes = ['Automatic', 'Performance', 'Balanced', 'High', 'Ultra'] as const
export type GraphicsMode = typeof graphicsModes[number]

// Reduce decoration first. Keep the input, song and animation clocks untouched.
const levels = [
  { name: 'High', mistStep: 1, particles: 96, bloom: true, glow: 2, scale: 1 },
  { name: 'High', mistStep: 2, particles: 96, bloom: true, glow: 2, scale: 1 },
  { name: 'Balanced', mistStep: 2, particles: 48, bloom: true, glow: 2, scale: 1 },
  { name: 'Balanced', mistStep: 3, particles: 48, bloom: false, glow: 2, scale: 1 },
  { name: 'Balanced', mistStep: 3, particles: 32, bloom: false, glow: 1, scale: 1 },
  { name: 'Performance', mistStep: 5, particles: 24, bloom: false, glow: 1, scale: .75 },
  { name: 'Performance', mistStep: 0, particles: 12, bloom: false, glow: 0, scale: .55 },
] as const
const fixed = { Ultra: 0, High: 0, Balanced: 4, Performance: 5 }

export class GraphicsBudget {
  private slow = 0
  private fast = 0
  level = 0
  constructor(public mode: GraphicsMode) { this.select(mode) }
  select(mode: GraphicsMode) {
    this.mode = mode
    this.level = mode === 'Automatic' ? 0 : fixed[mode]
    this.slow = this.fast = 0
  }
  get profile() { return levels[this.level] }
  get label() { return this.mode === 'Automatic' ? 'Auto · ' + this.profile.name : this.mode }
  resolution(w: number, h: number, dpr: number, mobile = false) {
    if (this.mode === 'Ultra') return dpr
    // Bound fill cost before the first Wait cue, even on high-DPI tablets.
    // The native-resolution DOM keyboard and labels are independent.
    const cap = mobile && this.mode === 'Automatic' ? 1.25 :
      this.mode === 'Performance' ? 1 : this.mode === 'Balanced' ? 1.5 : 2
    const pixels = this.mode === 'High' ? 8300000 : 4000000
    const base = Math.min(dpr, cap, Math.sqrt(pixels / Math.max(1, w * h)))
    return Math.min(dpr, Math.max(.65, base * (this.mode === 'Automatic' ? this.profile.scale : 1)))
  }
  // Only feed consecutive animation frames. Idle mist timers and time spent
  // waiting for a key must never be classified as GPU stalls.
  sample(ms: number, effects: boolean) {
    if (this.mode !== 'Automatic' || ms <= 0 || ms >= 250) return
    this.slow = Math.max(0, this.slow + (ms > 22 ? 2 : -1))
    this.fast = ms < 19 ? this.fast + 1 : 0
    if (this.slow >= 18 && this.level < levels.length - 1) {
      this.level = Math.max(this.level + 1, effects ? 1 : 5)
    } else if (this.fast >= 240 && this.level > 0) {
      this.level = !effects && this.level <= 5 ? 0 : this.level - 1
    } else return
    this.fast = this.slow = 0
  }
}
