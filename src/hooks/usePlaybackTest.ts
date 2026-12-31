import { PianoEngine } from '../piano/PianoEngine'
import { activeExports } from '../audio/exportState'
import assert from 'node:assert/strict'
import { finishPlayback, usePlayback } from './usePlayback'
import { useStore } from '../store'
import type { ParsedMidi } from '../types'

export async function runPlaybackTest(): Promise<number> {
  const midi: ParsedMidi = {
    fileName: 'Playback exercise.mid', duration: 20, bpm: 120,
    timeSignatureNumerator: 4, timeSignatureDenominator: 4, tracks: [], noteCount: 0,
  }
  const controls = usePlayback()
  const state = useStore.getState
  const settle = () => new Promise<void>(resolve => setTimeout(resolve, 35))
  try {
    useStore.setState({ midi, currentTime: 5, playbackState: 'playing' })
    PianoEngine.startPlayback()
    assert.equal(state().playbackState, 'playing', 'repeated start does not toggle playback')
    controls.nudgePlayback(1)
    PianoEngine.pausePlayback()
    await settle()
    assert.equal(state().playbackState, 'paused', 'background pause cancels a queued restart')
    useStore.setState({ playbackState: 'playing' })
    controls.nudgePlayback(1)
    activeExports.setState(1)
    try {
      await settle()
      assert.equal(state().playbackState, 'paused', 'pending seek cannot play through an export')
    } finally { activeExports.setState(0) }
    useStore.setState({ currentTime: 5, playbackState: 'playing' })
    controls.toggleLoop()
    assert.equal(state().loopRegionActive, true)
    assert.equal(state().currentTime, 5, 'whole-song loop preserves the playhead')
    controls.toggleLoop()
    state().setLoopRegion(2, 7)
    controls.toggleLoop()
    assert.equal(state().currentTime, 2)
    controls.restart()
    await settle()
    assert.equal(state().playbackState, 'playing')
    state().clearLoopRegion()
    controls.pause()
    controls.restart()
    assert.equal(state().currentTime, 0)
    assert.equal(state().playbackState, 'paused')
    useStore.setState({ currentTime: 5, playbackState: 'playing' })
    controls.nudgePlayback(2)
    controls.nudgePlayback(2)
    controls.nudgePlayback(-0.03)
    assert.equal(state().currentTime, 8.97)
    await settle()
    assert.equal(state().playbackState, 'playing')
    controls.nudgePlayback(1)
    controls.pause()
    await settle()
    assert.equal(state().playbackState, 'paused', 'pause cancels a pending scrub resume')
    controls.nudgePlayback(1)
    await settle()
    assert.equal(state().playbackState, 'paused', 'paused scrub never starts playback')

    useStore.setState({ playbackState: 'playing', loopRegionActive: true, loopStart: 4, loopEnd: 20 })
    finishPlayback()
    assert.equal(state().currentTime, 4)
    await Promise.resolve()
    assert.equal(state().playbackState, 'playing')
    finishPlayback()
    controls.pause()
    await Promise.resolve()
    assert.equal(state().playbackState, 'paused', 'pause also cancels a queued loop restart')

    useStore.setState({ playbackState: 'playing', loopRegionActive: false, songEndedAt: 0 })
    finishPlayback()
    assert.equal(state().currentTime, midi.duration)
    assert.equal(state().playbackState, 'stopped')
    assert.ok(state().songEndedAt)
  } finally {
    controls.stop()
    state().setMidi(null)
  }
  return 0
}
