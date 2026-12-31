import { currentMode } from '../piano/configuration'
// ── A key light's colour, decided the moment the key lights ──────────────────
// Every engine schedules its key lights ahead of time, but the hand colours can
// change while a song plays. Resolved at schedule time, the keyboard kept the
// colours from when Play was pressed until the next pause, while the piano roll
// (which asks on every frame) followed the toggle at once. So the engines call
// this from inside the light's own timer.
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
