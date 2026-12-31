import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { lessonReader } from '../../src/practice/lessonReader'
import { assignHands } from '../../src/utils/handAssignment'
import { resolveHands, decodeScores } from '../../src/practice/resolveHands'
const [raw, out] = process.argv.slice(2)
const predict = lessonReader(JSON.parse(readFileSync(join(out, 'model.json'))))
const expected = readFileSync(join(out, 'probabilities.bin'))
const decisions = Buffer.alloc(expected.length / 4)
const limits = { lhMaxFingers: 5, rhMaxFingers: 5 }
let i = 0,
  maximum = 0,
  different = 0,
  ms = 0
for await (const line of createInterface({ input: createReadStream(raw) })) {
  const notes = JSON.parse(line).notes.map(([, time, duration, midi]) => ({ time, duration, midi }))
  const start = performance.now()
  const scores = predict(notes)
  ms += performance.now() - start
  const rules = assignHands(notes, { ...limits, secondReading: false }).assignments
  const current = resolveHands(notes, rules, limits)
  const candidate = decodeScores(notes, rules, scores, limits)
  for (const [j, actual] of scores.entries()) {
    decisions[i] = Number(current[j].hand === 'R') | (Number(candidate[j].hand === 'R') << 1)
      | (Number(current[j].model === 'R') << 2) | (Number(rules[j].hand === 'R') << 3)
    const p = expected.readFloatLE(i++ * 4)
    maximum = Math.max(maximum, Math.abs(actual - p))
    different += Number(actual >= 0.5 !== p >= 0.5)
  }
}
assert(i && i * 4 === expected.length && maximum < 0.00001 && !different)
writeFileSync(join(out, 'decisions.bin'), decisions)
writeFileSync(join(out, 'parity.json'), JSON.stringify({ notes: i, maximum, different, ms }))
console.log({ notes: i, maximum, different, ms })
