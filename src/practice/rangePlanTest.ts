import assert from 'node:assert/strict'
import { continuousOctave, octaveLane, octaveRoute, rangeBacking, effectiveRangeMode, outside, planOctaves, shiftedInput, useRangeCue } from './rangePlan'
import type { Expected } from './matcher'

export function runRangePlanTest() {
  const base = { low: 48, high: 84 }
  const note = (midi: number, time: number): Expected => ({ midi, time, bar: 1, hand: 'R' })
  assert.deepEqual(octaveRoute(-3,1,base), {reset:true,steps:1})
  assert.deepEqual(octaveRoute(4,-2,{low:48,high:72}), {reset:true,steps:-2})
  assert.deepEqual(octaveRoute(-1,1,base), {reset:false,steps:2})
  assert.deepEqual(octaveRoute(3,0,base), {reset:true,steps:0})
  assert.deepEqual(octaveRoute(-3,1,{low:36,high:84}), {reset:false,steps:4})
  const keyStep32 = { low: 41, high: 72 }
  assert.deepEqual(octaveRoute(-3, 1, keyStep32), { reset: true, steps: 1 })
  for (const guided of [false, true]) {
    const edges = [note(5, 0), note(108, 1)]
    planOctaves(edges, keyStep32, .03, guided)
    assert.deepEqual(edges.map(n => n.octave), [-3, 3])
  }
  const returnTrip = [note(120,0), note(60,1)]
  planOctaves(returnTrip,base,.03)
  assert.deepEqual(returnTrip.map(n => n.octave),[3,1], 'automatic favours the closest octave')
  planOctaves(returnTrip,base,.03,true)
  assert.deepEqual(returnTrip.map(n => n.octave),[3,0], 'guided can reset instead of two down presses')
  for (const mode of ['auto','guided'] as const) {
    const keys = {low:48,high:72}
    const lanes = planOctaves([note(72,0),note(74,1),note(76,1.01)],keys,.03,mode === 'guided')
    const before = {mode,base:keys,previous:0,octave:0,lanes}
    const after = {...before,octave:1}
    for (const [pitch,time] of [[72,0],[74,1],[76,1.01]]) {
      assert.equal(octaveLane(pitch,time,before)-48,octaveLane(pitch,time,after)-60,
        'the same bar keeps the same physical lane across the octave change')
    }
    assert.equal(octaveLane(74,1,before),62,'upcoming D5 appears dim on the D4 key')
    assert.equal(octaveLane(74,1,after),74,'D5 brightens at its cue')
    assert.notEqual(octaveLane(72,0,after),72,'the previous octave dims even in the overlapping range')
  }
  const sequence = [note(60,0), note(86,1), note(98,2), note(84,3), note(36,4)]
  planOctaves(sequence, base, .03)
  assert.deepEqual(sequence.map(n => n.octave), [0,2,2,2,-1], 'look ahead, then keep the position while it fits')
  assert.ok(sequence.every(n => !outside(n, base)))
  assert.equal(continuousOctave(sequence,0,Infinity,.2),0)
  assert.equal(continuousOctave(sequence,.9,Infinity,.2),2,'early input uses the upcoming octave')
  assert.equal(continuousOctave(sequence,.9,1,.2),0,'no early shift past loop end')
  assert.equal(continuousOctave(sequence,4,Infinity,.2),-1)
  assert.equal(continuousOctave(sequence,1,Infinity,.2),2,'seek backwards restores the correct octave')
  const phrase = [note(86,0), ...Array.from({length: 16}, (_,i) => note(72 + i % 4, 1 + Math.floor(i/4))), note(98,5)]
  planOctaves(phrase, base, .03)
  assert.ok(phrase.every(n => n.octave === 2), 'dense chords do not hide a later high note')
  const split = [note(86,0), {...note(36,1),hand:'L' as const},note(98,1)]
  planOctaves(split,base,.03)
  assert.deepEqual(split.map(n=>n.octave),[2,2,2], 'lookahead prioritises the future melody over a low bass')
  const wide = [note(36,0), note(84,.01), note(88,.02)]
  planOctaves(wide, base, .03)
  assert.deepEqual(wide.map(n => n.octave), [1,1,1])
  assert.deepEqual(wide.map(n => outside(n, base)), [true,false,false])
  const bass = (pitch: number): Expected => ({ ...note(pitch, 0), hand: 'L', track: 0 })
  for (const high of [72, 84, 96]) {
    const keys = {low:48, high}
    const chord = [bass(48), bass(52), bass(55), bass(60), {...note(high + 2, .01), track:1}]
    planOctaves(chord, keys, .03)
    assert.deepEqual(chord.map(n => outside(n, keys)), [true,true,true,false,false],
      'keep the melody and any reachable bass even when more notes fit at centre')
    const tracks = [0,1].map(index => ({index, notes: chord.filter(n => n.track === index)})) as unknown as import('../types').ParsedTrack[]
    for (const mode of ['auto','guided'] as const) {
      const backing = rangeBacking(tracks, chord, {mode, base:keys, octave:1, previous:0}, 0)
      assert.deepEqual(backing.flatMap(track => track.notes.map(n => n.midi)), [48,52,55])
    }
  }
  const mixed = [{...note(48,0), noteHand:'L' as const}, {...note(86,0), noteHand:'R' as const}]
  planOctaves(mixed,base,.03)
  assert.equal(mixed[1].octave,1,'respect individual hand labels on a mixed track')
  const leftOnly = [bass(36),bass(40),bass(84)]
  planOctaves(leftOnly,base,.03)
  assert.equal(leftOnly[0].octave,-1,'left-only practice maximises left-hand coverage')
  for (const [high,limit] of [[72,4],[84,3]]) {
    const extremes = [note(48 - 12*limit, 0), note(high + 12*limit, 1), note(127, 2)]
    planOctaves(extremes, {low:48,high}, .03)
    assert.deepEqual(extremes.map(e => e.octave), [-limit,limit,limit])
    assert.ok(outside(extremes[2], {low:48,high}))
  }
  assert.equal(effectiveRangeMode('auto',true),'auto')
  assert.equal(effectiveRangeMode('skip',true),'skip')
  for (const mode of ['guided','auto'] as const) {
    assert.equal(effectiveRangeMode(mode,false),mode === 'auto' ? 'auto' : 'fold')
    useRangeCue.setState({cue:{mode,base,octave:1,previous:0}})
    assert.equal(shiftedInput(60),mode === 'auto' ? 72 : 60)
    assert.equal(shiftedInput(60,true),72)
  }
  useRangeCue.setState({cue:null})
  assert.equal(shiftedInput(60),60)
  const track = { index: 1, notes: [{ midi: 34, time: 0 }, { midi: 58, time: 0 }, { midi: 34, time: 1 }] } as import('../types').ParsedTrack
  const part = [note(36,0), note(60,0)].map(e => ({...e,track:1}))
  const cue = { mode: 'accompany', base, octave: 0, previous: 0 } as const
  assert.deepEqual(rangeBacking([track], part, cue, 2)[0].notes, [track.notes[0]])
  assert.deepEqual(rangeBacking([track], part, {...cue,mode:'skip'}, 2), [])
  assert.equal(track.notes.length, 3)
  return 0
}
