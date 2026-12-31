// ── Default LH/RH colors — orange for left hand, blue for right hand,
// independent of any per-track palette color. ONE rule, the piano roll's:
// a track that's a genuine split output (every note the same hand) always
// renders in these colors; a mixed-hand track does while hand colours are on
// (Settings, or the Note Editor's hand reassigning) — otherwise it keeps its
// track color. The keys light exactly as the roll draws (the user's rule:
// keyboard colours always follow the piano roll, every instrument). PianoRoll
// draws with the same test (numeric colours); everything else calls this. ──
import type { Hand, TrackState } from '../types'

export const HAND_LH_CSS = 'var(--hand-lh)'
export const HAND_RH_CSS = 'var(--hand-rh)'

export function practiceNoteColor(v: { hand: Hand; noteHand?: Hand }): string {
  return (v.noteHand ?? v.hand) === 'L' ? HAND_LH_CSS : HAND_RH_CSS
}

export function isHomogeneousHandTrack(notes: { hand?: Hand }[]): boolean {
  if (notes.length === 0) return false
  let seen: Hand | null = null
  for (const n of notes) {
    if (!n.hand) return false
    if (seen === null) seen = n.hand
    else if (seen !== n.hand) return false
  }
  return true
}

/** The colour that stands for a whole track (Tracks panel, Mixer): the one its
 *  notes have on the roll. A left- or right-hand track shows its hand's colour,
 *  any other its own */
export function trackColorAsDrawn(color: string, notes: { hand?: Hand }[] | undefined, hands = { lh: HAND_LH_CSS, rh: HAND_RH_CSS }): string {
  if (!notes?.length || !isHomogeneousHandTrack(notes)) return color
  return notes[0].hand === 'L' ? hands.lh : hands.rh
}

export function resolveHandAwareColor(
  note: { hand?: Hand },
  defaultColor: string,
  opts: { homogeneousTrack: boolean; handColoring: boolean },
): string {
  return handCss(displayHand(note, opts.homogeneousTrack, opts.handColoring), defaultColor)
}

// Practice mode: your part shows the hand it asks you to play (25. 11.). A
// part that holds both hands (a one-track piano tried as it is) shows each
// note's own hand, as the keys light it: the roll and the keyboard never
// disagree (3. 12., the user saw all blue falling notes over pink and blue keys).
export function practicePartHand(partHand: Hand | undefined, note: { hand?: Hand }, oneHandTrack: boolean): Hand | undefined {
  if (!partHand) return undefined
  return oneHandTrack || !note.hand ? partHand : note.hand
}

// Shared by the scheduled light, editor preview and both waterfall backends.
// Pass a practice track only while the practice mix is in effect.
export function displayHand(note: { hand?: Hand }, homogeneous: boolean, colored: boolean,
                            track?: Pick<TrackState, 'practicePart' | 'practiceOnRoll' | 'practiceHand'>) {
  if (track?.practiceOnRoll && !track.practicePart) return undefined
  return practicePartHand(track?.practicePart ? track.practiceHand : undefined, note, homogeneous)
    ?? (homogeneous || colored ? note.hand : undefined)
}

export function handCss(hand: Hand | undefined, fallback: string) {
  return hand === 'L' ? HAND_LH_CSS : hand === 'R' ? HAND_RH_CSS : fallback
}
