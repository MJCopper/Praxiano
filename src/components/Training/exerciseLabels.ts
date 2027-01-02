import { t } from '../../utils/i18n'
import type { Exercise } from '../../practice/training'

export function exerciseLabels(): Record<Exercise, string> {
  return {
    lanes: t`Falling lanes`,
    rhythm: t`Echo a rhythm`,
    treble: t`Read treble clef`,
    bass: t`Read bass clef`,
    grand: t`Read both staves`,
    progression: t`Chord changes`,
    playTriad: t`Play a triad`,
    nameInterval: t`Name the interval`,
    quality: t`Name the chord`,
    inversion: t`Chord inversions`,
    pitch: t`Match a note`,
    interval: t`Echo an interval`,
    memory: t`Musical memory`,
    independence: t`Finger independence`,
    harmonicMinor: t`Harmonic minor`,
    melodicMinor: t`Melodic minor`,
    dominantSeventh: t`Dominant seventh arpeggio`,
    diminishedSeventh: t`Diminished seventh arpeggio`,
    majorSeventh: t`Major seventh arpeggio`,
    major: t`Major scale`,
    minor: t`Natural minor scale`,
    chromatic: t`Chromatic scale`,
    pentatonic: t`Major pentatonic scale`,
    blues: t`Blues scale`,
    majorArpeggio: t`Major arpeggio`,
    minorArpeggio: t`Minor arpeggio`,
  }
}
