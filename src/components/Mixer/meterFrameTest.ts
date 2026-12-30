import assert from 'node:assert/strict'
import { createMeterReader } from './meterFrame'

export function runMeterFrameTest() {
  const read = createMeterReader()
  const tracks = [7, 2, 9].map(index => ({
    index,
    notes: Array.from({ length: 500 }, (_, i) => ({
      trackIndex: index, midi: (i * index) % 128, velocity: (i % 10 + 1) / 10,
      time: Math.floor(i / 3) / 10, duration: i % 33 === 0 ? 5 : 0.15,
    })),
  }))
  const channels = tracks.map(({ index }) => ({ index, muted: false, volume: 0.7 }))
  for (const time of [0, 0.081, 0.1, 0.15, 2, 9, 9.9, 15, 30, 3, 0, 14, 3.99]) {
    for (const muted of [true, false]) {
      const settings = channels.map(c => c.index === 2 ? { ...c, muted, volume: 0.3 } : c)
      const frame = read(tracks, settings, time)
      const bands = new Float64Array(8)
      for (const channel of settings) {
        let peak = 0
        if (!channel.muted) {
          for (const note of tracks.find(t => t.index === channel.index)!.notes) {
            if (note.time > time + 0.02 || note.time + note.duration <= time) continue
            peak = Math.max(peak, note.velocity)
            if (note.time > time) continue
            const band = Math.min(7, Math.max(0, Math.floor((note.midi - 21) / 11)))
            bands[band] = Math.max(bands[band], note.velocity)
          }
        }
        assert.equal(frame.levels.get(channel.index) ?? 0, peak * channel.volume)
      }
      assert.deepEqual(frame.bands, bands)
      assert.equal(read(tracks, settings, time), frame)
    }
  }
  assert.equal(read([], channels, 3.99).levels.size, 0)

  // Advancing late in a song must never revisit expired notes.
  const notes = tracks[0].notes
  read(tracks, channels, 15)
  Object.defineProperty(notes[0], 'time', { get() { throw Error('rescanned expired note') } })
  read(tracks, channels, 15.1)
  return 0
}
