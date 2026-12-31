import { keyDisplayChanged } from '../utils/trackShown'
import type { TrackState } from '../types'

// Mixer edits can update the Native channels without re-seeking playback.
export function nativeTrackChanges(previous: readonly TrackState[], next: readonly TrackState[]) {
  let mix = previous.length !== next.length
  let routing = mix
  let lights = false
  let programs = false
  for (let i = 0; i < next.length; i++) {
    const a = previous[i], b = next[i]
    if (a === b) continue
    if (!a || a.index !== b.index) {
      mix = true
      routing = true
      programs = true
      continue
    }
    const audibleChanged = a.muted !== b.muted || a.solo !== b.solo
    if (audibleChanged || a.volume !== b.volume || a.pan !== b.pan || a.reverb !== b.reverb || a.chorus !== b.chorus) mix = true
    if (audibleChanged) routing = true
    if (keyDisplayChanged(a, b)) lights = true
    if (a.program !== b.program) programs = true
  }
  return { mix, routing, lights, programs }
}
