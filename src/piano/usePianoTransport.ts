import { activeExports, isExporting } from '../audio/exportState'
import { useSyncExternalStore } from 'react'
import { useStore } from '../store'
import { automaticLeftAvailable, automaticLeftOn, practisedHand, usePractice } from '../practice/practiceMode'
import { useWaiting } from '../practice/waitState'
import { useReview } from '../practice/reviewState'
import { pianoMode, practiceControls, tempoRatio, transportAction, waitSelected } from './mode'

import { currentMode } from './configuration'

// Share source subscriptions across workspace, toolbar and keyboard.
// A playhead tick only runs the player filter once, regardless of UI size.
const observers = new Set<() => void>()
let disconnect: (() => void) | undefined
function update() {
  for (const observer of observers) observer()
}

export function explorerPaused(s: ReturnType<typeof useStore.getState>) {
  return s.explorerPausesPlayback && (s.chordExplorerOpen || s.scaleExplorerOpen)
}

export function playbackLocked(state = useStore.getState()) {
  return explorerPaused(state) || isExporting()
}

function connect() {
  const offExport = activeExports.subscribe(update)
  const offPlayer = useStore.subscribe((s, prev) => {
    if (s.midi !== prev.midi || s.playbackState !== prev.playbackState || !!s.countIn !== !!prev.countIn ||
        s.practiceAutoLeftHand !== prev.practiceAutoLeftHand ||
        (s.tracks !== prev.tracks && automaticLeftAvailable(s.tracks) !== automaticLeftAvailable(prev.tracks)) ||
        explorerPaused(s) !== explorerPaused(prev)) update()
  })
  const offPractice = usePractice.subscribe((p, prev) => {
    if (p.active !== prev.active || (p.active && (p.songReady !== prev.songReady ||
      p.onlyHand !== prev.onlyHand || p.guidedHand !== prev.guidedHand || p.hand !== prev.hand ||
      p.level !== prev.level || p.way !== prev.way || p.trial !== prev.trial || p.ramp !== prev.ramp ||
      waitSelected(p) !== waitSelected(prev) || p.lesson?.step !== prev.lesson?.step))) update()
  })
  const offWait = useWaiting.subscribe((s, prev) => { if (s.holding !== prev.holding) update() })
  const offReview = useReview.subscribe((s, prev) => {
    if (s.open !== prev.open || (s.open && s.playing !== prev.playing)) update()
  })
  return () => { offExport(); offPlayer(); offPractice(); offWait(); offReview() }
}

function subscribe(observer: () => void) {
  observers.add(observer)
  disconnect ??= connect()
  return () => {
    observers.delete(observer)
    if (observers.size) return
    disconnect?.()
    disconnect = undefined
    snapshot = undefined
  }
}

// Read through to the owning stores at dispatch time. Cache the projection
// so unrelated edits and animation frames never publish a toolbar update.
type Transport = {
  midi: ReturnType<typeof useStore.getState>['midi']
  mode: ReturnType<typeof pianoMode>
  action: ReturnType<typeof transportAction>
  practice: boolean
  wait: boolean
  holding: boolean
  running: boolean
  usable: boolean
  canToggle: boolean
}
let snapshot: Transport | undefined
export function readTransport(): Transport {
  const state = useStore.getState()
  const midi = state.midi
  const p = usePractice.getState()
  const review = useReview.getState()
  const mode = pianoMode(!!midi, p, review.open)
  const practice = mode.name === 'practice'
  const usable = !!midi && (!practice || p.songReady)
  const wait = practice && waitSelected(p)
  const holding = practice && useWaiting.getState().holding
  const action = transportAction(!!state.countIn, practice, holding, review.open ? review.playing : null,
    state.playbackState === 'playing')
  // Cancelling an existing count-in must remain possible under a playback lock.
  const canToggle = action === 'cancelCountIn' || (usable && !playbackLocked(state))
  if (snapshot && snapshot.canToggle === canToggle && snapshot.midi === midi && snapshot.mode === mode && snapshot.action === action &&
      snapshot.usable === usable && snapshot.wait === wait && snapshot.holding === holding) return snapshot
  const running = action !== 'play' && action !== 'playReview'
  return snapshot = { midi, mode, action, practice, wait, holding, running, usable, canToggle }
}

export function usePianoMode() {
  return useSyncExternalStore(subscribe, currentMode, currentMode)
}

export function usePianoTransport() {
  return useSyncExternalStore(subscribe, readTransport, readTransport)
}

function readPracticing() {
  return currentMode().name === 'practice'
}

// Views interested only in practice entry/exit can ignore Wait and review transitions.
export function usePracticing() {
  return useSyncExternalStore(subscribe, readPracticing, readPracticing)
}

const standard = {
  practice: false, trial: false, lessonOpen: false, rampOn: false, way: undefined, level: undefined,
  limits: { min: 25, max: 200 }, metronome: true,
} as const

function practiceToolbar(p: ReturnType<typeof usePractice.getState>) {
  return {
    practice: true, trial: p.trial, lessonOpen: p.songReady && !p.trial,
    rampOn: p.ramp && p.way === 'practise', way: p.way, level: p.level, ...practiceControls(p),
  }
}

let toolbar: ReturnType<typeof practiceToolbar> | undefined
function readToolbar() {
  const p = usePractice.getState()
  if (!p.active) return standard
  if (toolbar && toolbar.trial === p.trial && toolbar.lessonOpen === (p.songReady && !p.trial) &&
      toolbar.way === p.way && toolbar.level === p.level && toolbar.rampOn === (p.ramp && p.way === 'practise'))
    return toolbar
  return toolbar = practiceToolbar(p)
}

export function usePianoToolbar() {
  return useSyncExternalStore(subscribe, readToolbar, readToolbar)
}

export function usePianoSpeed() {
  return useStore(s => Math.round(tempoRatio(s.bpm, s.originalBpm) * 100))
}

// A guided step, a controller setting and the lesson tracks can all change
// which hand the player owns. Publish one result for every hand selector.
type Hands = { hand: ReturnType<typeof practisedHand>; auto: boolean; available: boolean; disabled: boolean }
let hands: Hands | undefined
function readHands(): Hands {
  const p = usePractice.getState()
  const available = automaticLeftAvailable()
  const auto = automaticLeftOn()
  const hand = practisedHand()
  const disabled = !p.active || !p.songReady || !!p.onlyHand || p.trial
  if (hands && hands.available === available && hands.auto === auto && hands.hand === hand && hands.disabled === disabled)
    return hands
  return hands = { hand, auto, available, disabled }
}

export function usePianoHands() {
  return useSyncExternalStore(subscribe, readHands, readHands)
}
