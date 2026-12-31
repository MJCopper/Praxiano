import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { pig, validateOnly } from './hand-references.mjs'

const root = process.argv[2] ?? 'release/MIDI/PIG'
const ids = new Set()
const rows = readdirSync(root, { recursive: true })
  .filter(file => /_fingering\.txt$/i.test(file) && !basename(file).startsWith('._'))
  .sort()
  .map(file => {
    const match = /^(\d+)-(\d+)_fingering\.txt$/i.exec(basename(file))
    assert(match, 'Unexpected PIG filename ' + file)
    const [, composition, pianist] = match
    const id = composition + '-' + pianist
    assert(!ids.has(id), 'Duplicate PIG annotation ' + id)
    ids.add(id)
    const notes = pig(readFileSync(join(root, file), 'utf8'))
    assert(notes.length, 'Empty PIG annotation ' + id)
    notes.sort((a,b) => a.time-b.time || a.midi-b.midi || a.duration-b.duration)
    return { composition, pianist, style: 'classical', split: 'test', notes }
  })
assert(rows.length, 'No PIG fingering annotations found')
console.log(JSON.stringify({
  reference: 'Nakamura, Saito & Yoshii (2020), Statistical Learning and Estimation of Piano Fingering',
  ...validateOnly(rows),
}, null, 2))
