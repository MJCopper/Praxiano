import { prepareLights, practiceLights, chordToPlay, litColour } from './practiceLights'
import { CHORD_GRACE_SEC } from '../utils/midiParser'
import { useStore } from '../store'
import { HAND_LH_CSS, HAND_RH_CSS } from '../utils/handColors'
import type { Expected } from './matcher'

// practiceLights.ts wires itself to the store on import, which is harmless
// headless (nothing plays, nothing lights).

export function runPracticeLightsTest(): number {
  console.group('[practice lights] self-check')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }
  const e = (midi: number, time: number, dur: number, hand: 'L' | 'R' = 'R', finger?: number): Expected =>
    ({ midi, time, dur, hand, bar: 1, ...(finger ? { finger } : {}) })
  // C (with finger 1), then E, then C again straight after; a left-hand G under the first C
  const notes = [e(48, 1.0, 1.0, 'L'), e(60, 1.0, 0.5, 'R', 1), e(64, 1.5, 0.5), e(60, 2.0, 0.5)]
  const p = prepareLights(notes)
  const none = () => false
  const at = (t: number, o: Partial<Parameters<typeof practiceLights>[2]> = {}) =>
    [...practiceLights(p, t, { playing: true, holdAt: null, ahead: 0.25, gap: 0.08, done: none, ...o }).keys()].sort((a, b) => a - b).join()

  // ── as the song plays ──
  check(at(0.7) === '', 'nothing lit long before')
  check(at(0.8) === '48,60', 'a moment early: both hands of the first chord')
  check(at(1.2) === '48,60', 'lit while they sound')
  check(at(1.3) === '48,60,64', 'E lights a moment early, while the C still sounds')
  check(at(1.55) === '48,64', 'the C goes dark when it ends')
  check(at(1.76) === '48,60,64', 'C played again lights a moment early')
  check(at(1.66) === '48,64', 'and stays dark until then')
  {
    // a C held right up to the next C: dark for a moment before it's struck again
    const q = prepareLights([e(60, 1.0, 1.0), e(60, 2.0, 0.5)])
    const lit = (t: number) => practiceLights(q, t, { playing: true, holdAt: null, ahead: 0.25, gap: 0.08, done: none }).has(60)
    check(lit(1.6) && !lit(1.7) && lit(1.76), 'a repeated key goes dark, then lights again')
  }
  {
    const q = prepareLights([e(48, 1, 100, 'L'), e(60, 99, 0.1), e(65, 105, 0.1), e(70, 110, 100)])
    const options = { playing: true, holdAt: null, ahead: 0.25, gap: 0.08, done: none }
    check([...practiceLights(q, 98.8, options).keys()].join() === '48,60',
      'an early note is included while it is still held')
    check([...practiceLights(q, 104.8, options).keys()].join() === '65',
      'released notes stay dark even when a later note also has a long duration')
    check(chordToPlay(q, 104.8, options).join() === '65', 'held chord lookup skips notes that have ended')
  }
  const fingers = practiceLights(p, 1.0, { playing: true, holdAt: null, ahead: 0.25, gap: 0.08, done: none })
  check(fingers.get(60)?.finger === 1 && fingers.get(60)?.hand === 'R' && fingers.get(48)?.hand === 'L' && fingers.get(48)?.finger === undefined, 'the hand and, when known, the finger')

  // ── while the song waits ──
  check(at(1.5, { playing: false, holdAt: 1.0 }) === '48,60', 'waiting: the keys it waits for')
  check(at(1.5, { playing: false, holdAt: 1.0, done: i => i === 1 }) === '48', 'a key you played goes dark; the rest stay lit')
  check(at(1.5, { playing: false, holdAt: 1.5 }) === '64', 'the next step on its own')

  {
    const overlapping = prepareLights([e(60, 1, 1), e(64, 1.02, 1), e(67, 1.04, 1)])
    const step = (holdAt: number) => [...practiceLights(overlapping, holdAt, {
      playing: false, holdAt, ahead: 0, gap: 0, done: none,
    }).keys()].join()
    check(step(1) === '60,64', 'preparing a chord does not chain nearby attacks')
    check(step(1.02) === '64,67', 'seeking inside a chord uses the new grace window')
  }

  // ── stopped or paused ──
  check(at(0, { playing: false }) === '48,60', 'stopped before the song: the first notes you play')
  check(at(1.2, { playing: false }) === '64', 'paused between notes: the next ones')
  check(at(0, { playing: false, done: i => i <= 1 }) === '64', 'notes out of reach are passed over')
  check(at(3, { playing: false }) === '', 'past the end: nothing')

  // ── the chord to play (the footer) ──
  {
    // a held C under E then G: C and G when the G comes (the E has ended)
    const q = prepareLights([e(48, 1.0, 2.0, 'L'), e(64, 1.0, 0.5), e(67, 1.5, 0.5), e(65, 3.5, 0.5)])
    const to = (t: number, o: Partial<{ playing: boolean; holdAt: number | null }> = {}) =>
      chordToPlay(q, t, { playing: true, holdAt: null, ahead: 0.25, ...o }).join()
    check(to(0, { playing: false }) === '48,64', 'stopped: the first chord')
    check(to(1.3) === '48,67', 'a moment early: the next step with the held note under it (the E has ended)')
    check(to(1.1) === '48,64', 'playing: the step now')
    check(to(2.0, { playing: false, holdAt: 1.5 }) === '48,67', 'waiting: the waited-for step, with what still sounds')
    check(to(3.4) === '65', 'a note on its own')
    check(chordToPlay(prepareLights([]), 1, { playing: true, holdAt: null, ahead: 0.25 }).length === 0, 'nothing to play')
  }

  // Compare a full scan with the rolling cache through repeats, seeks and loops.
  {
    const events = [e(48, 0, 20), ...Array.from({ length: 320 }, (_, i) =>
      e(48 + i % 13, Math.floor(i / 2) * .025, i % 7 === 0 ? .8 : .05))]
    const q = prepareLights(events)
    const lookup = (at: number) => chordToPlay(q, at, { playing: true, holdAt: at, ahead: .25 })
    const times = [...events.map(n => n.time), 22, 1.03, 3.75, .1, 0, 19.98, 19.97, 21]
    const initial = lookup(0)
    const saved = initial.join()
    check(times.every(at => {
      const pitches = new Set(events.filter(n => n.time <= at + CHORD_GRACE_SEC + 1e-9 &&
        n.time + Math.max(.05, n.dur ?? 0) > at + .02).map(n => n.midi))
      return lookup(at).join() === [...pitches].sort((a, b) => a - b).join()
    }), 'chords match full scan through long sustains, folded pitches, grace windows and seeks')
    check(initial.join() === saved, 'previously published chord stays unchanged')
    check(lookup(1) === lookup(1), 'repeated Wait refresh reuses the same chord')
  }

  // Exercise the playback cursor independently of Wait's explicit hold time.
  {
    const events = Array.from({ length: 64 }, (_, i) => e(80 - i % 24, Math.floor(i / 16), .5))
    const q = prepareLights(events)
    const play = (time: number) => chordToPlay(q, time, { playing: true, holdAt: null, ahead: .25 })
    const expected = (step: number) => events.filter(n => n.time === step).map(n => n.midi).sort((a,b) => a-b).join()
    check(play(-1).join() === expected(0), 'preview before first attack')
    check(play(2.75).join() === expected(3), 'seek over dense chords to the last attack')
    check(play(.75).join() === expected(1), 'loop back from the end with simultaneous attacks')
    check(play(.749999).join() === expected(0), 'rewind to the exclusive attack boundary')
    check(play(1.75).join() === expected(2), 'ascending pitch order after a forward skip')
  }

  // the lit keys take their note's colour on the piano roll: a split hand track
  // in its hand's colour, a mixed track in the hand practice mode asks for
  {
    const before = useStore.getState()
    const n = (hand: 'L' | 'R') => ({ midi: 60, time: 0, duration: 1, velocity: 1, hand })
    useStore.setState({
      midi: { ...(before.midi ?? {}), tracks: [{ index: 0, notes: [n('R'), n('R')] }, { index: 1, notes: [n('L'), n('R')] }] } as any,
      tracks: [{ index: 0, color: '#111111' }, { index: 1, color: '#222222' }] as any,
      noteEditorActive: false,
    })
    check(litColour({ hand: 'R', track: 0, noteHand: 'R' }) === HAND_RH_CSS, 'a right-hand track: the right hand colour, as on the roll')
    check(litColour({ hand: 'L', track: 1, noteHand: 'R' }) === HAND_RH_CSS, "a mixed track: each note's own hand, as on the roll")
    check(litColour({ hand: 'L', track: 1 }) === HAND_LH_CSS, "no hand of its own: the part's")
    useStore.setState({ midi: before.midi, tracks: before.tracks, noteEditorActive: before.noteEditorActive })
  }

  console.log(`${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}
