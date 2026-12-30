import assert from 'node:assert/strict'
import { StrikeContacts } from './strikeContacts'

export function runStrikeContactsTest() {
  const contacts = new StrikeContacts()
  const held = new Set([60])
  const active = new Set([60])
  const flashes: number[] = []
  const tick = (now: number) => contacts.update(now, held, active, 'neonMist', s => flashes.push(s.x))
  const draw = (time: number, x = 30) => {
    contacts.beginFrame()
    contacts.touch(60, time, x, 200, 20)
  }
  draw(2)
  assert.equal(tick(0), false) // A held wrong key has no accepted strike.
  contacts.start(60, 60, true, 2, 0xff8800, 0)
  draw(2)
  assert.equal(tick(100), true)
  assert.equal(flashes.length, 0)
  tick(150)
  tick(165)
  tick(310) // Wait can hold a chord without redrawing the waterfall.
  assert.deepEqual(flashes, [30, 30])
  contacts.beginFrame()
  assert.equal(tick(500), false) // Bar passed, key still held.
  draw(3)
  assert.equal(tick(700), false) // Repeated pitch needs its own match.
  assert.equal(flashes.length, 2)
  contacts.start(60, 60, true, 3, 0xff8800, 710)
  draw(3, 42)
  tick(1100)
  held.clear()
  assert.equal(tick(1300), false) // A playback light cannot extend a released press.
  held.add(60)
  draw(3)
  assert.equal(tick(1500), false)
  assert.deepEqual(flashes, [30, 30, 42])
  contacts.start(60, 60, false, undefined, 0xff8800, 1600)
  draw(4)
  assert.equal(tick(1800), true)
  active.clear()
  assert.equal(tick(2100), false)
  contacts.start(60, 60, true, undefined, 0xff8800, 2200)
  contacts.touch(60, undefined, 50, 200, 20)
  tick(2400)
  contacts.clear()
  assert.equal(tick(2650), false)
  assert.deepEqual(flashes, [30, 30, 42, 30, 50])
  return 0
}
