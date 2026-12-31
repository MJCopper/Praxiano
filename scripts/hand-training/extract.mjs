import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { Midi } from '@tonejs/midi'
import { lessonFeatures } from '../../src/practice/lessonFeatures'
const [root, audit] = process.argv.slice(2)
const digest = (b) => createHash('sha256').update(b).digest('hex')
for (const line of readFileSync(join(audit, 'lessons.tsv'), 'utf8').trimEnd().split(/\r?\n/).slice(1)) {
  const [file, total, , , , , , moves, , hash] = line.split('\t')
  const raw = readFileSync(join(root, 'Lessons', file))
  assert.equal(digest(raw), hash, file)
  const midi = new Midi(raw)
  const tracks = midi.tracks.filter((t) => t.notes.length)
  assert.deepEqual(
    tracks.map((t) => t.name),
    ['Piano RH', 'Piano LH'],
  )
  const original = tracks.flatMap((t, j) =>
    t.notes.map((n) => ({
      midi: n.midi,
      time: n.time,
      duration: n.duration,
      velocity: n.velocity,
      hand: 'RL'[j],
      ticks: n.ticks,
    })),
  )
  assert.equal(original.length, +total)
  const { notes, rows } = lessonFeatures(original)
  const target = +moves ? readFileSync(join(audit, 'Candidates', file)) : raw
  const routed = new Midi(target).tracks.filter((t) => t.notes.length)
  assert.deepEqual(
    routed.map((t) => t.name),
    ['Piano RH', 'Piano LH'],
  )
  const inventory = routed.flatMap((t, j) =>
    t.notes.map((n) => [n.time, n.duration, n.midi, n.velocity, 'RL'[j]]),
  )
  console.log(
    JSON.stringify({
      file,
      hash,
      proposed: digest(target),
      notes: notes.map((n, j) => [
        n.i,
        n.time,
        n.duration,
        n.midi,
        original[n.i].velocity,
        original[n.i].hand,
        original[n.i].ticks,
        rows[j],
      ]),
      inventory,
    }),
  )
}
