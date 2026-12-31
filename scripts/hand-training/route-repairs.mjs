import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { parseMidi } from 'midi-file'
import { parseMidiBuffer } from '../../src/utils/midiParser'
import {
  pianoPart,
  engineVersion,
  overlappingNotes,
  locked,
  isFingerExercise,
} from '../../src/practice/handAnalysis'
import { applyPlan } from '../../src/practice/handPlan'

const [root, out] = process.argv.slice(2)
const assignments = JSON.parse(readFileSync(join(out, 'changes.json'), 'utf8'))
const limits = { lhMaxFingers: 5, rhMaxFingers: 5 }
const digest = (b) => createHash('sha256').update(new Uint8Array(b)).digest('hex')
function events(raw) {
  const m = parseMidi(new Uint8Array(raw))
  return [
    m.header,
    m.tracks
      .flatMap((track, i) => {
        let tick = 0
        return track.flatMap(({ deltaTime, ...e }) => {
          tick += deltaTime
          if (e.type === 'endOfTrack') return []
          if (e.type === 'noteOn' || e.type === 'noteOff') delete e.channel
          else e.track = i
          return [JSON.stringify([tick, e])]
        })
      })
      .sort(),
  ]
}
const records = {}
for (const [file, { hash, moves }] of Object.entries(assignments)) {
  const path = join(root, file)
  const raw = Uint8Array.from(readFileSync(path)).buffer
  assert.equal(digest(raw), hash, file)
  const song = parseMidiBuffer(raw, file, path, limits),
    part = pianoPart(song)
  assert(part && part.tracks.length === 2 && !song._handsVerified && !isFingerExercise(file))
  const n = part.notes.length
  for (const i of Object.keys(moves)) assert(!locked(part.notes[i]))
  const next = applyPlan(song, {
    mode: 'Reanalyse',
    auto: moves,
    manual: {},
    count: n,
    version: engineVersion,
  })
  assert(next !== song, file)
  assert.deepEqual(events(next._raw), events(raw), file)
  const played = pianoPart(parseMidiBuffer(next._raw, file, path, limits))
  assert.deepEqual(played.hands, ['R', 'L'])
  const expected = part.notes
    .map((a, i) => JSON.stringify([a.time, a.duration, a.midi, a.velocity, moves[i] ?? a.hand]))
    .sort()
  const actual = played.tracks
    .flatMap((track, j) =>
      track.notes.map((a) => JSON.stringify([a.time, a.duration, a.midi, a.velocity, played.hands[j]])),
    )
    .sort()
  assert.deepEqual(actual, expected, file)
  const dest = join(out, 'Corrected', file)
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, new Uint8Array(next._raw), { flag: 'wx' })
  records[file] = {
    hash: digest(next._raw),
    right: played.tracks[0].notes.length,
    left: played.tracks[1].notes.length,
  }
}
writeFileSync(join(out, 'routed.json'), JSON.stringify(records, null, 2))
