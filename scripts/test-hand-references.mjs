import assert from 'node:assert/strict'
import { references, pig, benchmark, validateOnly } from './hand-references.mjs'
import { blindHands } from '../src/practice/blindHands'
const limits = { lhMaxFingers: 5, rhMaxFingers: 5 }
const notes = pig('// fixture\n0 0 0.4 C3 90 0 0 -5\n1 0 0.4 C#4 90 0 1 1_2')
assert.deepEqual(
  notes.map((n) => [n.midi, n.hand, n.finger]),
  [
    [48, 'L', 5],
    [61, 'R', 1],
  ],
)
assert.throws(() => pig('0 0 1 C3 90 0 0 0'))
const sample = {
  notes,
  composition: 'test',
  source: 'synthetic',
  permission: 'fixture',
  style: 'exercise',
  pianist: 'A',
  split: 'test',
}
assert.throws(() => references([sample, { ...sample, pianist: 'B', split: 'validation' }], '.'))
assert.throws(() => references([sample, { ...sample, composition: 'copy', split: 'development' }], '.'))
const rows = references(
  [
    sample,
    { ...sample, pianist: 'B', notes: notes.map((n) => ({ ...n, hand: 'L' })) },
    ...['development', 'validation'].map((split, i) => ({
      ...sample,
      split,
      composition: split,
      notes: notes.map((n) => ({ ...n, midi: n.midi + 1 + i })),
    })),
  ],
  '.',
)
const report = benchmark(rows)
assert.equal(report.selected.hand.notes.total, 4)
assert.equal(report.selected.hand.chords.total, 2)
assert.equal(report.selected.consensus.pianistsAgree.rate, 0.5)
assert.equal(report.targets.crossings.passed, null)
assert.equal(report.selected.compositions.length, 1)
const chord = [36, 40, 43, 60, 64, 67].map((midi) => ({
  midi,
  time: 0,
  duration: 0.4,
  trackIndex: 1,
  hand: 'R',
}))
const read = blindHands(chord, limits)
assert.deepEqual(
  read.map((p) => p.hand),
  ['L', 'L', 'L', 'R', 'R', 'R'],
)
assert.deepEqual(
  blindHands(chord.map((n) => ({ ...n, hand: 'L', trackIndex: 0, finger: 3 })).reverse(), limits).reverse(),
  read,
)
console.log('Reference import, isolation, held-out metrics and blind prediction passed')
assert.throws(() => validateOnly(rows))
const fixed = validateOnly(rows.filter(r => r.split === 'test'))
assert.equal(fixed.pieces, 1)
assert.equal(fixed.annotations, 2)
assert.deepEqual(fixed.runtime.hand, report.baseline.hand)
assert.equal(fixed.offline.hand.notes.total, 4)
assert(!JSON.stringify(fixed).includes('midi'))
