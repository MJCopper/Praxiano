import type { TrackState } from '../types'

// Store notifications include playback ticks. Recompute only when the
// immutable tracks array changes, retaining fader-independent signatures.
export function selectTracks<T>(project: (tracks: TrackState[]) => T) {
  let previous: TrackState[] | undefined
  let value: T
  return (s: { tracks: TrackState[] }) => {
    if (previous !== s.tracks) {
      value = project(s.tracks)
      previous = s.tracks
    }
    return value
  }
}
