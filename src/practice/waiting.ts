import { tempoRatio, pianoMode } from '../piano/mode'
import {useMentor,followRate} from './mentor'
import { acoustic,useMic } from './acoustic'
import { useMidiSettings } from '../store/midiSettings'
import { sameSongSwap } from './handsApart'
import { cancelCountIn } from '../utils/countInRunner'
import { useStore } from '../store'
import { CHORD_GRACE_SEC } from '../utils/midiParser'
import { automaticLeftAvailable, automaticLeftOn, usePractice } from './practiceMode'
import { currentMatcher, finishPracticeSteps, freshTake, movePracticePlayhead, onSongJump, onWaitHit, useListen, useWaiting } from './listen'
import { StepWaiter, type Matcher } from './matcher'
import { reviewing, useReview } from './reviewState'
import { LeftAccompaniment, leftAccompanimentEvents } from './leftAccompaniment'
import { playPracticeAccompaniment } from '../hooks/useAudioEngine'

export function waitingOn(): boolean {
  const p = usePractice.getState()
  return p.active && pianoMode(!!useStore.getState().midi, p, reviewing()).clock === 'player'
}

let waiter: StepWaiter | null = null
let waiterMatcher: Matcher | null = null
let accompaniment: LeftAccompaniment | null = null
let preparedLeft: {
  song: NonNullable<ReturnType<typeof useStore.getState>['midi']>
  tracks: ReturnType<typeof useStore.getState>['tracks']
  transpose: number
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
  if (!state.midi || (hand === 'L' && !automaticLeftOn())) return
  if (!accompaniment) {
    const song = state.midi
    const transpose = state.detectedKey?.transpose ?? 0
    if (!preparedLeft || preparedLeft.song !== song || preparedLeft.tracks !== state.tracks || preparedLeft.transpose !== transpose || preparedLeft.hand !== hand) {
      const backing = new Set(state.tracks.filter(t => t.practicePart && t.practiceHand === hand).map(t => t.index))
      const tracks = song.tracks.filter(t => backing.has(t.index))
      preparedLeft = { song, hand, tracks: state.tracks, transpose, events: leftAccompanimentEvents(tracks, transpose, song.duration) }
    }
    accompaniment = new LeftAccompaniment(preparedLeft.events, playPracticeAccompaniment)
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
  showNextStep()
  return true
}

function showNextStep() {
  if (!waiter) return
  const state = useStore.getState()
  const end = state.loopRegionActive ? state.loopEnd ?? Infinity : Infinity
  const next = waiter.check(end)
  if (next && next.time < end) {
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
    endHold(false)
    if (state.currentTime === start) freshTake()
    else useStore.setState({ currentTime: start, playbackState: 'paused' })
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

  // Keep the live synth voice alive until the player releases the last key.
  const finish = Math.min(end, state.midi?.duration ?? state.currentTime)
  movePracticePlayhead(finish)
  const release = state.loopRegionActive ? finish : preparedLeft?.events.at(-1)?.time ?? finish
  endHold(false, { time: Math.max(finish, release), speed: accompanimentSpeed(state) })
  finishPracticeSteps()
}

export function endHold(playOn: boolean, tail?: { time: number; speed: number }) {
  if (tail && accompaniment) accompaniment.holdAt(tail.time, tail.speed, stopAccompaniment)
  else stopAccompaniment()
  waiter = null
  waiterMatcher = null
  if (!useWaiting.getState().holding) return
  useWaiting.setState({ holding: false, at: null, step: [] })
  if (playOn && !waitingOn()) useStore.setState({ playbackState: 'playing' })
}

onWaitHit(time => {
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
  endHold(false)
  if (wasHolding && keepWaiting) startWaiting()
})
// Entry, song selection and accepting a trial need to finish configuring Practice first.
function queueAutoStartWait(song = useStore.getState().midi) {
  if (!song || !useStore.getState().practiceAutoStartWait) return
  queueMicrotask(() => {
    const current = useStore.getState()
    if (current.midi === song && current.practiceAutoStartWait &&
        usePractice.getState().songReady && !useWaiting.getState().holding) startWaiting()
  })
}

usePractice.subscribe((p, prev) => {
  if (p.active && (!prev.active || (p.trial && p.songReady && !prev.songReady))) queueAutoStartWait()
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
      ((previous.externalConnected && !state.externalConnected) || state.externalOutput !== previous.externalOutput || state.externalChannel !== previous.externalChannel)) endHold(false)
})

useReview.subscribe((state, previous) => { if (state.open && !previous.open) endHold(false) })
