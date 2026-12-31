import type { Mark } from './review'

// Misses can arrive after later key presses. Keep the original paint and
// playback order while pruning blocks outside the requested time range.
const BLOCK = 32

export class ReviewWindow {
  private readonly base: number
  private readonly start: Float64Array
  private readonly end: Float64Array

  constructor(readonly marks: readonly Mark[]) {
    let base = 1
    while (base * BLOCK < marks.length) base *= 2
    this.base = base
    this.start = new Float64Array(base * 2).fill(Infinity)
    this.end = new Float64Array(base * 2).fill(-Infinity)
    for (let i = 0; i < marks.length; i++) {
      const node = base + Math.floor(i / BLOCK)
      const m = marks[i]
      this.start[node] = Math.min(this.start[node], m.t, m.exp)
      this.end[node] = Math.max(this.end[node], m.t, m.exp + m.dur)
    }
    for (let i = base - 1; i > 0; i--) {
      this.start[i] = Math.min(this.start[i * 2], this.start[i * 2 + 1])
      this.end[i] = Math.max(this.end[i * 2], this.end[i * 2 + 1])
    }
  }

  visit(from: number, to: number, apply: (mark: Mark, index: number) => void, node = 1): void {
    if (this.end[node] < from || this.start[node] > to) return
    if (node < this.base) {
      this.visit(from, to, apply, node * 2)
      this.visit(from, to, apply, node * 2 + 1)
      return
    }
    const first = (node - this.base) * BLOCK
    const limit = Math.min(first + BLOCK, this.marks.length)
    for (let i = first; i < limit; i++) {
      const m = this.marks[i]
      if (Math.max(m.t, m.exp + m.dur) >= from && Math.min(m.t, m.exp) <= to) apply(m, i)
    }
  }
}
