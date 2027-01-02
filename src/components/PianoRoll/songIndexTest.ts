import assert from 'node:assert/strict'
import type { ParsedMidi, ParsedNote } from '../../types'
import { indexSong } from './songIndex'

export function runSongIndexTest() {
  const note = (time: number, hand: 'L' | 'R'): ParsedNote =>
    ({ midi: 60, velocity: 1, trackIndex: 2, duration: 1, time, hand })
  const first = note(1, 'L'), next = note(2, 'L'), moved = note(1, 'R')
  const sustained = { ...note(0, 'R'), trackIndex: 5, duration: 5 }
  const tracks = [{ index: 2, notes: [first, next] }, { index: 5, notes: [sustained, moved] }] as ParsedMidi['tracks']
  const { flat, homogeneous, until } = indexSong(tracks)
  assert.equal(flat[0], sustained)
  assert.equal(flat[1], first, 'tied starts retain track order')
  assert.equal(flat[2].src, moved)
  assert.equal(flat[2].trackIndex, 5)
  assert.equal(moved.trackIndex, 2)
  assert.equal(flat[3], next)
  assert.deepEqual(until, [5, 5, 5, 5])
  assert.deepEqual([...homogeneous], [2, 5])
  next.hand = 'R'
  assert.equal(indexSong(tracks).homogeneous.has(2), false)
  const ordered = indexSong(tracks.slice(0, 1))
  assert.equal(ordered.flat[1], next)
  assert.deepEqual(ordered.until, [2, 3])
  assert.equal(indexSong([]).flat.length, 0)
  return 0
}
