import { readPracticeSong, handPlanStamp } from './readPracticeSong'
import { compareHandReadings, libraryAgreement } from './handBenchmark'
import { indexHands } from './handReviewIndex'
import assert from 'node:assert/strict'
import { Midi } from '@tonejs/midi'
import { parseMidiBuffer } from '../utils/midiParser'
import { analyse, passage } from './analyseLesson'
import { overlappingNotes, analyseHands, analysisKey, engineVersion, pianoPart } from './handAnalysis'
import { applyPlan, makePlan, validPlan } from './handPlan'
import { cachedAnalysis, takeFreshReadings, forgetReadings, addReadings } from '../utils/handReadCache'
import { marksPatch } from '../sync/marks'
import { songKey } from '../utils/songIdentity'
import { useStore } from '../store'

export function runHandPlanTest() {
  const midi = new Midi()
  midi.header.setTempo(120)
  const r = midi.addTrack(),
    l = midi.addTrack()
  r.name = 'Piano Right Hand'
  l.name = 'Piano Left Hand'
  l.channel = 1
  for (const k of [48, 52, 55, 64, 67, 72]) r.addNote({ midi: k, time: 0, duration: 0.4, velocity: 0.7 })
  l.addNote({ midi: 43, time: 1, duration: 0.4, velocity: 0.6 })
  r.addNote({ midi: 70, time: 1, duration: 0.4, velocity: 0.6 })
  const raw = Uint8Array.from(midi.toArray()).buffer
  const key = songKey(raw)
  const limits = { lhMaxFingers: 4, rhMaxFingers: 4 }
  const song = parseMidiBuffer(raw, 'test.mid', '', limits)
  song._handsApproved = true
  const notes = pianoPart(song)!.notes
  const bytes = analyseHands(song, key, limits)!
  assert.ok(bytes[2] & 1)
  assert.ok(bytes[2] & 2)
  assert.equal(bytes.length, notes.length * 3)
  // Reversing all source hands changes the baseline but cannot leak into
  // rule, neural, raw blind or unrestricted Reanalyse predictions.
  const swapped = {
    ...song,
    tracks: song.tracks.map((t) => ({
      ...t,
      notes: t.notes.map((n) => ({ ...n, hand: n.hand === 'L' ? ('R' as const) : ('L' as const) })),
    })),
  }
  const inverse = analyseHands(swapped, 'inverted', limits)!
  for (let i = 0; i < bytes.length; i += 3) {
    assert.equal((inverse[i] ^ bytes[i]) & 1, 1)
    assert.equal(inverse[i] & 246, bytes[i] & 246)
    assert.equal(inverse[i + 1], bytes[i + 1])
  }
  const cache = takeFreshReadings()
  forgetReadings()
  addReadings(cache)
  assert.deepEqual(cachedAnalysis(analysisKey(key, limits)), bytes)
  assert.equal(cachedAnalysis(analysisKey(key, { ...limits, handSize: 'small' })), undefined)
  const plan = makePlan(notes, bytes, 'Original', { 0: 'L', 1: 'L', 2: 'L' }, engineVersion)
  const comparison = libraryAgreement(
    { [key]: plan, unknown: plan, unreviewed: { ...plan, manual: {} } },
    limits,
  )
  assert.equal(comparison.reviewed, 3)
  assert.equal(comparison.songs, 1)
  assert.equal(comparison.missing, 1)
  assert.equal(comparison.model, compareHandReadings(notes, bytes, plan.manual).modelMatches)
  const index = indexHands(notes, bytes)
  const changed = index.view(plan, 'Changes')
  assert.equal(changed.changes, 3)
  assert.equal(changed.rows.length, 1)
  assert.equal(changed.rows[0].length, 6)
  assert.equal(changed.flagsAt(0) & 3, 0, 'repair removes both severe warnings')
  assert.equal(changed.newRisks, 0)
  const original = index.view({ ...plan, manual: {} }, 'Warnings')
  assert.equal(original.flagsAt(0) & 3, 3)
  const risky = index.view({ ...plan, manual: { ...plan.manual, 6: 'L' } }, 'Warnings')
  assert.ok(risky.flagsAt(6) & 2)
  assert.ok(risky.newRisks > 0)
  assert.equal(risky.firstRisk, 1)
  assert.equal(index.view(plan, 'Warnings').newRisks, 0, 'undo invalidates only affected preview readings')
  assert.ok(risky.rows.some((group) => group.includes(6)))
  assert.equal(
    compareHandReadings(notes, bytes, {}).reviewed,
    0,
    'automatic approval is not a human benchmark',
  )
  assert.equal(compareHandReadings(notes, bytes, {}, true).reviewed, notes.length)
  const sample = new Uint8Array([1, 255, 0, 12, 255, 0, 15, 255, 0])
  assert.deepEqual(compareHandReadings(notes.slice(0, 3), sample, { 0: 'L', 1: 'L', 2: 'L' }), {
    reviewed: 3,
    ruleMatches: 2,
    modelMatches: 1,
    strongMisses: 2,
    smartFixes: 1,
    smartRegressions: 1,
    missedFixes: 1,
  })
  assert.notEqual(analysisKey(key, limits, 'Finger Exercise.mid'), analysisKey(key, limits, 'song.mid'))
  const exercise = analyseHands({ ...song, fileName: 'Finger Exercise.mid' }, key, limits)!
  assert.deepEqual(makePlan(notes, exercise, 'Reanalyse', {}, engineVersion).auto, {})
  const all = index.view(plan, 'All notes')
  assert.equal(all.rows.length, 2)
  assert.equal(all.positionAt(0), 0)
  assert.equal(all.positionAt(0.7), 1)
  assert.equal(all.positionAt(8), 1)
  assert.equal(changed.positionAt(1), 0)
  assert.equal(index.view({ ...plan, manual: {} }, 'Changes').positionAt(0), -1)
  assert.equal(index.view({ ...plan, manual: { 0: 'R' }, auto: { 0: 'L' } }, 'Changes').rows.length, 0)
  assert.equal(index.passage(1).length, 2)
  assert.equal(index.passage(3).length, 0)
  assert.ok(validPlan(plan))
  assert.ok(!validPlan({ ...plan, manual: { 99: 'L' } }))
  assert.ok(!validPlan({ ...plan, manual: { 1: 'Z' } }))
  const sustained = { ...notes[0], duration: 2 }
  const nested = { ...notes[0], time: 1, duration: 0.25 }
  const last = { ...notes[0], time: 2 }
  assert.deepEqual(overlappingNotes([last, nested, sustained]), new Set([sustained, nested]))
  const analysis = analyse(raw, 'test.mid', { ...limits, handPlan: plan })
  assert.equal(analysis.left?.high, 55)
  assert.equal(analysis.right?.low, 64)
  const plans = { [key]: plan }
  const drill = readPracticeSong(raw, 'renamed.mid', '/renamed.mid', plans)
  const drillNotes = drill.tracks.flatMap((t) => t.notes)
  assert.deepEqual(passage(drillNotes, 0, 0.9, 'L')[0].keys, [48, 52, 55])
  assert.deepEqual(passage(drillNotes, 0, 0.9, 'R')[0].keys, [64, 67, 72])
  assert.notEqual(handPlanStamp(plan), handPlanStamp({ ...plan, manual: {} }))
  assert.equal(handPlanStamp(plan), handPlanStamp(structuredClone(plan)))
  assert.notEqual(
    analysisKey(key, limits, 'song.mid'),
    analysisKey(key, limits, 'song.mid', 'song_PRAXIANO_v2.mid'),
  )
  const moved = applyPlan(song, plan)
  assert.notEqual(moved, song)
  const played = parseMidiBuffer(moved._raw!, 'preview.mid', '', limits)
  for (const [i, t] of moved.tracks.entries()) {
    assert.deepEqual(
      played.tracks[i].notes.map((n) => [n.midi, n.time, n.duration, n.velocity]),
      t.notes.map((n) => [n.midi, n.time, n.duration, n.velocity]),
    )
    assert.ok(t.notes.every((n) => n.trackIndex === i))
  }
  assert.equal(moved.tracks[1].notes[0].handSource, 'manual')
  assert.equal(applyPlan(moved), song)
  assert.equal(songKey(raw), key)
  assert.equal(notes[0].hand, 'R')
  assert.equal(analyseHands({ ...song, tracks: [song.tracks[0]] }, key, limits), undefined)
  const verified = analyseHands({ ...song, _handsVerified: true }, 'verified', limits)!
  assert.deepEqual(makePlan(notes, verified, 'Smart', {}, engineVersion).auto, {})
  notes[0].handSource = 'manual'
  notes[1].finger = 4
  const locked = applyPlan(song, plan)
  assert.deepEqual(
    locked.tracks[0].notes.slice(0, 2).map((n) => n.midi),
    [48, 52],
  )
  const state = { libraryFavourites: new Set<string>(), libraryTags: [], songTags: {}, tempoCorrections: {} }
  const marks = { favourite: false, tags: [], hands: plan }
  const patch = marksPatch(state, 'song', key, marks)
  assert.deepEqual(patch.handPlans, { [key]: plan })
  assert.deepEqual(marksPatch({ ...state, ...patch }, 'song', key, { ...marks, hands: null }), {
    handPlans: {},
  })
  assert.deepEqual(marksPatch(state, 'song', key, { ...marks, hands: { bad: true } }), {})
  useStore.setState({ handPlans: patch.handPlans })
  useStore.getState().setMidi(parseMidiBuffer(raw, 'renamed.mid', '', limits))
  assert.equal(useStore.getState().midi!.tracks[1].notes.length, 4)
  return 0
}
