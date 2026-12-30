import { createStore } from 'zustand/vanilla'

// Wait arms the next chord immediately. Only the roll travels between attacks.
// The Pixi frame loop owns this clock, including the last frame at the cue.
export class WaitScroll {
  readonly position = createStore<number | null>(() => null)
  private tick = 0
  private target = 0
  private rate = 1

  get moving() { return this.position.getState() !== null }

  advance(from: number, to: number, now: number, rate: number) {
    if (to <= from) return this.reset()
    // A player may finish another chord before this one reaches the line.
    // Extend the target without snapping to the previous logical cue.
    this.update(now)
    if (!this.moving) this.position.setState(from)
    this.target = to
    this.tick = now
    this.rate = rate
  }

  setRate(now: number, rate: number) {
    this.update(now)
    this.rate = rate
  }

  update(now: number, waking = false) {
    const current = this.position.getState()
    if (current === null || now <= this.tick) return
    // A delayed first draw after resting can swallow a whole short cue.
    // Discard wake latency only on that draw. The matcher already advanced.
    const elapsed = now - this.tick
    const step = waking && elapsed > 40 && elapsed < 1000 ? 16 : elapsed
    const next = current + step * this.rate / 1000
    this.tick = now
    this.position.setState(next >= this.target - 1e-9 ? null : next)
  }

  reset() { this.position.setState(null) }
}
