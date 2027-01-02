import type { ParsedMidi, ParsedNote } from '../../types'
import { isHomogeneousHandTrack } from '../../utils/handColors'
import { soundsUntil } from '../../utils/rollGeometry'

export type SongNote = ParsedNote & { src?: ParsedNote }

// Sort references, never the underlying MIDI. Moved notes can still carry
// their original track index. Keep their identity for accompaniment and hints.
export function indexSong(tracks: ParsedMidi['tracks']) {
  const flat: SongNote[] = []
  const homogeneous = new Set<number>()
  let ordered = true
  let last = -Infinity
  for (const { index, notes } of tracks) {
    if (isHomogeneousHandTrack(notes)) homogeneous.add(index)
    for (const note of notes) {
      if (note.time < last) ordered = false
      last = note.time
      flat.push(note.trackIndex === index ? note : { ...note, trackIndex: index, src: note })
    }
  }
  if (!ordered) flat.sort((a, b) => a.time - b.time)
  return { flat, homogeneous, until: soundsUntil(flat) }
}
