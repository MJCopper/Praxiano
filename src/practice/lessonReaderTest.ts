import assert from 'node:assert/strict'
import { lessonReader } from './lessonReader'
import weights from './lessonWeights.json'
import { makePlan } from './handPlan'
import { indexHands } from './handReviewIndex'
import type { ParsedNote } from '../types'

export function runLessonReaderTest() {
  const predict = lessonReader(weights)
  const notes = Array.from({ length: 131 }, (_, i) => ({
    midi: i % 2 ? 74 : 41,
    time: Math.floor(i / 2) / 3,
    duration: 0.2,
    hand: i % 2 ? 'L' : 'R',
    velocity: 0.8,
    channel: i % 2,
    trackIndex: i % 2,
  })) as ParsedNote[]
  const scores = predict(notes)
  assert.equal(scores.length, notes.length)
  assert(scores.every((x) => Number.isFinite(x) && x >= 0 && x <= 1))
  assert(scores[60] < 0.5 && scores[61] > 0.5)
  assert.deepEqual(
    predict(notes.map((n) => ({ ...n, hand: 'R', trackIndex: 0, channel: 0 })).reverse()).reverse(),
    scores,
  )
  assert.deepEqual(predict([]), new Float32Array())
  const original = new Uint8Array(notes.length * 3)
  const advisory = original.slice()
  advisory[0] = 160
  for (const mode of ['Smart', 'Original', 'Reanalyse'] as const)
    assert.deepEqual(makePlan(notes, advisory, mode, {}, 'test'), makePlan(notes, original, mode, {}, 'test'))
  const plan = makePlan(notes, advisory, 'Original', {}, 'test')
  assert.equal(indexHands(notes, advisory).view(plan, 'Review').rows.length, 1)
  return 0
}
