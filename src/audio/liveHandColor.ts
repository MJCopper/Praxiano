import { currentMode } from '../piano/configuration'
// Resolve the visible hand at the scheduled strike so changes to the practice mix take effect immediately.
import { useStore } from '../store'
import { NES } from '../utils/noteEditorState'
import { displayHand, handCss } from '../utils/handColors'
import { handColouredTracks } from '../utils/handColouredTracks'
import type { Hand } from '../types'

export function liveHandColor(note: { hand?: Hand; trackIndex?: number }, defaultColor: string, homogeneousTrack: boolean): string {
  const { midi, tracks, noteEditorActive } = useStore.getState()
  // practice mode: your part is always in the hand colours, as the roll draws it
  // (20. 12.: a song with four pianos lit some keys in its tracks' own colours)
  const ts = currentMode().handGuide && note.trackIndex !== undefined ? tracks.find(t => t.index === note.trackIndex) : undefined
  const colored = (note.trackIndex !== undefined && handColouredTracks(midi, tracks).has(note.trackIndex))
    || (noteEditorActive && NES.reassignHandsMode)
  return handCss(displayHand(note, homogeneousTrack, colored, ts), defaultColor)
}
