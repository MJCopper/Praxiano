import assert from 'node:assert/strict'
import { GuidePlayer } from './guidePlayer'
import { Matcher } from './matcher'

export function runGuidePlayerTest() {
  for (const speed of [0.5, 1, 1.5]) {
    const matcher = new Matcher([60, 64, 67, 72, 76, 60].map((midi, i) => ({
      hand: 'R' as const, bar: 1, midi, velocity: 100 / 127, time: i === 5 ? 1 : 0, dur: 0.8,
    })), 0.25 * speed)
    matcher.skip(n => n.midi === 76, true)
    const guide = new GuidePlayer()
    const events: number[] = []
    const tick = (time: number) => guide.follow(matcher, time * speed, speed, (midi, velocity) => {
      assert.equal(velocity, 10)
      events.push(midi)
      return () => { events.push(-midi) }
    })
    matcher.play({ midi: 60, time: -0.05 * speed })
    tick(0)
    tick(0.11)
    matcher.play({ midi: 64, time: 0.11 * speed })
    assert.deepEqual(events, [])
    tick(0.13)
    assert.deepEqual(events, [67, 72])
    guide.silence(61)
    guide.silence(67)
    tick(0.2)
    assert.deepEqual(events, [67, 72, -67])
    tick(0.9 / speed)
    assert.deepEqual(events, [67, 72, -67, -72])
    tick(1 / speed + 0.13)
    guide.stop()
    assert.deepEqual(events.slice(-2), [60, -60])
    matcher.restartAt(0)
    tick(0)
    tick(0.13)
    assert.deepEqual(events.slice(-4), [60, 64, 67, 72])
    guide.stop()
  }
  return 0
}
