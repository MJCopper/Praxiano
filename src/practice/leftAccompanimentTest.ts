import { effectiveRangeMode, planOctaves, rangeBacking } from './rangePlan'
import assert from 'node:assert/strict'
import type { ParsedTrack } from '../types'
import { soundingAccompaniment, LeftAccompaniment, leftAccompanimentEvents } from './leftAccompaniment'

export async function runLeftAccompanimentTest(): Promise<number> {
  const track = {
    notes: [
      { midi: 48, time: 0, duration: 0.05, velocity: 0.5 },
      { midi: 48, time: 0.25, duration: 0.2, velocity: 0.6 },
      { midi: 53, time: 0.5, duration: 0.2, velocity: 0.7 },
    ],
    sustainEvents: [{ time: 0, down: true }, { time: 0.4, down: false }],
  } as ParsedTrack
  const base = {low:48, high:72}
  const chord = [
    {midi:36, time:1, hand:'L' as const, track:0, bar:1},
    {midi:74, time:1, hand:'R' as const, track:0, bar:1},
  ]
  const lanes = planOctaves(chord,base,.03)
  const source = {...track,index:0,notes:chord.map(n => ({...track.notes[0],midi:n.midi,time:n.time}))}
  const backing = rangeBacking([source],chord,{mode:effectiveRangeMode('auto',false),base,lanes,octave:1,previous:0},0)
  const attacks: number[] = []
  const continuous = new LeftAccompaniment(leftAccompanimentEvents(backing,0,2),pitch => {
    attacks.push(pitch)
    return () => attacks.push(-pitch)
  })
  continuous.follow(.9)
  assert.deepEqual(attacks,[])
  continuous.follow(1)
  assert.ok(soundingAccompaniment.has(source.notes[0]),'the exact auto-played bass note glows')
  assert.ok(!soundingAccompaniment.has(source.notes[1]),'the melody stays under player control')
  continuous.follow(1.2)
  assert.deepEqual(attacks,[36],'only the unreachable bass plays at its written pitch without a key press')
  continuous.follow(2)
  assert.equal(soundingAccompaniment.size,0)
  assert.deepEqual(attacks,[36,-36])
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
    assert.equal(soundingAccompaniment.size,0,'no glow before the matching Wait hit')
    player.strikeAt(0)
    assert.ok(soundingAccompaniment.has(track.notes[0]))
    assert.ok(!soundingAccompaniment.has(track.notes[1]),'a repeated pitch does not light early')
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
