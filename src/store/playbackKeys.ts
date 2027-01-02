import { createStore } from 'zustand/vanilla'

type Clock = {
  now(): number
  schedule(callback: () => void, ms: number): () => void
}
type Lights = { activeKeys: Set<number>; activeKeyColors: Map<number, string> }
const empty = (): Lights => ({ activeKeys: new Set(), activeKeyColors: new Map() })

// Playback and preview lights share a deadline timer. Keep them independent
// of live MIDI ownership and of subscribers to the application store.
export function createPlaybackLights(clock: Clock) {
  const keys = createStore<Lights>(empty)
  const deadlines = new Map<number, number>()
  let wakeAt = Infinity
  let cancel: (() => void) | undefined
  let pending: Lights | undefined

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
    const state = keys.getState()
    let remaining: Lights | undefined
    let next = Infinity
    for (const [pitch, end] of deadlines) {
      if (end > now) {
        next = Math.min(next, end)
        continue
      }
      deadlines.delete(pitch)
      remaining ??= { activeKeys: new Set(state.activeKeys), activeKeyColors: new Map(state.activeKeyColors) }
      remaining.activeKeys.delete(pitch)
      remaining.activeKeyColors.delete(pitch)
    }
    arm(next)
    if (remaining) keys.setState(remaining)
  }

  // One copy per timer tick, even when the chord spans multiple tracks.
  function stage(pitch: number, color: string, duration: number) {
    const deadline = clock.now() + (Number.isFinite(duration) ? Math.max(50, duration) : 50)
    deadlines.set(pitch, deadline)
    arm(deadline)
    const state = keys.getState()
    if ((pending ?? state).activeKeyColors.get(pitch) === color) return
    pending ??= { activeKeys: state.activeKeys, activeKeyColors: new Map(state.activeKeyColors) }
    if (!pending.activeKeys.has(pitch)) {
      if (pending.activeKeys === state.activeKeys) pending.activeKeys = new Set(state.activeKeys)
      pending.activeKeys.add(pitch)
    }
    pending.activeKeyColors.set(pitch, color)
  }

  function publish() {
    if (!pending) return
    const next = pending
    pending = undefined
    keys.setState(next)
  }

  function clearAllKeys() {
    cancel?.()
    cancel = undefined
    pending = undefined
    wakeAt = Infinity
    deadlines.clear()
    if (keys.getState().activeKeys.size) keys.setState(empty())
  }

  return { keys, stage, publish, clearAllKeys }
}

export const playbackLights = createPlaybackLights({
  now: () => performance.now(),
  schedule(callback, ms) {
    const timer = setTimeout(callback, ms)
    return () => clearTimeout(timer)
  },
})
export const { keys: playbackKeys, clearAllKeys } = playbackLights
if (import.meta.hot) import.meta.hot.dispose(clearAllKeys)
