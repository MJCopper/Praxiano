import { practiceGuide } from './guidePlayer'
import { effectiveRangeMode, outside, planOctaves, useRangeCue } from './rangePlan'
import { CHORD_GRACE_SEC } from '../utils/midiParser'
import { pianoClock } from '../piano/pianoClock'
import { tempoRatio, matchPlayer, takeRunning, performanceChanged, playerLedPractice } from '../piano/mode'
import { useWaiting } from './waitState'
export { useWaiting }
import { recordMatch } from '../utils/frameDiagnostics'
import { acoustic } from './acoustic'
import { useTrills } from './trills'
import { matchKeyLight, onPlayedKey } from '../piano/noteLifecycle'
import { duringPracticeStepMove, isPracticeStepMove } from './stepMotion'
import { useComputerPiano } from '../store/computerPiano'
import { practiceRange } from '../utils/keyView'
import { create } from 'zustand'
import { useStore } from '../store'
import { useMidiSettings } from '../store/midiSettings'
import { outputLatencySec } from '../audio/engine'
import { barOf } from '../utils/debugTimestamp'
import { usePractice, practisedHand } from './practiceMode'
import { Matcher, type Expected, type Outcome } from './matcher'
import type { TakeEnd } from './take'
import { reviewing } from './reviewState'
import { shownFinger, useFingerHints } from './fingerHints'
import { practiceNoteColor, isHomogeneousHandTrack, practicePartHand } from '../utils/handColors'
import { beyondReach, foldToKeyboard, type Reach } from './keyboardReach'

// ── Praxiano listens (practice stage 2) ─────────────────────────────────────────
// While practice mode plays, every key you press is placed in the song (where
// the music you were hearing had got to) and paired with your part by the
// Matcher: right, missed or extra, per hand and per bar. Nothing of it shows
// to the player yet: the Dev Tools' listening panel reads it, and the waiting
// (stage 3) and the review (stage 5) are built on it.

// How far from its place a note may be played and still count as that note,
// in real time (the song's seconds stretch with the tempo you practise at)
export const MATCH_WINDOW_SEC = 0.25

// ── The song's clock, between the screen's updates ───────────────────────────
let lastObservation = 0
const ratio = () => { const s = useStore.getState(); return tempoRatio(s.bpm, s.originalBpm) }

/** The place in the song you were hearing at `perf` (performance.now()):
 *  the clock, less the time the sound takes to reach you */
export function heardSongTime(perf: number = performance.now()): number {
  return pianoClock.heard(useStore.getState(), perf, outputLatencySec())
}

// ── What you're meant to play right now: your hand(s) of the piano ───────────
export function expectedNotes(song = useStore.getState().midi): Expected[] {
  const s = useStore.getState()
  if (!song) return []
  const hand = practisedHand()
  const shift = s.detectedKey?.transpose ?? 0
  const out: Expected[] = []
  for (const ts of s.tracks) {
    if (!ts.practicePart || !ts.practiceHand) continue
    if (hand !== 'B' && ts.practiceHand !== hand) continue
    const tr = song.tracks.find(t => t.index === ts.index)
    const oneHand = isHomogeneousHandTrack(tr?.notes ?? [])
    for (const n of tr?.notes ?? []) {
      const f = shownFinger(n as { finger?: number; fingerHint?: number })   // your fingering, or a suggestion when they're on (the key lights)
      out.push({ midi: n.midi + shift, velocity: n.velocity, time: n.time, hand: ts.practiceHand, bar: barOf(n.time, s.barStarts) ?? 1, dur: n.duration, track: ts.index, noteHand: practicePartHand(ts.practiceHand, n, oneHand), ...(f ? { finger: f.finger, suggestedFinger: f.suggested } : {}) })
    }
  }
  return out
}

// ── What the Dev Tools' panel reads ──────────────────────────────────────────
interface ListenState {
  listening: boolean
  recent: Outcome[]          // newest first
  reach: Reach | null        // your part against your keyboard's keys (null: its keys aren't known)
}
export const useListen = create<ListenState>(() => ({ listening: false, recent: [], reach: null }))

export function takingKeys() {
  return takeRunning(usePractice.getState(), useStore.getState().playbackState === 'playing',
    useWaiting.getState().holding, reviewing())
}

export function movePracticePlayhead(time: number) {
  const state = useStore.getState()
  if (state.currentTime === time && state.playbackState === 'paused') return
  duringPracticeStepMove(() => useStore.setState({ currentTime: time, playbackState: 'paused' }))
}

let matcher: Matcher | null = null
let rangeChanged = false
let lastRange = ''   // the keyboard's reach the listening was built for (see below)

// Someone else following the song (the virtual pianist) hears of every jump
// and fresh start here
const _jumpListeners = new Set<(t: number, keepWaiting: boolean) => void>()
export function onSongJump(fn: (t: number, keepWaiting: boolean) => void): () => void { _jumpListeners.add(fn); return () => { _jumpListeners.delete(fn) } }
const jumpTo = (t: number, keepWaiting = false) => { for (const fn of _jumpListeners) fn(t, keepWaiting) }
const RECENT = 14

// ── Takes (practice stage 4): each fresh start begins one, each jump, the loop
// going round, the song's end or leaving ends it; practice/session.ts keeps them ──
export type TakeEvent = { type: 'start'; at: number } | { type: 'outcome'; o: Outcome } | { type: 'end'; why: TakeEnd }
const _takeListeners = new Set<(e: TakeEvent) => void>()
export function onTake(fn: (e: TakeEvent) => void): () => void { _takeListeners.add(fn); return () => { _takeListeners.delete(fn) } }
const emit = (e: TakeEvent) => { for (const fn of _takeListeners) fn(e) }
export function finishPracticeSteps(why: 'end' | 'loop' = 'end'): void { emit({ type: 'end', why }) }
let win = MATCH_WINDOW_SEC

// A completed chord can synchronously advance Wait while its outcome is
// being published. Refresh each guide once, using the final step.
const guides = new Set<() => void>()
let publishing = 0
export function refreshGuide(fn: () => void) {
  if (publishing) guides.add(fn)
  else fn()
}
function publish(outs: Outcome[]) {
  publishing++
  try { publishOutcomes(outs) }
  finally {
    if (!--publishing) {
      for (const fn of guides) fn()
      guides.clear()
    }
  }
}
function publishOutcomes(outs: Outcome[]) {
  if (!matcher || !outs.length) return
  for (const o of outs) emit({ type: 'outcome', o })
  const recent: Outcome[] = []
  for (let i = outs.length - 1; i >= 0 && recent.length < RECENT; i--) recent.push(outs[i])
  const previous = useListen.getState().recent
  for (let i = 0; i < previous.length && recent.length < RECENT; i++) recent.push(previous[i])
  useListen.setState({ recent })
}

function fitExpectedNotes(notes: Expected[], range = listeningRange(), mode = useRangeCue.getState().cue?.mode): Expected[] {
  return range && mode === 'fold'
    ? foldToKeyboard(notes, range)
    : notes
}

/** A fresh start on your part: what lies before the playhead isn't counted */
export function rebuildListening(keepWaiting = false): void {
  practiceGuide.stop()
  const s = useStore.getState()
  if (matcher) emit({ type: 'end', why: usePractice.getState().active ? 'change' : 'leave' })
  rangeChanged = false
  lastRange = rangeKey()
  if (!matchPlayer(usePractice.getState()) || !s.midi) { matcher = null; useRangeCue.setState({ cue: null }); useListen.setState({ listening: false, recent: [], reach: null }); return }
  win = MATCH_WINDOW_SEC * ratio()
  const range = listeningRange()
  let exp = expectedNotes()
  // what lies beyond your keys is counted on the notes as written, before Octave in moved them
  const reach = range ? beyondReach(s.midi._unmoved ? expectedNotes(s.midi._unmoved) : exp, range) : null
  const mode = effectiveRangeMode(s.rangeMode, playerLedPractice(usePractice.getState()))
  const enabled = !acoustic()
  if (enabled) exp = fitExpectedNotes(exp, range, mode)
  matcher = new Matcher(exp, win, t => barOf(t, useStore.getState().barStarts) ?? 1)
  const now = s.currentTime
  matcher.skip(e => e.time < now - 1e-6)
  const lanes = range && enabled && (mode === 'auto' || mode === 'guided')
    ? planOctaves(matcher.expected, range, CHORD_GRACE_SEC, mode === 'guided') : undefined
  if (range) matcher.skip(e => outside(e, range), true)
  useRangeCue.setState({ cue: range && enabled ? { mode, base: range, octave: 0, previous: 0, lanes } : null })
  lastObservation = performance.now()
  useListen.setState({ listening: true, recent: [], reach })
  emit({ type: 'start', at: now })
  jumpTo(now, keepWaiting)
}

/** Play after a pause: a fresh take from where the song is */
export function freshTake(): void {
  if (!matcher) return
  const t = useStore.getState().currentTime
  matcher.restartAt(t)
  useListen.setState({ recent: [] })
  emit({ type: 'start', at: t })
}

const waitHitListeners = new Set<(time: number) => void>()
export function onWaitHit(listener: (time: number) => void): () => void {
  waitHitListeners.add(listener)
  return () => { waitHitListeners.delete(listener) }
}

// ── Wiring ───────────────────────────────────────────────────────────────────
onPlayedKey(k => {
  if (!acoustic()) matchKey(k)
})
export function microphoneStrike(note:number) {
  const wait=useWaiting.getState()
  if (!acoustic() || !wait.holding || !matcher ||
      !wait.step.some(i=>!matcher!.isDone(i)&&matcher!.expected[i].midi===note))return
  matchKey({note,on:true,vel:80,at:performance.now()})
}
// Outcomes escape into the session log, but the temporary array does not.
// Borrow a separate array for nested input from a synchronous listener.
const outcomePool: Outcome[][] = []
function matchKey(k:{on:boolean;note:number;vel:number;at:number}) {
  if (!k.on || !matcher || !takingKeys()) return
  if (!acoustic() && useStore.getState().audioEngine === 'external' && !useMidiSettings.getState().externalConnected) return
  const wait = useWaiting.getState()
  practiceGuide.silence(k.note)
  const played = { midi: k.note, time: wait.at ?? heardSongTime(k.at), vel: k.vel }
  const measure = useStore.getState().showFrameStats
  const start = measure ? performance.now() : 0
  const outcomes = outcomePool.pop() ?? []
  try {
    if (wait.holding) matcher.playStepNotes(played, wait.step, outcomes)
    else outcomes.push(matcher.play(played))
    if (measure) recordMatch(performance.now() - start)
    const trills=useTrills.getState()
    if (matcher.tolerateTrill(outcomes[0],k.at,trills.song===useStore.getState().songKey ? trills.bars : [])) return
    const hit = outcomes[0]
    if (hit?.kind === 'hit') {
      const color = practiceNoteColor(hit.exp)
      matchKeyLight(k.note, color, hit.exp.time, k.vel)
    }
    if (wait.holding) {
      for (const outcome of outcomes) {
        if (outcome.kind === 'hit') for (const listener of waitHitListeners) listener(outcome.exp.time)
      }
    }
    publish(outcomes)
  } finally {
    outcomes.length = 0
    outcomePool.push(outcomes)
  }
}

useStore.subscribe((s, prev) => {
  if (s.currentTime !== prev.currentTime || s.playbackState !== prev.playbackState) {
    const t = s.currentTime
    const now = performance.now()
    const before = prev.currentTime
    const expectedNow = before + (now - lastObservation) / 1000 * ratio()
    lastObservation = now
    // a jump: a seek, or the loop going round
    const jumped = !isPracticeStepMove() && (s.playbackState === 'playing' && prev.playbackState === 'playing'
      ? t < before - 0.05 || t > expectedNow + 0.5
      : t !== before)  // paused or stopped: a user move is a seek
    if (jumped || s.playbackState !== prev.playbackState) pianoClock.sync(s, now)
    if (jumped) jumpTo(t)
    // Review moves the same playhead but must leave the live matcher untouched.
    const scoring = !reviewing()
    if (scoring && matcher && jumped) {
      // why the take ends: the song's end, the loop going round, or a jump
      const loopAt = s.loopRegionActive ? (s.loopStart ?? 0) : null
      const why: TakeEnd = s.playbackState === 'stopped' && !!s.midi && t >= s.midi.duration - 0.01 ? 'end'
        : loopAt !== null && Math.abs(t - loopAt) < 0.05 && before > t ? 'loop' : 'jump'
      // played to the end (of the song or the loop): what's behind it is missed
      if (why !== 'jump') { const missed = matcher.advance(why === 'end' ? t + win : before + win); if (missed.length) publish(missed) }
      emit({ type: 'end', why })
      matcher.restartAt(t); useListen.setState({ recent: [] })
      emit({ type: 'start', at: t })
    }
    if (scoring && matcher && s.playbackState === 'playing') { const missed = matcher.advance(heardSongTime()); if (missed.length) publish(missed) }
  }
  // another tempo (you, or Speed up gradually): the same take goes on, with the
  // window stretched to the new tempo
  if ((s.bpm !== prev.bpm || s.originalBpm !== prev.originalBpm) && matcher) { win = MATCH_WINDOW_SEC * ratio(); matcher.setWindow(win) }
  const deferred = rangeChanged && prev.playbackState === 'playing' && s.playbackState !== 'playing'
  if (deferred) rangeChanged = false
  const practice = usePractice.getState()
  if (!practice.active) return
  // A single store update can replace the song, range and input octave together.
  // Rebuild once. A new score takes precedence over preserving the old cue.
  if (s.midi !== prev.midi || s.barStarts !== prev.barStarts
    || (s.detectedKey?.transpose ?? 0) !== (prev.detectedKey?.transpose ?? 0)
    || (s.tracks !== prev.tracks && (s.tracks.length !== prev.tracks.length ||
      s.tracks.some((t, i) => t.practiceHand !== prev.tracks[i]?.practiceHand)))) {
    rebuildListening()
  } else if (s.rangeMode !== prev.rangeMode ||
    (s.practiceAutoLeftHand !== prev.practiceAutoLeftHand && playerLedPractice(practice)) ||
    ((s.keyboardSize !== prev.keyboardSize || s.keyboardOctave !== prev.keyboardOctave) && rangeKey() !== lastRange)) {
    rebuildListening(true)
  } else if (deferred && rangeKey() !== lastRange) rebuildListening()
})

// suggested fingering worked out again (switched on, another hand size, a finger
// you set): the notes you're asked for take the new numbers in place, so a
// keyboard that lights per finger shows them at once, without a fresh take
useFingerHints.subscribe(() => {
  if (!matcher) return
  const fresh = new Map(fitExpectedNotes(expectedNotes()).map(e => [`${e.midi}|${e.time}|${e.hand}|${e.track}`, e]))
  for (const e of matcher.expected as Expected[]) {
    const note = fresh.get(`${e.midi}|${e.time}|${e.hand}|${e.track}`)
    e.finger = note?.finger
    e.suggestedFinger = note?.suggestedFinger
  }
})

usePractice.subscribe((p, prev) => {
  if (performanceChanged(p, prev)) rebuildListening(p.active && prev.active)
})

// The keyboard you play on: plugged in, another one chosen, or its keys measured
// while practising. Its reach is looked at again at once, so the song never
// waits for a key it doesn't have. Octave in switched: the same.
function listeningRange() {
  if(acoustic())return {low:21,high:108}
  return practiceRange(useStore.getState())
}
function rangeKey(): string {
  const r = listeningRange()
  return r ? `${r.low}-${r.high}` : ''
}
useComputerPiano.subscribe(() => {
  if (usePractice.getState().active) rebuildListening(true)
})
// While the song plays (two keyboards, the other one played) it waits for the
// next stop, so a run isn't cut short; the song waiting on you counts as stopped.
useMidiSettings.subscribe((s, prev) => {
  if (s.activeDevice === prev.activeDevice && s.devices === prev.devices &&
      s.keyRanges === prev.keyRanges && s.simRanges === prev.simRanges) return
  const range = rangeKey()
  if (range === lastRange) return
  if (!usePractice.getState().active) { lastRange = range; return }
  if (useStore.getState().playbackState === 'playing') { rangeChanged = true; return }
  rebuildListening(true)
})
/** For tests and the Dev Tools: the matcher in use */
export const currentMatcher = () => matcher
