import { continuousOctave, rangeBacking, useRangeCue } from './rangePlan'
import { guideAudio, tempoRatio, pianoMode } from '../piano/mode'
import {useMentor,followRate} from './mentor'
import { acoustic,useMic } from './acoustic'
import { useMidiSettings } from '../store/midiSettings'
import { sameSongSwap } from './handsApart'
import { cancelCountIn } from '../utils/countInRunner'
import { useStore } from '../store'
import { CHORD_GRACE_SEC } from '../utils/midiParser'
import { automaticLeftAvailable, automaticLeftOn, usePractice } from './practiceMode'
import { practiceGuide } from './guidePlayer'
import { heardSongTime, currentMatcher, finishPracticeSteps, freshTake, movePracticePlayhead, onSongJump, onWaitHit, useListen, useWaiting } from './listen'
import { StepWaiter, type Matcher } from './matcher'
import { reviewing, useReview } from './reviewState'
import { LeftAccompaniment, leftAccompanimentEvents } from './leftAccompaniment'
import { playPracticeAccompaniment } from '../hooks/useAudioEngine'

export function waitingOn(): boolean {
  const p = usePractice.getState()
  return p.active && pianoMode(!!useStore.getState().midi, p, reviewing()).clock === 'player'
}

let rewindingLoop = false
let waiter: StepWaiter | null = null
let waiterMatcher: Matcher | null = null
let accompaniment: LeftAccompaniment | null = null
let preparedLeft: {
  song: NonNullable<ReturnType<typeof useStore.getState>['midi']>
  tracks: ReturnType<typeof useStore.getState>['tracks']
  transpose: number
  matcher: Matcher | null
  hand: string
  events: ReturnType<typeof leftAccompanimentEvents>
} | null = null

let previousHit:{time:number;ms:number}|undefined
let measured=1
function stopAccompaniment() {
  previousHit=undefined
  measured=1
  accompaniment?.stop()
  accompaniment = null
}

const accompanimentSpeed = (s: ReturnType<typeof useStore.getState>) =>
  tempoRatio(s.bpm, s.originalBpm)

function accompany(time: number, state: ReturnType<typeof useStore.getState>) {
  if(acoustic()&&!useMic.getState().headphones)return
  const hand = usePractice.getState().guidedHand === 'L' && automaticLeftAvailable() ? 'R' : 'L'
  const mode = useRangeCue.getState().cue?.mode
  if (!state.midi || (hand === 'L' && !automaticLeftOn() && (!mode || mode === 'skip' || mode === 'fold'))) return
  if (!accompaniment) {
    const song = state.midi
    const transpose = state.detectedKey?.transpose ?? 0
    if (!preparedLeft || preparedLeft.matcher !== waiterMatcher || preparedLeft.song !== song || preparedLeft.tracks !== state.tracks || preparedLeft.transpose !== transpose || preparedLeft.hand !== hand) {
      const backing = new Set(state.tracks.filter(t => t.practicePart && t.practiceHand === hand).map(t => t.index))
      const tracks = hand === 'R' || automaticLeftOn() ? song.tracks.filter(t => backing.has(t.index)) : []
      tracks.push(...rangeBacking(song.tracks, waiterMatcher?.expected ?? [], useRangeCue.getState().cue, transpose))
      preparedLeft = { song, hand, matcher: waiterMatcher, tracks: state.tracks, transpose, events: leftAccompanimentEvents(tracks, transpose, song.duration) }
    }
    if (!preparedLeft.events.length) return
    accompaniment = new LeftAccompaniment(preparedLeft.events, playPracticeAccompaniment)
    if (time > state.currentTime) accompaniment.holdAt(state.currentTime, accompanimentSpeed(state))
  }
  accompaniment.holdAt(time, useMentor.getState().follow&&previousHit?measured:accompanimentSpeed(state))
}

/** Arm a player-driven step session, with optional left-hand accompaniment. */
export function startWaiting(): boolean {
  if (!waitingOn()) return false
  const state = useStore.getState()
  if (!acoustic() && state.audioEngine === 'external' && !useMidiSettings.getState().externalConnected) return true
  const matcher = currentMatcher()
  if (!state.midi || !matcher || !usePractice.getState().songReady) return true
  const start = state.loopRegionActive ? state.loopStart ?? 0 : 0
  const end = state.loopRegionActive ? state.loopEnd ?? state.midi.duration : state.midi.duration
  if (state.currentTime >= end) useStore.setState({ currentTime: start, playbackState: 'paused' })
  stopAccompaniment()
  waiterMatcher = matcher
  waiter = new StepWaiter(matcher, 0, CHORD_GRACE_SEC)
  waiter.reset(Math.max(start, useStore.getState().currentTime))
  showNextStep(true)
  return true
}

function showNextStep(resuming = false) {
  if (!waiter) return
  const state = useStore.getState()
  const end = state.loopRegionActive ? state.loopEnd ?? Infinity : Infinity
  const next = waiter.check(end)
  if (next && next.time < end) {
    const cue = useRangeCue.getState().cue
    const octave = waiterMatcher?.expected[next.idx[0]]?.octave ?? 0
    if (cue && (cue.mode === 'guided' || cue.mode === 'auto')) {
      const following = waiter.followingOctave(end)
      const upcoming = following === octave ? undefined : following
      const previous = resuming && cue.octave === octave ? cue.previous : cue.octave
      if (cue.octave !== octave || cue.previous !== previous || cue.upcoming !== upcoming) {
        useRangeCue.setState({ cue: { ...cue, previous, octave, upcoming } })
      }
    }
    // Position the roll exactly at the next attack, without creating a seek.
    movePracticePlayhead(next.time)
    useWaiting.setState({ holding: true, at: next.time, step: next.idx })
    accompany(next.time, state)
    return
  }

  if (state.loopRegionActive && useWaiting.getState().holding) {
    const start = state.loopStart ?? 0
    const previousWaiter = waiter, previousMatcher = waiterMatcher
    finishPracticeSteps('loop')
    pauseWaiting()
    if (state.currentTime === start) freshTake()
    else {
      rewindingLoop = true
      try { useStore.setState({ currentTime: start, playbackState: 'paused' }) }
      finally { rewindingLoop = false }
    }
    const matcher = currentMatcher()
    if (matcher) {
      const loop = matcher === previousMatcher ? previousWaiter : new StepWaiter(matcher, 0, CHORD_GRACE_SEC)
      loop.reset(start)
      const first = loop.check(end)
      if (first && first.time < end) {
        waiterMatcher = matcher
        waiter = loop
        showNextStep()
        return
      }
    }
  }

  const mode = useRangeCue.getState().cue?.mode
  if (!accompaniment && (mode === 'accompany' || mode === 'auto' || mode === 'guided')) {
    accompany(state.currentTime, state)
  }
  // Keep the live synth voice alive until the player releases the last key.
  const finish = Math.min(end, state.midi?.duration ?? state.currentTime)
  movePracticePlayhead(finish)
  const release = state.loopRegionActive ? finish : preparedLeft?.events.at(-1)?.time ?? finish
  endHold(false, { time: Math.max(finish, release), speed: accompanimentSpeed(state) })
  finishPracticeSteps()
}

// Pause and loop rewinds keep the current keyboard position. A full stop,
// mode change or seek restores the calibrated range.
export function pauseWaiting() {
  endHold(false, undefined, true)
}

export function endHold(playOn: boolean, tail?: { time: number; speed: number }, keepPosition = false) {
  if (tail && accompaniment) accompaniment.holdAt(tail.time, tail.speed, stopAccompaniment)
  else stopAccompaniment()
  waiter = null
  waiterMatcher = null
  const cue = useRangeCue.getState().cue
  if (!keepPosition && cue && (cue.octave || cue.previous || cue.upcoming !== undefined)) {
    useRangeCue.setState({ cue: { ...cue, octave: 0, previous: 0, upcoming: undefined } })
  }
  if (!useWaiting.getState().holding) return
  useWaiting.setState({ holding: false, at: null, step: [] })
  if (playOn && !waitingOn()) useStore.setState({ playbackState: 'playing' })
}

onWaitHit(time => {
  // Once a chord's first correct pitch arrives, stop asking for the shift.
  const cue = useRangeCue.getState().cue
  if (cue?.mode === 'guided' && cue.previous !== cue.octave) {
    useRangeCue.setState({ cue: { ...cue, previous: cue.octave } })
  }
  if(useMentor.getState().follow){
    const ms=performance.now()
    if(!previousHit)measured=accompanimentSpeed(useStore.getState())
    else if(time>previousHit.time+.04)measured=followRate(measured,time-previousHit.time,(ms-previousHit.ms)/1000)
    if(!previousHit||time>previousHit.time+.04)previousHit={time,ms}
  }
  accompaniment?.strikeAt(time)
})

useListen.subscribe(() => {
  const wait = useWaiting.getState()
  const matcher = currentMatcher()
  if (wait.holding && matcher && matcher === waiterMatcher && wait.step.every(i => matcher.isDone(i))) showNextStep()
})

onSongJump((_time, keepWaiting) => {
  const wasHolding = useWaiting.getState().holding
  if (rewindingLoop) return
  endHold(false)
  if (wasHolding && keepWaiting) startWaiting()
})
// Entry, song selection and accepting a trial need to finish configuring Practice first.
export function queueAutoStartWait(song = useStore.getState().midi) {
  if (!song || !useStore.getState().practiceAutoStartWait) return
  queueMicrotask(() => {
    const current = useStore.getState()
    if ((current.midi === song || sameSongSwap(current.midi, song)) && current.practiceAutoStartWait &&
        usePractice.getState().songReady && !useWaiting.getState().holding) startWaiting()
  })
}

usePractice.subscribe((p, prev) => {
  if (p.active && p.songReady && (!prev.active || !prev.songReady)) queueAutoStartWait()
  if (p.way !== prev.way || p.waitOn !== prev.waitOn || p.active !== prev.active) {
    if (!waitingOn()) endHold(false)
    else {
      const { countIn, playbackState } = useStore.getState()
      if (countIn) cancelCountIn()
      if (countIn || playbackState === 'playing') startWaiting()
    }
  }
})

useStore.subscribe((state, previous) => {
  if (state.audioEngine !== previous.audioEngine || state.playbackState === 'stopped' && previous.playbackState !== 'stopped') endHold(false)
  const song = state.midi
  if (song !== previous.midi) preparedLeft = null
  if (!song || song === previous.midi || sameSongSwap(song, previous.midi) || !waitingOn()) return
  queueAutoStartWait(song)
})

// Wait stays paused until the player explicitly resumes after losing output.
useMidiSettings.subscribe((state, previous) => {
  if (!acoustic() && useStore.getState().audioEngine === 'external' &&
      ((previous.externalConnected && !state.externalConnected) || state.externalOutput !== previous.externalOutput || state.externalChannel !== previous.externalChannel)) {
    practiceGuide.stop()
    endHold(false)
  }
})

useReview.subscribe((state, previous) => { if (state.open && !previous.open) endHold(false) })

// Out-of-range accompaniment stays independent of optional player hints.
let continuous: LeftAccompaniment | null = null
function stopContinuous() {
  continuous?.stop()
  continuous = null
}
function followContinuous() {
  const state = useStore.getState()
  const cue = useRangeCue.getState().cue
  if ((cue?.mode !== 'accompany' && cue?.mode !== 'auto') || state.playbackState !== 'playing' ||
      !state.midi || reviewing() || waitingOn()) {
    if (continuous) stopContinuous()
    return
  }
  const matcher = currentMatcher()
  if (!matcher) { stopContinuous(); return }
  const expected = matcher.expected
  if (cue.mode === 'auto') {
    const end = state.loopRegionActive ? state.loopEnd ?? Infinity : Infinity
    const octave = continuousOctave(expected, state.currentTime, end, 0.2 * accompanimentSpeed(state))
    if (octave !== cue.octave) useRangeCue.setState({ cue: { ...cue, octave, previous: octave } })
  }
  if (!continuous) {
    const transpose = state.detectedKey?.transpose ?? 0
    const tracks = rangeBacking(state.midi.tracks, expected, cue, transpose)
    const events = leftAccompanimentEvents(tracks, transpose, state.midi.duration)
    continuous = new LeftAccompaniment(events, playPracticeAccompaniment)
  }
  continuous.follow(state.currentTime)
}
// Moving the keyboard must not interrupt a sustained accompaniment voice.
useRangeCue.subscribe(({cue}, {cue: old}) => {
  if (cue?.mode !== old?.mode || cue?.base !== old?.base || cue?.lanes !== old?.lanes) stopContinuous()
})
useReview.subscribe(() => { stopContinuous(); practiceGuide.stop() })
onSongJump(() => practiceGuide.stop())
onSongJump(stopContinuous)
usePractice.subscribe((p, prev) => { if (guideAudio(p) !== guideAudio(prev)) practiceGuide.stop() })
useStore.subscribe((s, prev) => {
  if (s.audioEngine !== prev.audioEngine) { stopContinuous(); practiceGuide.stop() }
  if (s.playbackState !== 'playing') {
    if (s.playbackState !== prev.playbackState) practiceGuide.stop()
  } else if (s.currentTime !== prev.currentTime || s.playbackState !== prev.playbackState) {
    const matcher = currentMatcher()
    if (matcher && !reviewing() && guideAudio(usePractice.getState())) {
      practiceGuide.follow(matcher, heardSongTime(), accompanimentSpeed(s), playPracticeAccompaniment)
    }
  }
  if (s.currentTime !== prev.currentTime || s.playbackState !== prev.playbackState) followContinuous()
})
