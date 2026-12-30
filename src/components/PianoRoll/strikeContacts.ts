import type { HitEffectPattern } from '../../types'

type Strike = {
  source: number
  live: boolean
  matchedTime?: number
  color: number
  last: number
  touching: boolean
  x: number
  width: number
  y: number
}

// Only an accepted hit can start a sustained effect. Reuse contact geometry
// between roll redraws, especially when Wait is stationary on a partial chord.
export class StrikeContacts {
  private readonly strikes = new Map<number, Strike>()

  clear() { this.strikes.clear() }

  start(pitch: number, source: number, live: boolean, matchedTime: number | undefined, color: number, now: number) {
    this.strikes.set(pitch, { source, live, matchedTime, color, last: now, touching: false, x: 0, y: 0, width: 0 })
  }

  beginFrame() {
    for (const strike of this.strikes.values()) strike.touching = false
  }

  touch(pitch: number, time: number | undefined, x: number, y: number, width: number) {
    const strike = this.strikes.get(pitch)
    if (!strike || (strike.matchedTime !== undefined && strike.matchedTime !== time)) return
    strike.touching = true
    strike.x = x
    strike.y = y
    strike.width = width
  }

  update(now: number, held: ReadonlySet<number>, active: ReadonlySet<number>, pattern: HitEffectPattern,
         emit: (strike: Strike) => void) {
    let moving = false
    const interval = pattern === 'particleBurst' ? 90 : pattern === 'mist' || pattern === 'smokePlume' ? 240 : 150
    for (const [pitch, strike] of this.strikes) {
      if (!(strike.live ? held : active).has(strike.source)) {
        this.strikes.delete(pitch)
        continue
      }
      if (!strike.touching) continue
      moving = true
      if (now - strike.last < interval) continue
      strike.last = now
      emit(strike)
    }
    return moving
  }
}
