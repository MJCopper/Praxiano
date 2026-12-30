import assert from 'node:assert/strict'
import { dailyProgress, completedTake, progressHand, progressPassage, progressTotals, waitedForNotes } from './progressByHand'
import { noteAccuracy, worthKeeping, type TakeRecord } from './take'
import { Matcher } from './matcher'

const base: TakeRecord = {
  at: new Date(2026, 0, 4, 12).getTime(), way: 'practise', hand: 'R', level: 1, wait: true,
  ramp: false, speed: 60, from: 1, to: 2, fromBar: 2, toBar: 3, end: 'pause', realSec: 8,
  overTempo: 4, counts: { hit: 2, missed: 0, extra: 1 }, L: { hit: 0, missed: 0, extra: 0 },
  R: { hit: 2, missed: 0, extra: 0 }, bars: [], timing: { n: 2, mean: 0, spread: 0 }, waits: 2, waitSec: 3,
  passage: { kind: 'loop', from: 1, to: 3, fromBar: 2, toBar: 4 },
  coverage: { expected: 6, unreachable: 1, complete: false },
}
export function runProgressByHandTest() {
  assert.equal(progressHand(base), 'R')
  assert.equal(noteAccuracy(base.counts), 67)
  assert.equal(noteAccuracy({ hit: 0, missed: 0, extra: 0 }), null)
  assert.equal(noteAccuracy({ hit: 0, missed: 0, extra: 2 }), 0)
  assert.equal(worthKeeping(base), true, 'short partial practice should be kept')
  assert.equal(progressPassage(base).key, 'loop:2:4', 'an interrupted loop stays in its selected passage')
  assert.equal(completedTake(base), false)
  assert.equal(waitedForNotes({ ...base, way: 'wait', wait: false }), true)
  assert.equal(progressPassage({ ...base, passage: undefined, from: 0, fromBar: 1 }).key, 'unknown')
  assert.equal(progressPassage({ ...base, passage: undefined, from: 0, fromBar: 1, end: 'end' }).key, 'song')
  const next = { ...base, at: base.at + 100, speed: 80, counts: { hit: 6, missed: 0, extra: 0 } }
  const [day] = dailyProgress([next, base])
  assert.equal(day.right, 89, 'aggregate the actual scored notes, not an average of percentages')
  assert.deepEqual([day.minSpeed, day.maxSpeed, day.seconds, day.takes], [60, 80, 16, 2])
  assert.equal(progressTotals([base, next]).timing, null, 'Wait matches have no timing error measure')
  assert.equal(progressTotals([{ ...base, wait: false, timing: { mean: -12, n: 2, spread: 7 } }]).timing, -12)

  const matcher = new Matcher([
    { time: 1, midi: 60, hand: 'R', bar: 2 },
    { time: 1.5, midi: 100, hand: 'R', bar: 3 },
    { time: 3, midi: 64, hand: 'R', bar: 5 },
  ], 0.1, () => 2)
  matcher.skip(note => note.midi > 80, true)
  matcher.play({ time: 1, midi: 60 })
  matcher.advance(4)
  assert.deepEqual(matcher.coverage(1, 3), { expected: 1, unreachable: 1 })
  assert.equal(matcher.summary({ from: 1, to: 3 }).missed, 0, 'out-of-range and post-loop notes are not missed notes')
  return 0
}
