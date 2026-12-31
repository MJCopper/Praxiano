import { useLiveKeys } from '../store/liveKeys'
import { useStore } from '../store'
import { amberHex, pushHitEffect, drainHitEffects } from '../utils/hitEffectQueue'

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

// Only player input feeds scoring, training and recording. Playback, previews
// and matched feedback share the lighting path without echoing into listeners.
export interface PlayedKey { note: number; vel: number; on: boolean; at: number; device: string }
const listeners = new Set<(event: PlayedKey) => void>()
export function onPlayedKey(listener: (event: PlayedKey) => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function playerKey(event: PlayedKey, lastOwner = true) {
  if (event.on) holdKey(event.note, event.vel)
  for (const listener of listeners) {
    try { listener(event) } catch (error) { console.error(error) }
  }
  if (!event.on && lastOwner) releaseKeys(event.note)
}

// Live key ownership is separate from the engine's timed playback lights.
export function holdKey(note: number, velocity?: number) {
  const { midiHeldKeys } = useLiveKeys.getState()
  if (!midiHeldKeys.has(note)) useLiveKeys.setState({ midiHeldKeys: new Set(midiHeldKeys).add(note) })
  if (velocity !== undefined) pushHitEffect(note, 'var(--text-amber)', false, undefined, velocity)
}

export function releaseKeys(notes: Iterable<number> | number) {
  const { midiHeldKeys, midiHeldColors } = useLiveKeys.getState()
  let held = midiHeldKeys, colors = midiHeldColors
  function remove(note: number) {
    if (!held.has(note)) return
    if (held === midiHeldKeys) held = new Set(midiHeldKeys)
    held.delete(note)
    if (colors.has(note)) {
      if (colors === midiHeldColors) colors = new Map(midiHeldColors)
      colors.delete(note)
    }
  }
  if (typeof notes === 'number') remove(notes)
  else for (const note of notes) remove(note)
  if (held !== midiHeldKeys) useLiveKeys.setState({ midiHeldKeys: held, midiHeldColors: colors })
}

export function matchKeyLight(note: number, color: string, time: number, velocity: number) {
  const { midiHeldKeys, midiHeldColors } = useLiveKeys.getState()
  if (midiHeldKeys.has(note) && midiHeldColors.get(note) !== color)
    useLiveKeys.setState({ midiHeldColors: new Map(midiHeldColors).set(note, color) })
  pushHitEffect(note, color, true, time, velocity)
}

export function resetNoteFeedback() {
  if (useLiveKeys.getState().midiHeldColors.size) useLiveKeys.setState({ midiHeldColors: new Map() })
  drainHitEffects()
}

export function playSongKey(key: number, color: string, durationMs: number, velocity: number, keyboard: boolean) {
  if (keyboard) lightKey(key, color, Math.min(durationMs + 30, 2500), true, velocity)
  else pushHitEffect(key, color, false, undefined, velocity)
}

export function previewKey(key: number, color: string | undefined, durationMs: number, velocity: number, effect: boolean) {
  lightKey(key, color ?? amberHex(), durationMs + 100, effect, velocity)
}
