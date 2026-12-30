// SPDX-License-Identifier: GPL-3.0-or-later
// The roll owns the frame loop. Time is in milliseconds, independent of song speed.
export const curves = {
  linear: (t: number) => t,
  quadraticIn: (t: number) => t * t,
  quadraticOut: (t: number) => 1 - (1 - t) ** 2,
  cubicOut: (t: number) => 1 - (1 - t) ** 3,
  quarticOut: (t: number) => 1 - (1 - t) ** 4,
  sineOut: (t: number) => Math.sin(t * Math.PI / 2),
  sineInOut: (t: number) => (1 - Math.cos(t * Math.PI)) / 2,
}

interface Effect {
  start: number
  duration: number
  ease: (t: number) => number
  draw: (progress: number, elapsedMs: number) => void
  dispose: () => void
}

export class EffectClock {
  private readonly active: Effect[] = []
  get count() { return this.active.length }

  add(effect: Effect) {
    this.active.push(effect)
  }

  update(now: number) {
    let write = 0
    for (const effect of this.active) {
      const elapsed = now - effect.start
      if (elapsed >= effect.duration) {
        effect.dispose()
        continue
      }
      if (elapsed >= 0) effect.draw(effect.ease(elapsed / effect.duration), elapsed)
      this.active[write++] = effect
    }
    this.active.length = write
  }

  clear() {
    for (const effect of this.active) effect.dispose()
    this.active.length = 0
  }
}
