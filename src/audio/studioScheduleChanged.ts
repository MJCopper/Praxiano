import { keyDisplayChanged } from '../utils/trackShown'
import type { TrackState } from '../types'

type ScheduledFields = Pick<TrackState, 'index' | 'muted' | 'solo' | 'visible' | 'showOnKeyboard' | 'program' | 'practicePart' | 'practiceGuide'>

/** Turning a mixer fader updates the synth in place. Only routing and
 *  instrument changes require the pending Studio events to be rebuilt. */
export function studioScheduleChanged(previous: readonly ScheduledFields[], next: readonly ScheduledFields[]): boolean {
  if (previous === next) return false
  if (previous.length !== next.length) return true
  return next.some((track, i) => {
    const old = previous[i]
    return old.index !== track.index || old.muted !== track.muted || old.solo !== track.solo
      || old.practiceGuide !== track.practiceGuide || old.program !== track.program || old.practicePart !== track.practicePart
  })
}

type Display = Pick<TrackState, 'color' | 'visible' | 'showOnKeyboard' | 'practicePart'>

export function studioLightsChanged(previous: readonly Display[], next: readonly Display[]): boolean {
  return previous !== next && (previous.length !== next.length || next.some((track, i) => {
    const old = previous[i]
    return keyDisplayChanged(old, track)
  }))
}
