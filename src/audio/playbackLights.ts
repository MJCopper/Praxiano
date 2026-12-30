import { useStore } from '../store'
import { pushHitEffect } from '../utils/hitEffectQueue'

type Clock = {
  now(): number
  schedule(callback: () => void, ms: number): () => void
}

// Attacks are immediate. Share one expiry timer across the chord so simultaneous
// releases publish one immutable keyboard snapshot. Audio timing is independent.
export function createPlaybackLights(clock: Clock) {
  const deadlines = new Map<number, number>()
  let wakeAt = Infinity
  let cancel: (() => void) | undefined

  function arm(deadline: number) {
    if (deadline >= wakeAt) return
    cancel?.()
    wakeAt = deadline
    cancel = clock.schedule(expire, Math.max(0, Math.ceil(deadline - clock.now())))
  }

  function expire() {
    cancel = undefined
    wakeAt = Infinity
    const now = clock.now()
    const state = useStore.getState()
    let keys: Set<number> | undefined
    let colors: Map<number, string> | undefined
    let next = Infinity
    for (const [pitch, end] of deadlines) {
      if (end > now) {
        next = Math.min(next, end)
        continue
      }
      deadlines.delete(pitch)
      if (!state.activeKeys.has(pitch) && !state.activeKeyColors.has(pitch)) continue
      keys ??= new Set(state.activeKeys)
      colors ??= new Map(state.activeKeyColors)
      keys.delete(pitch)
      colors.delete(pitch)
    }
    arm(next)
    if (keys && colors) useStore.setState({ activeKeys: keys, activeKeyColors: colors })
  }

  function lightKey(pitch: number, color: string, duration: number, effect = true, velocity?: number) {
    const deadline = clock.now() + (Number.isFinite(duration) ? Math.max(50, duration) : 50)
    deadlines.set(pitch, deadline)
    arm(deadline)
    const { activeKeys, activeKeyColors } = useStore.getState()
    if (!activeKeys.has(pitch) || activeKeyColors.get(pitch) !== color) {
      useStore.setState({
        activeKeys: new Set(activeKeys).add(pitch),
        activeKeyColors: new Map(activeKeyColors).set(pitch, color),
      })
    }
    if (effect) pushHitEffect(pitch, color, false, undefined, velocity)
  }

  function clearAllKeys() {
    cancel?.()
    cancel = undefined
    wakeAt = Infinity
    deadlines.clear()
    const { activeKeys, activeKeyColors } = useStore.getState()
    if (activeKeys.size || activeKeyColors.size)
      useStore.setState({ activeKeys: new Set(), activeKeyColors: new Map() })
  }

  return { lightKey, clearAllKeys }
}

export const { lightKey, clearAllKeys } = createPlaybackLights({
  now: () => performance.now(),
  schedule(callback, ms) {
    const timer = setTimeout(callback, ms)
    return () => clearTimeout(timer)
  },
})
