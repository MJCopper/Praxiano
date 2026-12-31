import assert from 'node:assert/strict'
import { syncScheduler } from './scheduler'

export function runSyncSchedulerTest() {
  let now = 0, available = true, pending = false
  let next: number | undefined
  const runs: boolean[] = []
  let job: { at: number; fn: () => void } | undefined
  function advance(ms: number) {
    now += ms
    if (job && job.at <= now) {
      const { fn } = job
      job = undefined
      fn()
    }
  }
  const scheduler = syncScheduler({
    enabled: () => true, available: () => available,
    run(poll) { runs.push(poll); scheduler.start() },
    pending(value) { pending = value },
    next(value) { next = value },
  }, {
    now: () => now,
    set(fn, ms) { job = { at: now + ms, fn }; return () => { job = undefined } },
  })
  scheduler.schedule(true)
  assert.equal(next, 3000)
  advance(2500)
  scheduler.schedule(true)
  advance(2999)
  assert.equal(runs.length, 0)
  advance(1)
  scheduler.schedule(true)
  advance(4000)
  assert.deepEqual(runs, [false])
  scheduler.finish('success')
  assert.ok(pending)
  advance(0)
  assert.deepEqual(runs, [false, false])
  scheduler.finish('success')
  assert.ok(!pending)
  advance(59999)
  assert.equal(runs.length, 2)
  advance(1)
  assert.equal(runs[2], true)
  scheduler.finish('retry')
  advance(4999)
  assert.equal(runs.length, 3)
  advance(1)
  scheduler.finish('retry')
  advance(9999)
  assert.equal(runs.length, 4)
  advance(1)
  assert.equal(runs.length, 5)
  scheduler.finish('blocked')
  scheduler.schedule(true)
  advance(60000)
  assert.equal(runs.length, 5)
  scheduler.start()
  scheduler.finish('success')
  available = false
  scheduler.schedule(true)
  advance(60000)
  assert.ok(pending)
  available = true
  scheduler.schedule(false, true)
  advance(3000)
  assert.equal(runs.length, 6)
  scheduler.finish('interrupted')
  assert.ok(pending)
  advance(0)
  assert.equal(runs.length, 7)
  scheduler.finish('success')
  scheduler.schedule()
  advance(3000)
  assert.equal(runs.at(-1), true, 'clean playback wake checks the cursor only')
  scheduler.finish('interrupted')
  scheduler.schedule()
  advance(3000)
  assert.equal(runs.at(-1), false, 'finish applying an interrupted remote pull')
  scheduler.finish('success')
  scheduler.schedule(true)
  scheduler.schedule()
  advance(3000)
  assert.equal(runs.at(-1), false, 'wake preserves pending edits')
  scheduler.finish('success')
  scheduler.dispose()
  advance(60000)
  assert.equal(runs.length, 10)
  return 0
}
