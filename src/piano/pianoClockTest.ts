import assert from 'node:assert/strict'
import { PianoClock } from './pianoClock'

export function runPianoClockTest() {
  const clock = new PianoClock()
  const song = { currentTime: 4, bpm: 90, originalBpm: 120, playbackState: 'playing' }
  clock.sync(song, 1000)
  assert.equal(clock.song(2000), 4.75)
  assert.ok(Math.abs(clock.heard(song, 2100, .1) - 4.75) < 1e-9)
  clock.sync({ ...song, currentTime: 4.75, bpm: 60 }, 2000)
  assert.equal(clock.song(2500), 5)
  clock.cue.advance(5, 6, 2500, .5)
  clock.cue.update(3000)
  assert.equal(clock.display(6), 5.25)
  assert.equal(clock.heard({ ...song, playbackState: 'paused', currentTime: 6 }, 3000, 0), 6)
  clock.startLive(3000)
  assert.equal(clock.live(3250), .25)
  assert.equal(clock.song(3250), 5.375)
  assert.equal(clock.sample(7, 3500), 7)
  assert.equal(clock.sample(undefined, 3750), 7.125)
  assert.equal(clock.heard({ ...song, bpm: 60 }, 3750, .25), 7)
  const waking = new PianoClock().cue
  waking.advance(0, 0.125, 1000, 1)
  waking.update(1125, true)
  assert.equal(waking.position, 0.016)
  waking.update(1133)
  assert.equal(waking.position, 0.024)
  waking.update(1234)
  assert.equal(waking.moving, false)
  waking.advance(0, 1, 2000, 2)
  waking.update(2008, true)
  assert.equal(waking.position, 0.016)
  waking.update(2133)
  assert.equal(waking.position, 0.266)
  for (const rate of [0.5, 1, 1.5, 2]) {
    const roll = new PianoClock().cue
    roll.advance(2, 3, 1000, rate)
    roll.update(995)
    assert.equal(roll.position, 2)
    roll.update(1000 + 500 / rate)
    assert.equal(roll.position, 2.5)
    roll.update(1000 + 1000 / rate)
    assert.equal(roll.moving, false)
  }
  const roll = new PianoClock().cue
  roll.advance(0, 1, 0, 1)
  roll.advance(1, 2, 250, 1)
  assert.equal(roll.position, 0.25)
  roll.setRate(500, 0.5)
  roll.update(1000)
  assert.equal(roll.position, 0.75)
  roll.update(60000)
  assert.equal(roll.moving, false)
  roll.advance(3, 4, 61000, 1)
  roll.advance(4, 0, 61050, 1)
  assert.equal(roll.moving, false)
  roll.advance(0, 4, 62000, 1)
  roll.reset()
  roll.update(62100)
  assert.equal(roll.moving, false)
  return 0
}
