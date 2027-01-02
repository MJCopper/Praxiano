import assert from 'node:assert/strict'
import { useStore } from '../store'
import type { ParsedMidi, TrackState } from '../types'
import { clearAllKeys, playbackKeys } from '../store/playbackKeys'
import { scheduleSong } from './songSchedule'

export async function runSongLightsTest() {
  const before = useStore.getState()
  const midi = { tracks: [60, 61, 62, 63].map((pitch, index) => ({
    index, program: 0, group: 'piano', isDrum: false,
    notes: [{ midi: pitch, time: 1, duration: 1, velocity: 1, trackIndex: index }],
  })) } as ParsedMidi
  const tracks = midi.tracks.map(({ index }) => ({
    index, color: '#318aff', visible: index !== 1, muted: index >= 2, practicePart: index === 3,
    solo: false, showOnKeyboard: true, group: 'piano', program: 0,
  })) as TrackState[]
  let snapshots = 0
  const off = playbackKeys.subscribe(() => snapshots++)
  let stop: (() => void) | undefined
  try {
    useStore.setState({ midi, tracks, bpm: 120, originalBpm: 120,
      detectedKey: { transpose: 2 } as NonNullable<typeof before.detectedKey> })
    const attacks: number[] = []
    const song = scheduleSong(midi.tracks, 1, performance.now(), () => 0, (_, pitch) => attacks.push(pitch))
    stop = song.stop
    await new Promise(resolve => setTimeout(resolve, 15))
    assert.equal(snapshots, 1, 'simultaneous notes across tracks publish one keyboard snapshot')
    assert.deepEqual([...playbackKeys.getState().activeKeys], [62, 65], 'only visible audible and practice notes light')
    assert.deepEqual(attacks, [62, 63], 'hidden audio plays and silent practice cues stay silent')
    song.refreshLights()
    await new Promise(resolve => setTimeout(resolve, 5))
    assert.deepEqual(attacks, [62, 63], 'refreshing lights never repeats audio')
    stop()
    song.refreshLights()
    const cancelled = scheduleSong(midi.tracks, 1, performance.now(), () => 0, (_, pitch) => attacks.push(pitch))
    cancelled.stop()
    await new Promise(resolve => setTimeout(resolve, 5))
    assert.deepEqual(attacks, [62, 63])
    assert.equal(playbackKeys.getState().activeKeys.size, 0)
    clearAllKeys()
    // A loop can reuse parsed data while routing and colours change.
    useStore.setState({ tracks: tracks.map(t => ({ ...t, solo: t.index === 0, color: '#ff7000' })) })
    stop = scheduleSong(midi.tracks, 1, performance.now(), () => 0).stop
    await new Promise(resolve => setTimeout(resolve, 15))
    assert.deepEqual([...playbackKeys.getState().activeKeyColors], [[62, '#ff7000']])
    stop()
    clearAllKeys()
    const edited = structuredClone(midi.tracks)
    stop = scheduleSong(edited, 1, performance.now(), () => 0).stop
    edited[0].notes[0].time = 100
    edited[0].notes.pop()
    await new Promise(resolve => setTimeout(resolve, 15))
    assert.deepEqual([...playbackKeys.getState().activeKeys], [62], 'editor mutations leave scheduled playback intact')
  } finally {
    off()
    stop?.()
    clearAllKeys()
    useStore.setState(before)
  }
  return 0
}
