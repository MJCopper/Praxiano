import assert from 'node:assert/strict'
import type { BarSprites } from './BarSprites'
import type { GpuWaterfall } from './GpuWaterfall'
import { WaterfallBars } from './WaterfallBars'

export function runWaterfallBarsTest() {
  const key = { x: 17, width: 20 }
  const calls: unknown[][] = []
  const target = {
    begin() {}, end() {},
    draw(...args: unknown[]) { calls.push(args); return 8 },
  }
  const cached = new WaterfallBars(target as unknown as BarSprites)
  const gpu = new WaterfallBars({
    ...target, advanceTime() {},
    releaseTrail(...args: unknown[]) { calls.push(args) },
    updateNote(...args: unknown[]) { calls.push(args) },
  } as unknown as GpuWaterfall)
  for (const reverse of [false, true]) {
    for (const bars of [cached, gpu]) {
      bars.begin(800, 500, 1.5, 2, 100, 300, true, 2, reverse)
      bars.draw(key, true, 1.5, reverse ? 1.75 : .75, 123, 456, false, true)
      bars.end()
    }
    const [sprite, instance] = calls.splice(0)
    assert.equal(sprite[1], instance[1])
    assert.equal(sprite[3], instance[3])
    assert.equal(Number(sprite[1]) + Number(sprite[3]) / 2, 27)
    assert.equal(sprite[2], reverse ? 250 : 275)
    assert.equal(sprite[4], reverse ? 25 : 75)
    assert.equal(sprite[9], 2)
    assert.equal(instance[8], 2)
  }
  gpu.setAccompaniment(true,8,true,.26)
  gpu.setAccompaniment(true,8,false,.26)
  assert.deepEqual(calls.splice(0), [[true,8,true,2,.72],[true,8,false,0,.26]])
  gpu.setAccompaniment(false,16,true,.315,1)
  gpu.setAccompaniment(false,16,false,.315,1)
  assert.deepEqual(calls.splice(0), [[false,16,true,2,1],[false,16,false,0,.315]],
    'an in-range Auto Left note glows at full brightness and returns to its resting opacity')
  gpu.release(true, 8, 3)
  gpu.setSounding(true, 8, false)
  assert.deepEqual(calls.splice(0), [[true, 8, 3, true], [true, 8, false, 2]])
  gpu.begin(400, 800, 1, 2, 100, 300, false, 0)
  gpu.release(false, 0, 4)
  gpu.setSounding(false, 0, true)
  assert.deepEqual(calls, [[false, 0, 4, false], [false, 0, true, 0]])
  return 0
}
