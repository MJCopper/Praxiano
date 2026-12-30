import type { TrackState } from '../types'

type ScheduledFields = Pick<TrackState, 'index' | 'muted' | 'solo' | 'visible' | 'showOnKeyboard' | 'program' | 'practicePart'>

/** Turning a mixer fader updates the synth in place. Only routing and
 *  instrument changes require the pending Studio events to be rebuilt. */
export function studioScheduleChanged(previous: readonly ScheduledFields[], next: readonly ScheduledFields[]): boolean {
  if (previous === next) return false
  if (previous.length !== next.length) return true
  return next.some((track, i) => {
    const old = previous[i]
    return old.index !== track.index || old.muted !== track.muted || old.solo !== track.solo
      || old.visible !== track.visible || old.showOnKeyboard !== track.showOnKeyboard
      || old.program !== track.program || old.practicePart !== track.practicePart
  })
}
