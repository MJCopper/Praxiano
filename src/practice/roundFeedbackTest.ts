import { strict as assert } from 'node:assert'
import { compareRound, difficultBar, emptyLive, nextLive } from './roundFeedback'
import type { TakeRecord } from './take'
import type { Outcome } from './matcher'
import { printPages } from './sheets'

export function runRoundFeedbackTest() {
  const hit = { kind: 'hit' } as Outcome
  const early = nextLive(emptyLive, hit, -51, false, 10)
  assert.equal(early.verdict, 'early')
  const late = nextLive(early, hit, 51, false, 20)
  assert.equal(late.verdict, 'late')
  const onTime = nextLive(late, hit, -50, false, 30)
  assert.equal(onTime.verdict, 'hit')
  assert.equal(nextLive(late, hit, 150, true, 40).verdict, 'hit')
  const wrong = nextLive(onTime, { kind: 'extra' } as Outcome, 0, true, 50)
  assert.equal(wrong.streak, 0)
  assert.equal(wrong.best, 3)
  assert.equal(wrong.verdict, 'wrong')
  const miss = nextLive(wrong, { kind: 'missed' } as Outcome, 0, false, 60)
  assert.equal(miss.missed, 1)
  assert.equal(miss.verdict, 'miss')
  const k = {
    at: 200,
    from: 0,
    to: 8,
    end: 'end',
    hand: 'R',
    way: 'practise',
    wait: false,
    speed: 75,
    level: 1,
    passage: { kind: 'song', from: 0, to: 8 },
    counts: { hit: 9, missed: 1, extra: 0 },
    coverage: { expected: 10, unreachable: 5, complete: true },
    bars: [
      [1, 3, 0, 0, 0, 0],
      [2, 6, 1, 0, 0, 0],
    ],
  } as TakeRecord
  const old = { ...k, at: 100, counts: { hit: 7, missed: 3, extra: 0 } }
  assert.deepEqual(compareRound(k, [old]), { best: 90, previous: 70, score: 90, record: true })
  const top = { ...k, at: 50, counts: { hit: 10, missed: 0, extra: 0 } }
  assert.deepEqual(compareRound(k, [top, old]), { best: 100, previous: 70, score: 90, record: false })
  for (const diff of [
    { hand: 'B' },
    { way: 'perform' },
    { input: 'mic' },
    { wait: true },
    { speed: 50 },
    { unstable: true },
    { keyboard: { low: 48, high: 72 } },
    { assisted: true },
    { end: 'pause' },
    { from: 1 },
    { passage: { kind: 'loop', from: 0, to: 8 } },
  ]) {
    const other = { ...old, ...diff } as TakeRecord
    assert.equal(compareRound(k, [other])?.previous, undefined)
    assert.equal(difficultBar(k, [other]), null)
  }
  assert.equal(compareRound({ ...k, input: 'mic' }, [old]), null)
  assert.equal(difficultBar(k, [old]), 2)
  assert.equal(difficultBar({ ...k, bars: [[1, 8, 1, 0, 0, 0]] }, [old]), null)
  assert.deepEqual(printPages('', 3), [1, 2, 3])
  assert.deepEqual(printPages('3, 2-4, 1', 4), [3, 2, 4, 1])
  for (const range of ['0', '1-0', '4-2', '1,', '3x', '2-6', '1.2']) assert.equal(printPages(range, 4), null)
  return 0
}
