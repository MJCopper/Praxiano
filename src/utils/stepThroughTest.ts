import { useStore } from '../store'
import { NES } from './noteEditorState'
import { buildSteps, stepEvents, targetStep } from './stepThrough'
import { notesSoundingAt } from './midiParser'

// Steps follow what's on the roll: eye on, not muted, and the soloed track
// when one is. A hidden track you hear is accompaniment: no steps.
export function runStepThroughTest(): number {
  console.group('[stepThrough] self-check')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }
  const ts = (index: number, o: { muted?: boolean; visible?: boolean; solo?: boolean } = {}) =>
    ({ index, muted: false, solo: false, visible: true, color: '#123456', ...o }) as any
  const tr = (index: number, channel: number, times: number[], isDrum = false) =>
    ({ index, channel, isDrum, notes: times.map(time => ({ time, midi: 60 + index, velocity: 0.8, duration: 0.5 })) })
  const midi = { tracks: [tr(0, 0, [1]), tr(1, 1, [2]), tr(2, 2, [3]), tr(3, 9, [4], true)] }

  const steps = buildSteps(midi, [ts(0), ts(1, { muted: true }), ts(2, { visible: false }), ts(3)])
  check(steps.map(s => s.time).join() === '1', `steps only on tracks shown on the roll (eye on, not muted), got ${steps.map(s => s.time)}`)
  const solo = buildSteps(midi, [ts(0, { solo: true }), ts(1), ts(2, { visible: false }), ts(3)])
  check(solo.map(s => s.time).join() === '1', 'solo: only the soloed track is heard and shown, so only it makes steps')

  // a piano in two hand tracks: each step's notes know their hand, so the keys
  // light in the hand colours the roll shows, not in each track's own colour
  const hands = { tracks: [
    { index: 0, channel: 0, isDrum: false, notes: [{ time: 1, midi: 72, velocity: 0.8, duration: 0.5, hand: 'R' }] },
    { index: 1, channel: 0, isDrum: false, notes: [{ time: 1, midi: 48, velocity: 0.8, duration: 0.5, hand: 'L' }] },
  ] }
  const hs = buildSteps(hands, [ts(0), ts(1)])
  const byMidi = new Map(hs[0].notes.map(n => [n.midi, n]))
  check(byMidi.get(72)?.hand === 'R' && byMidi.get(48)?.hand === 'L' && !!byMidi.get(72)?.handTrack && !!byMidi.get(48)?.handTrack,
    'hand tracks: each note keeps its hand for the key colour')

  console.log(`stepThrough: ${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

// A step and the keyboard agree on what the chord is: every note Step Through
// groups into a step is lit when the playhead lands on that step.
export function runStepLightsTest(): number {
  console.group('[stepThrough] lights self-check')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }

  const note = (midi: number, time: number, duration = 0.5) => ({ midi, time, duration, velocity: 0.8, trackIndex: 0 })
  type Note = ReturnType<typeof note>
  const song = (notes: Note[]) => ({ tracks: [{ index: 0, channel: 0, isDrum: false, notes }] })
  const shown = [{ index: 0, visible: true, muted: false, solo: false, color: '#123456' }] as any
  const lit = (notes: Note[], time: number) => notesSoundingAt(song(notes).tracks as any, time).map(n => n.midi)

  const sustained = song([note(60, 0), note(64, 0)]).tracks as any
  const original = notesSoundingAt(sustained, 0)
  check(notesSoundingAt(sustained, 0.1, 0, original) === original, 'held chord keeps keyboard snapshot')
  check(notesSoundingAt(sustained, 0.1, 1, original) !== original, 'transpose changes snapshot')
  sustained[0].notes[0].hand = 'L'
  const changed = notesSoundingAt(sustained, 0.1, 0, original)
  check(changed !== original && changed[0].hand === 'L', 'hand reassignment refreshes lighting')
  sustained[0].notes[0].trackIndex = 2
  check(notesSoundingAt(sustained, 0.1, 0, changed) !== changed, 'track change refreshes lighting')
  const rest = notesSoundingAt(sustained, 1)
  check(!rest.length && notesSoundingAt(sustained, 2, 0, rest) === rest, 'rest keeps keyboard snapshot')

  // the reported case: a chord whose notes start a moment after the first
  for (const gap of [0, 0.01, 0.02, 0.021, 0.025, 0.029]) {
    const chord = [note(60, 1), note(64, 1 + gap / 2), note(67, 1 + gap)]
    const steps = buildSteps(song(chord), shown)
    check(steps.length === 1 && steps[0].notes.length === 3, `${gap * 1000} ms apart is one step`)
    check(lit(chord, steps[0].time).length === 3, `${gap * 1000} ms apart lights all three, got ${lit(chord, steps[0].time)}`)
  }

  // awkward start times: the two agree whatever the rounding does
  let bad = 0
  for (let t = 0.1; t < 40; t += 0.137) {
    for (let gap = 0.001; gap <= 0.031; gap += 0.001) {
      const pair = [note(60, t), note(67, t + gap)]
      const first = buildSteps(song(pair), shown)[0]
      if (first.notes.length !== lit(pair, first.time).length) bad++
    }
  }
  check(bad === 0, `steps and keys agree, ${bad} misses`)

  // further apart is the next step, and doesn't light early
  const apart = [note(60, 1), note(64, 1.05)]
  check(buildSteps(song(apart), shown).length === 2, '50 ms apart is two steps')
  check(lit(apart, 1).length === 1, '50 ms apart lights only the first')

  // very short notes still light on their own step
  check(lit([note(60, 1, 0.01), note(64, 1.02, 0.01)], 1).length === 2, 'short notes light on their step')

  // a note that has ended stays dark; one still held stays lit
  check(lit([note(60, 0, 1)], 1).length === 0, 'ended note is dark')
  check(lit([note(60, 0, 1)], 0.99).length === 0, 'note in its last moment is dark')
  check(lit([note(60, 0, 1)], 0.5).length === 1, 'held note is lit')

  const dense = [note(48, 0, 10), ...Array.from({ length: 500 }, (_, i) => note(60, i / 100, 0.005))]
  check(lit(dense, 8).join() === '48', 'a long-held note survives the indexed search through earlier short notes')
  check(lit(dense, 11).length === 0, 'an indexed lookup after the last release is empty')
  check(lit([note(64, 3), note(60, 1)], 1).join() === '60', 'an unsorted track still finds its sounding note')

  console.log(`stepThrough lights: ${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

export function runStepNavigationTest(): number {
  const notes = [
    { time: 1, midi: 60, velocity: 0.8, duration: 0.5 },
    { time: 1.5, midi: 62, velocity: 0.8, duration: 0.5 },
    { time: 6, midi: 64, velocity: 0.8, duration: 0.5 },
  ]
  const midi = { tracks: [{ index: 0, channel: 0, notes }] } as any
  const tracks = [{ index: 0, color: '#123456', visible: true, muted: false, solo: false }] as any
  const bars = [0, 2, 4, 6, 8]
  const steps = buildSteps(midi, tracks)
  const cases = [
    targetStep(steps, bars, 6, -1, true)?.time === 1,
    targetStep(steps, bars, 5, -1, true)?.time === 1,
    targetStep(steps, bars, 1.7, -1, true)?.time === 1,
    targetStep(steps, bars, 1, 1, true)?.time === 6,
    targetStep(steps, bars, 6, 1, true) === null,
  ]
  const store = useStore.getState()
  try {
    useStore.setState({ midi, tracks, currentTime: 0, barStarts: bars, playbackState: 'paused' })
    cases.push(stepEvents(1) && useStore.getState().currentTime === 1)
    useStore.setState({ currentTime: 0, tracks: [{ ...tracks[0], muted: true, practicePart: false }] })
    cases.push(!stepEvents(1))
    useStore.setState({ tracks: [{ ...tracks[0], muted: true, practicePart: true }] })
    cases.push(stepEvents(1) && useStore.getState().currentTime === 1)
    NES.editMidi = midi
    NES.dirty = true
    useStore.setState({ currentTime: 0 })
    cases.push(stepEvents(1) && useStore.getState().currentTime === 1)
    notes[0].time = 0.5
    NES.needsFlatRebuild = true
    NES.needsFlatRebuild = false
    useStore.setState({ currentTime: 0 })
    cases.push(stepEvents(1) && useStore.getState().currentTime === 0.5)
  } finally {
    NES.reset()
    useStore.setState(store)
  }
  const failed = cases.filter((passed, i) => {
    if (!passed) console.error('Step navigation case failed:', i + 1)
    return !passed
  }).length
  console.log(`step navigation: ${cases.length - failed} passed, ${failed} failed`)
  return failed
}
