// Offline only. Keep all reports and candidates outside the source tree.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve, dirname, sep } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { parseMidi } from 'midi-file'
import { parseMidiBuffer } from '../src/utils/midiParser'
import { blindHands } from '../src/practice/blindHands'
import {
  pianoPart,
  locked,
  overlappingNotes,
  isFingerExercise,
  engineVersion,
} from '../src/practice/handAnalysis'
import { applyPlan } from '../src/practice/handPlan'
import { forgetReadings } from '../src/utils/handReadCache'

const root = resolve(process.argv[2] || 'release/MIDI/Lessons')
const out = resolve(
  process.argv[3] || 'release/MIDI/Hand-Benchmark',
  new Date().toISOString().replace(/:/g, '-'),
)
const limits = { lhMaxFingers: 5, rhMaxFingers: 5 }
assert(!out.startsWith(root + sep))
mkdirSync(out, { recursive: true })
const summary = [
  'File\tNotes\tBlind changes\tRule/model disagreements\tOriginal severe\tBlind severe\tCandidate severe\tMoved\tStatus\tOriginal SHA256',
]
const changes = [
  'File\tOrdinal\tSeconds\tOriginal\tRules\tModel\tModel score\tBlind\tEvidence\tCandidate\tV4 right',
]
const hash = (raw) => createHash('sha256').update(new Uint8Array(raw)).digest('hex')
function inventory(raw) {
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
function check(indices, notes, hand) {
  const L = new Set(),
    R = new Set()
  for (const i of indices) (hand(i) === 'L' ? L : R).add(notes[i].midi)
  const span = Math.max(...[L, R].map((s) => (s.size ? Math.max(...s) - Math.min(...s) : 0)))
  return {
    bad: span > 15 || L.size > 5 || R.size > 5,
    safe: span <= 12 && L.size <= 5 && R.size <= 5 && (!L.size || !R.size || Math.max(...L) < Math.min(...R)),
  }
}
for (const file of readdirSync(root, { recursive: true })
  .filter((f) => /\.midi?$/i.test(f) && !/ - Simple\.midi?$/i.test(f))
  .sort()) {
  const path = join(root, file),
    raw = Uint8Array.from(readFileSync(path)).buffer
  const song = parseMidiBuffer(raw, file, path, limits)
  const part = pianoPart(song)
  assert(part && part.notes.length === song.noteCount, file)
  const notes = part.notes,
    pred = blindHands(notes, limits, 12)
  const overlap = overlappingNotes(notes),
    groups = new Map(),
    auto = {}
  notes.forEach((n, i) => {
    if (!groups.has(n.time)) groups.set(n.time, [])
    groups.get(n.time).push(i)
  })
  let before = 0,
    blind = 0,
    changed = 0,
    disagree = 0
  for (const group of groups.values()) {
    const orig = check(group, notes, (i) => notes[i].hand)
    const proposal = check(group, notes, (i) => pred[i].hand)
    before += Number(orig.bad)
    blind += Number(proposal.bad)
    if (!orig.bad || !proposal.safe || isFingerExercise(file) || song._handsVerified) continue
    if (group.some((i) => locked(notes[i]) || overlap.has(notes[i]))) continue
    // Require agreement on the entire chord and strong support for each move.
    if (
      !group.every((i) => {
        const { hand, model, confidence } = pred[i]
        if (hand !== model || hand !== pred[i].rule) return false
        return hand === notes[i].hand || confidence >= 0.8
      })
    )
      continue
    for (const i of group) if (notes[i].hand !== pred[i].hand) auto[i] = pred[i].hand
  }
  // Check a move through the rest of each affected hold. Reject the entire
  // onset if it introduces a difficult grip, including at a later attack.
  const ordered = [...groups.entries()].sort((a, b) => a[0] - b[0])
  let removed
  do {
    removed = false
    let held = []
    for (const [time, group] of ordered) {
      held = held.filter((i) => notes[i].time + notes[i].duration > time + 0.09)
      const active = held.concat(group)
      const changed = active.filter((i) => auto[i])
      if (changed.length) {
        const proposed = check(active, notes, (i) => auto[i] ?? notes[i].hand)
        if (!proposed.safe) {
          for (const i of changed) for (const j of groups.get(notes[i].time)) delete auto[j]
          removed = true
        }
      }
      held = active
    }
  } while (removed)
  let status = 'Unchanged',
    moved = Object.keys(auto).length
  if (moved) {
    const next = applyPlan(song, {
      auto,
      manual: {},
      mode: 'Reanalyse',
      count: notes.length,
      version: engineVersion,
    })
    if (next === song) {
      status = 'Routing refused'
      moved = 0
    } else {
      assert.deepEqual(inventory(next._raw), inventory(raw), file)
      const route = part.tracks.map((t, j) =>
        notes
          .flatMap((n, i) =>
            (auto[i] ?? n.hand) === part.hands[j]
              ? [JSON.stringify([n.time, n.midi, n.duration, n.velocity])]
              : [],
          )
          .sort(),
      )
      const actual = part.tracks.map((t) =>
        next.tracks
          .find((x) => x.index === t.index)
          .notes.map((n) => JSON.stringify([n.time, n.midi, n.duration, n.velocity]))
          .sort(),
      )
      assert.deepEqual(actual, route, file)
      const dest = join(out, 'Candidates', file)
      mkdirSync(dirname(dest), { recursive: true })
      writeFileSync(dest, new Uint8Array(next._raw), { flag: 'wx' })
      status = 'Candidate only'
    }
  }
  let remaining = 0
  const selected = (i) => (moved && auto[i]) || notes[i].hand
  for (const g of groups.values()) remaining += Number(check(g, notes, selected).bad)
  notes.forEach((n, i) => {
    const p = pred[i]
    changed += Number(n.hand !== p.hand)
    disagree += Number(p.rule !== p.model)
    const evidence =
      p.hand !== p.model
        ? 'Physical/context override'
        : p.rule !== p.model
          ? 'Mixed'
          : p.confidence >= 0.9
            ? 'Strong agreement'
            : 'Agreement'
    changes.push(
      [
        file,
        i,
        n.time,
        n.hand,
        p.rule,
        p.model,
        p.confidence.toFixed(4),
        p.hand,
        evidence,
        selected(i),
        p.lessonRight,
      ].join('\t'),
    )
  })
  assert.equal(hash(readFileSync(path)), hash(raw))
  summary.push(
    [file, notes.length, changed, disagree, before, blind, remaining, moved, status, hash(raw)].join('\t'),
  )
  forgetReadings()
}
writeFileSync(join(out, 'lessons.tsv'), summary.join('\n') + '\n')
writeFileSync(join(out, 'notes.tsv'), changes.join('\n') + '\n')
const totals = summary.slice(1).reduce((acc, line) => {
  const cols = line.split('\t')
  for (let i = 1; i <= 7; i++) acc[i - 1] += Number(cols[i])
  if (Number(cols[7])) acc[7]++
  return acc
}, Array(8).fill(0))
const [notes, different, disagree, before, blind, after, moved, files] = totals
writeFileSync(
  join(out, 'README.md'),
  [
    '# Hand reassessment',
    '',
    summary.length - 1 + ' lessons, ' + notes + ' notes. No originals changed.',
    'The blind prediction differs on ' + different + ' notes. Rules and model disagree on ' + disagree + '.',
    'Severe simultaneous positions (over five keys or a span over 15 semitones in one hand)',
    '- Original ' + before,
    '- Full blind prediction ' + blind,
    '- Restricted candidates ' + after,
    '',
    'Only ' +
      moved +
      ' moves across ' +
      files +
      ' candidate files passed the export filters. Review alongside originals. No pianist verification is implied.',
    'Both models and the blind split must agree across each corrected chord. Moved notes require scores of at least 0.8. The filter checks simultaneous attacks, holds over 90 ms, protected notes, overlapping pitches, MIDI event preservation and resulting hand tracks.',
    'Model score is internal. Evidence describes agreement, not probability. Ordinals start at zero in original track order.',
    'Ignore a run without engine.txt because it may have been interrupted.',
  ].join('\n'),
)
writeFileSync(
  join(out, 'engine.txt'),
  engineVersion + ' / beam 12 / five fingers / original pitches / unverified candidates\n',
)
console.log(out, summary.length - 1)
