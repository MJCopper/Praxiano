import assert from 'node:assert/strict'
import { WaitScroll } from './waitScroll'

export function runWaitScrollTest() {
  for (const rate of [0.5, 1, 1.5, 2]) {
    const roll = new WaitScroll()
    roll.advance(2, 3, 1000, rate)
    roll.update(995)
    assert.equal(roll.position.getState(), 2)
    roll.update(1000 + 500 / rate)
    assert.equal(roll.position.getState(), 2.5)
    roll.update(1000 + 1000 / rate)
    assert.equal(roll.moving, false)
  }
  const roll = new WaitScroll()
  roll.advance(0, 1, 0, 1)
  roll.advance(1, 2, 250, 1)
  assert.equal(roll.position.getState(), 0.25)
  roll.setRate(500, 0.5)
  roll.update(1000)
  assert.equal(roll.position.getState(), 0.75)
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
