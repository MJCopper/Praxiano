// Notes are sorted by onset. Only advance the start cursor and expire active
// entries at a boundary. Keep original order for repeated or folded pitches.
export class GuideWindow {
  readonly active = new Set<number>()
  private cursor = 0
  private release = Infinity
  private last = -Infinity
  private readonly latest: Float64Array

  constructor(private readonly length: number, private readonly start: (index: number) => number,
              private readonly end: (index: number) => number) {
    this.latest = new Float64Array(length)
    let latest = -Infinity
    for (let i = 0; i < length; i++) this.latest[i] = latest = Math.max(latest, end(i))
  }

  get next() {
    return this.cursor < this.length ? Math.min(this.release, this.start(this.cursor)) : this.release
  }

  at(time: number) {
    if (time < this.last || time - this.last > 1) {
      this.active.clear()
      this.release = Infinity
      let lo = 0, hi = this.length
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (this.latest[mid] <= time) lo = mid + 1
        else hi = mid
      }
      this.cursor = lo
    }
    this.last = time
    if (time >= this.release) {
      this.release = Infinity
      for (const i of this.active) {
        const end = this.end(i)
        if (end <= time) this.active.delete(i)
        else this.release = Math.min(this.release, end)
      }
    }
    while (this.cursor < this.length && this.start(this.cursor) <= time) {
      const i = this.cursor++
      const end = this.end(i)
      if (end <= time) continue
      this.active.add(i)
      this.release = Math.min(this.release, end)
    }
    return this.active
  }
}
