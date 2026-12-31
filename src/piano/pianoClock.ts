import { tempoRatio } from './mode'

type TimeState = { currentTime: number; bpm: number; originalBpm: number }

// One monotonic time source. The song position follows the audio player when
// available. Input timestamps use the same anchor between display frames.
export class PianoClock {
  private at = 0
  private seconds = 0
  private rate = 1
  private liveOrigin = 0
  readonly cue = new CueMotion()

  sync(state: TimeState, now = performance.now()) {
    this.at = now
    this.seconds = state.currentTime
    this.rate = tempoRatio(state.bpm, state.originalBpm)
  }

  // A device timestamp is authoritative. If the device cannot report its
  // position, continue from the last sample without accumulating frame drift.
  sample(position: number | undefined, now: number) {
    if (position === undefined) return this.song(now)
    this.at = now
    this.seconds = position
    return position
  }

  song(now: number) {
    return this.seconds + Math.max(0, now - this.at) * this.rate / 1000
  }

  heard(state: TimeState & { playbackState: string }, now: number, latency: number) {
    const position = state.playbackState === 'playing' ? this.song(now) : state.currentTime
    return position - latency * tempoRatio(state.bpm, state.originalBpm)
  }

  // Keep GPU timestamps close to zero even after long sessions.
  startLive(now = performance.now()) { this.liveOrigin = now }
  live(now: number) { return (now - this.liveOrigin) / 1000 }

  display(logicalTime: number) { return this.cue.position ?? logicalTime }
}

// Wait arms the next chord immediately. Only the roll travels between attacks.
// The Pixi frame loop owns this clock, including the last frame at the cue.
class CueMotion {
  position: number | null = null
  private tick = 0
  private target = 0
  private rate = 1

  get moving() { return this.position !== null }

  advance(from: number, to: number, now: number, rate: number) {
    if (to <= from) return this.reset()
    // A player may finish another chord before this one reaches the line.
    // Extend the target without snapping to the previous logical cue.
    this.update(now)
    if (!this.moving) this.position = from
    this.target = to
    this.tick = now
    this.rate = rate
  }

  setRate(now: number, rate: number) {
    this.update(now)
    this.rate = rate
  }

  update(now: number, waking = false) {
    const current = this.position
    if (current === null || now <= this.tick) return
    // A delayed first draw after resting can swallow a whole short cue.
    // Discard wake latency only on that draw. The matcher already advanced.
    const elapsed = now - this.tick
    const step = waking && elapsed > 40 && elapsed < 1000 ? 16 : elapsed
    const next = current + step * this.rate / 1000
    this.tick = now
    this.position = next >= this.target - 1e-9 ? null : next
  }

  reset() { this.position = null }
}

export const pianoClock = new PianoClock()
