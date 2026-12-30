import assert from 'node:assert/strict'
import { curves, EffectClock } from './effectClock'

export function runEffectClockTest(): number {
  const clock = new EffectClock()
  const frames: number[] = []
  let disposed = 0
  const add = (start: number) => clock.add({
    start, duration: 100, ease: curves.linear,
    draw: t => frames.push(t), dispose: () => { disposed++ },
  })
  add(0)
  add(80)
  clock.update(0)
  clock.update(80)
  clock.update(100)
  assert.deepEqual(frames, [0, 0.8, 0, 0.2])
  assert.equal(clock.count, 1)
  assert.equal(disposed, 1)
  add(200)
  clock.update(10000)
  assert.equal(clock.count, 0)
  assert.equal(disposed, 3)
  assert.equal(frames.length, 4)
  add(12000)
  clock.clear()
  clock.clear()
  assert.equal(disposed, 4)
  for (const ease of Object.values(curves)) {
    assert.equal(ease(0), 0)
    assert.equal(ease(1), 1)
    let last = -1
    for (let i = 0; i <= 100; i++) {
      const value = ease(i / 100)
      assert.ok(value >= last && value <= 1)
      last = value
    }
  }
  for (const hz of [30, 60, 120]) {
    let position = -1
    clock.add({ start: 0, duration: 500, ease: curves.quadraticIn,
      draw: t => { position = t * 70 }, dispose: () => {} })
    for (let frame = 0; frame <= hz / 5; frame++) clock.update(frame * 1000 / hz)
    assert.ok(Math.abs(position - 11.2) < 1e-8)
    clock.clear()
  }
  return 0
}
