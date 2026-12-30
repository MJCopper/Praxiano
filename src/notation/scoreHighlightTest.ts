import assert from 'node:assert/strict'
import { scoreHighlight } from './scoreHighlight'
import type { Placed } from './draw'

export function runScoreHighlightTest() {
  const lit = new Set<number>()
  let writes = 0
  function note(id: number, time: number, hand: Placed['hand']): Placed {
    const el = { classList: {
      add(name: string) { assert.equal(name, 'score-now'); writes++; lit.add(id) },
      remove(name: string) { assert.equal(name, 'score-now'); writes++; lit.delete(id) },
    } } as unknown as SVGElement
    return { time, hand, el, x: 0 }
  }
  const notes = [note(4, 2, 'R'), note(1, 0, 'L'), note(2, 1, 'R'), note(3, 1, 'R'),
    note(5, 3, 'L'), { time: 4, hand: 'R' as const, x: 0, el: null }]
  const show = scoreHighlight(notes)
  show(1)
  assert.deepEqual(lit, new Set([1, 2, 3]))
  show(1.7)
  assert.equal(writes, 3)
  show(2)
  assert.deepEqual(lit, new Set([1, 4]))
  assert.equal(writes, 6)
  show(4)
  assert.deepEqual(lit, new Set([5]))
  show(0)
  assert.deepEqual(lit, new Set([1]))
  show(-Infinity)
  assert.equal(lit.size, 0)
  assert.equal(notes[0].time, 2)
  return 0
}
