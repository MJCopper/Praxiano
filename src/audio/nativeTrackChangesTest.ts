import assert from 'node:assert/strict'
import type { TrackState } from '../types'
import { nativeTrackChanges } from './nativeTrackChanges'

export function runNativeTrackChangesTest(): number {
  const track: TrackState = {
    index: 0, name: 'Piano', gmName: 'Piano', trackName: 'Piano', program: 0,
    group: 'Piano', isDrum: false, color: '#ff8800', colorSource: 'default',
    muted: true, solo: false, visible: true, showOnKeyboard: true,
    volume: 1, pan: 0, chorus: 0, reverb: 0,
  }
  const unchanged = { mix: false, routing: false, lights: false, programs: false }
  assert.deepEqual(nativeTrackChanges([track], [{ ...track, trackName: 'Lead' }]), unchanged)
  assert.deepEqual(nativeTrackChanges([track], [{ ...track, solo: true }]), { ...unchanged, mix: true, routing: true })
  for (const key of ['volume', 'pan', 'chorus', 'reverb'] as const) {
    assert.deepEqual(nativeTrackChanges([track], [{ ...track, [key]: 0.5 }]), { ...unchanged, mix: true })
  }
  assert.deepEqual(nativeTrackChanges([track], [{ ...track, showOnKeyboard: false }]), { ...unchanged, lights: true })
  assert.deepEqual(nativeTrackChanges([track], [{ ...track, color: '#ffffff' }]), { ...unchanged, lights: true })
  assert.deepEqual(nativeTrackChanges([track], [{ ...track, program: 3 }]), { ...unchanged, programs: true })
  return 0
}
