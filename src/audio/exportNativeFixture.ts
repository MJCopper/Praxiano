import { readFileSync } from 'node:fs'
import { parseMidiBuffer } from '../utils/midiParser'
import { buildExportSong } from './exportSong'

export function nativeTestSong() {
  const bytes = readFileSync('src/testFixtures/Demo/Scott Joplin - The Entertainer.mid')
  const midi = parseMidiBuffer(Uint8Array.from(bytes).buffer, 'Entertainer.mid')
  const tracks = midi.tracks.map(track => ({
    ...track, trackName: track.gmName, colorSource: 'default' as const,
    muted: false, solo: false, visible: true, showOnKeyboard: true,
    volume: 1, pan: 0, reverb: 0, chorus: 0,
  }))
  const full = buildExportSong(midi, tracks, 'original')
  return { ...full, events: full.events.filter(e => e.time < 20), duration: 20 }
}
