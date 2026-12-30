import { eventCursor } from '../../audio/eventCursor'
import { firstSounding } from '../../utils/rollGeometry'

// A forward-only window over the current GPU batch, ordered by note start.
// Keep early Wait matches active even before they cross the visible playhead.
export class CueWindow<T extends { time: number; end: number; pitch: number; sounding: boolean }> {
  private next = 0
  private readonly ends: number[] = []
  readonly active = new Set<T>()

  reset(notes: readonly T[], time: number) {
    this.active.clear()
    this.next = eventCursor(notes, time, false)
    this.ends.length = 0
    for (let i = 0; i < notes.length; i++) {
      const note = notes[i]
      if (note.sounding || (i < this.next && note.end > time)) this.active.add(note)
    }
  }

  visible(notes: readonly T[], from: number, to: number) {
    // Only the optional frame meter needs sorted end times. Build the
    // index once on demand, outside normal playback and Wait rebuilds.
    if (this.ends.length !== notes.length) {
      for (let i = 0; i < notes.length; i++) this.ends[i] = notes[i].end
      this.ends.sort((a, b) => a - b)
    }
    return eventCursor(notes, to, false) - firstSounding(this.ends, from)
  }

  advance(notes: readonly T[], time: number) {
    while (this.next < notes.length && notes[this.next].time <= time) {
      const note = notes[this.next++]
      if (note.end > time) this.active.add(note)
    }
    // Visit a released highlight one last time so the GPU can clear it.
    for (const note of this.active) {
      if (!note.sounding && (note.end <= time || note.time > time)) this.active.delete(note)
    }
  }

  match(notes: readonly T[], pitch: number, time: number) {
    for (let i = eventCursor(notes, time); i < notes.length && notes[i].time === time; i++) {
      if (notes[i].pitch === pitch) this.active.add(notes[i])
    }
  }
}
