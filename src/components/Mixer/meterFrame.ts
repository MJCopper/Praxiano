import type { ParsedNote, ParsedTrack, TrackState } from '../../types'

export const BAND_COUNT = 8
type Source = Pick<ParsedTrack, 'index' | 'notes'>
type Channel = Pick<TrackState, 'index' | 'muted' | 'volume'>
interface Cursor {
  notes: ParsedNote[]
  active: ParsedNote[]
  next: number
}

// All strips sample the same playback clock. Keep only sounding notes and
// the next onset per track, resetting on backward seeks and loop restarts.
export function createMeterReader() {
  const cursors = new Map<number, Cursor>()
  const bands = new Float64Array(BAND_COUNT)
  const levels = new Map<number, number>()
  const frame = { bands, levels }
  let sources: readonly Source[] | undefined
  let channels: readonly Channel[] | undefined
  let lastTime = -Infinity

  return (tracks: readonly Source[], settings: readonly Channel[], time: number) => {
    if (sources !== tracks) {
      cursors.clear()
      for (const track of tracks)
        cursors.set(track.index, { notes: track.notes, active: [], next: 0 })
      sources = tracks
    } else if (time === lastTime && settings === channels) return frame
    else if (time < lastTime) {
      for (const cursor of cursors.values()) {
        cursor.active.length = cursor.next = 0
      }
    }
    lastTime = time
    channels = settings
    levels.clear()
    bands.fill(0)
    for (const channel of settings) {
      if (channel.muted) continue
      const cursor = cursors.get(channel.index)
      if (!cursor) continue
      const { notes, active } = cursor
      // Channel meters anticipate by 20 ms. Master bands wait for onset.
      while (cursor.next < notes.length && notes[cursor.next].time <= time + 0.02) {
        const note = notes[cursor.next++]
        if (note.time + note.duration > time) active.push(note)
      }
      let count = 0, peak = 0
      for (const note of active) {
        if (note.time + note.duration <= time) continue
        active[count++] = note
        peak = Math.max(peak, note.velocity)
        if (note.time > time) continue
        const band = Math.min(BAND_COUNT - 1, Math.max(0, Math.floor((note.midi - 21) / 11)))
        bands[band] = Math.max(bands[band], note.velocity)
      }
      active.length = count
      if (peak > 0) levels.set(channel.index, peak * channel.volume)
    }
    return frame
  }
}
