import assert from 'node:assert/strict'
import type { ParsedTrack } from '../types'
import { LeftAccompaniment, leftAccompanimentEvents } from './leftAccompaniment'

export async function runLeftAccompanimentTest(): Promise<number> {
  const track = {
    notes: [
      { midi: 48, time: 0, duration: 0.05, velocity: 0.5 },
      { midi: 48, time: 0.25, duration: 0.2, velocity: 0.6 },
      { midi: 53, time: 0.5, duration: 0.2, velocity: 0.7 },
    ],
    sustainEvents: [{ time: 0, down: true }, { time: 0.4, down: false }],
  } as ParsedTrack
  const events = leftAccompanimentEvents([track], 2, 1)
  assert.equal(events[2].time, 0.4, 'a written pedal holds the first note until pedal-up')

  const heard: string[] = []
  const player = new LeftAccompaniment(events, (pitch, velocity) => {
    heard.push(`on ${pitch} ${velocity}`)
    return () => { heard.push(`off ${pitch}`) }
  })
  try {
    player.holdAt(0, 1)
    assert.deepEqual(heard, [], 'the matching left-hand note stays silent until the right hand hits')
    player.strikeAt(0)
    assert.deepEqual(heard, ['on 50 64'], 'the matching left-hand note sounds on the right-hand hit')
    player.strikeAt(0)
    player.holdAt(0.1, 1)
    assert.deepEqual(heard, ['on 50 64'], 'the held bass stays on without a retrigger')
    player.holdAt(0.3, 100)
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.deepEqual(heard, ['on 50 64', 'off 50', 'on 50 76'], 'the same pitch attacks again between cues')

    player.holdAt(0.6, 100)
    player.stop()
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.deepEqual(heard, ['on 50 64', 'off 50', 'on 50 76', 'off 50'], 'stop releases voices and cancels pending attacks')

    player.holdAt(0.55, 1)
    assert.equal(heard.at(-1), 'on 55 89', 'starting after a seek restores the left hand sounding there')
    player.holdAt(0, 1)
    player.strikeAt(0)
    assert.deepEqual(heard.slice(-2), ['off 55', 'on 50 64'], 'moving backwards releases the later note and restores the earlier one')
    player.stop()
    player.holdAt(0.55, 1)
    assert.ok(events.some(event => event.release && event.note.pitch === 55 && event.time === 1),
      'a short note without pedal data gets a sustained release')
    let finished = false
    player.holdAt(1, 100, () => { finished = true; player.stop() })
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.equal(heard.at(-1), 'off 55', 'the final passage releases its last note')
    assert.ok(finished, 'the accompaniment completes after the final right-hand cue')
  } finally {
    player.stop()
  }
  const simultaneous: number[] = []
  const gated = new LeftAccompaniment(events, pitch => {
    simultaneous.push(pitch)
    return () => {}
  })
  try {
    gated.holdAt(0, 1)
    gated.strikeAt(0)
    gated.holdAt(0.25, 100)
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.deepEqual(simultaneous, [50], 'a later simultaneous attack waits even after the phrase timer reaches its cue')
    gated.strikeAt(0.25)
    assert.deepEqual(simultaneous, [50, 50], 'the next right-hand hit triggers the repeated left-hand note')
  } finally {
    gated.stop()
  }
  return 0
}
