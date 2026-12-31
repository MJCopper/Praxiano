import assert from 'node:assert/strict'
import { eventCursor } from './eventCursor'
import { programTimeline } from './programTimeline'
import { valueAt } from './songVolume'
import { studioScheduleChanged, studioLightsChanged } from './studioScheduleChanged'

export function runStudioScheduleTest(): number {
  const events = [{ time: 1, value: 0.3 }, { time: 2, value: 0.7 }, { time: 2, value: 0.5 }, { time: 3, value: 0.9 }]
  assert.equal(eventCursor([], 2), 0)
  assert.equal(eventCursor(events, 2), 1)
  assert.equal(eventCursor(events, 2, false), 3)
  assert.equal(eventCursor(events, 4), events.length)
  assert.equal(valueAt(events, 0), 0.3)
  assert.equal(valueAt(events, 2), 0.5)

  const midi = { tracks: [
    { index: 0, channel: 1, notes: [{ time: 0 }, { time: 4 }] },
    { index: 1, channel: 1, notes: [{ time: 1 }, { time: 3 }] },
  ] }
  assert.deepEqual(programTimeline(midi, [{ index: 0, program: 3 }, { index: 1, program: 9 }]).get(1), [
    { time: 0, track: 0, program: 3 },
    { time: 1, track: 1, program: 9 },
    { time: 4, track: 0, program: 3 },
  ])

  const track = { color: 'blue', index: 0, program: 3, muted: true, solo: false, visible: true, showOnKeyboard: true, volume: 1 }
  const previous = [track]
  assert.equal(studioScheduleChanged(previous, previous), false)
  const quieter = { ...track, volume: 0.5 }
  assert.equal(studioScheduleChanged(previous, [quieter]), false)
  assert.equal(studioScheduleChanged(previous, [{ ...track, solo: true }]), true)
  assert.equal(studioScheduleChanged(previous, [{ ...track, practicePart: true }]), true)
  for (const change of [{ visible: false }, { showOnKeyboard: false }, { color: 'orange' }]) {
    const edited = [{ ...track, ...change }]
    assert.equal(studioScheduleChanged(previous, edited), false)
    assert.equal(studioLightsChanged(previous, edited), true)
  }
  assert.equal(studioLightsChanged(previous, [quieter]), false)
  return 0
}
