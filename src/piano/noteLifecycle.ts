import { useLiveKeys } from '../store/liveKeys'
import { playbackLights } from '../store/playbackKeys'
import { amberHex, pushHitEffect, drainHitEffects } from '../utils/hitEffectQueue'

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

export function playSongKey(key: number, color: string, durationMs: number, velocity: number) {
  playbackLights.stage(key, color, Math.min(durationMs + 30, 2500))
  pushHitEffect(key, color, false, undefined, velocity)
}

export function previewKey(key: number, color: string | undefined, durationMs: number, velocity: number, effect: boolean) {
  const tint = color ?? amberHex()
  playbackLights.stage(key, tint, durationMs + 100)
  playbackLights.publish()
  if (effect) pushHitEffect(key, tint, false, undefined, velocity)
}
