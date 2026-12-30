import assert from 'node:assert/strict'
import { GuideWindow } from './guideWindow'
import { PlayingLights, practiceLights, prepareLights } from './practiceLights'

export function runGuideWindowTest() {
  const notes = Array.from({ length: 1920 }, (_, i) => ({
    time: i / 16, dur: i ? .25 : 30, midi: 48 + i % 15, hand: 'R' as const, bar: 1,
  }))
  const start = (i: number) => notes[i].time - .03
  const end = (i: number) => notes[i].time + notes[i].dur - .001
  const window = new GuideWindow(notes.length, start, end)
  let updates = 0, visits = 0
  for (let tick = 0; tick < 7200; tick++) {
    const t = 60 + tick / 120
    if (!tick || t >= window.next) {
      updates++
      visits += window.at(t).size
    }
    const lo = Math.max(1, Math.floor((t - .25) * 16))
    const expected: number[] = []
    for (let i = lo; i < notes.length && start(i) <= t; i++) if (end(i) > t) expected.push(i)
    assert.deepEqual([...window.active], expected)
  }
  assert(updates < 2000 && visits < 10000)
  console.log('7200 ticks:', updates, 'finger updates,', visits, 'active entries')
  const lights = new PlayingLights()
  const prepared = prepareLights(notes)
  for (const ahead of [.25, .5, 0, -.1, .125]) {
    const options = { playing: true, holdAt: null, ahead, gap: .08, done: () => false }
    for (const t of [0, .02, .03, .04, .5, .99, 1, 20, 29.98, 30, 60, 61, 2, .5, 200, 0]) {
      const expected = practiceLights(prepared, t, options)
      assert.deepEqual(lights.at(prepared, t, ahead, options.gap), expected)
      assert(lights.next > t)
    }
  }
  assert.equal(window.at(0).size, 1)
  assert.equal(window.at(121).size, 0)
  return 0
}
