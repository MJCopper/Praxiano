import type { usePractice } from '../practice/practiceState'

type Practice = ReturnType<typeof usePractice.getState>

// Derive the configuration from the existing stores. No additional mode flag
// to persist or synchronize, and no allocations on the frame or input path.
const player = { handGuide: false, scoring: false, accompaniment: false, feedback: 'live' } as const
const lesson = { handGuide: true, scoring: true, accompaniment: false, feedback: 'matched' } as const
const modes = {
  free: { ...player, name: 'free', direction: 'rising', clock: 'player' },
  play: { ...player, name: 'play', direction: 'falling', clock: 'song' },
  practice: { ...lesson, name: 'practice', direction: 'falling', clock: 'song' },
  demonstration: { ...lesson, name: 'practice', direction: 'falling', clock: 'song', scoring: false },
  wait: { ...lesson, name: 'practice', direction: 'falling', clock: 'player', accompaniment: true },
} as const

export function waitSelected(p: Pick<Practice, 'way' | 'waitOn'>) {
  return p.way === 'wait' || (p.way === 'practise' && p.waitOn)
}

export function playerLedPractice(p: Practice) {
  return p.active && pianoMode(true, p).clock === 'player'
}

export function pianoMode(hasSong: boolean, p: Practice, review = false) {
  if (!p.active) return hasSong ? modes.play : modes.free
  if (review || p.lesson?.step === 'listen') return modes.demonstration
  return waitSelected(p) ? modes.wait : modes.practice
}

export function matchPlayer(p: Practice) {
  return p.songReady && pianoMode(true, p).scoring
}

// Wait pauses the song clock while the player's take continues.
export function takeRunning(p: Practice, playing: boolean, holding: boolean, review: boolean) {
  return (playing || holding) && !review && matchPlayer(p)
}

export function guideAudio(p: Practice) {
  return p.active && p.way === 'practise' && p.hearMine && !waitSelected(p)
}

// Changes which invalidate a take, its expected notes and matched key lights.
export function performanceChanged(p: Practice, prev: Practice) {
  return p.active !== prev.active || (p.active && (
    p.songReady !== prev.songReady || p.trial !== prev.trial ||
    p.lesson?.step !== prev.lesson?.step || p.guidedHand !== prev.guidedHand ||
    p.way !== prev.way || p.hand !== prev.hand || p.onlyHand !== prev.onlyHand ||
    p.waitOn !== prev.waitOn))
}

// Song seconds per wall-clock second, shared by audio, scoring and graphics.
export function tempoRatio(bpm: number, originalBpm: number) {
  const ratio = bpm / originalBpm
  return bpm > 0 && originalBpm > 0 && Number.isFinite(ratio) ? ratio : 1
}

// Keep button state and input dispatch in sync, even when the song clock is
// paused for a cue or a review passage has its own playback state.
export function transportAction(counting: boolean, practice: boolean, holding: boolean,
                                reviewPlaying: boolean | null, playing: boolean) {
  if (counting) return 'cancelCountIn'
  if (practice && holding) return 'releaseWait'
  if (practice && reviewPlaying !== null) return reviewPlaying ? 'pauseReview' : 'playReview'
  return playing ? 'pause' : 'play'
}

type ControlTab = 'play' | 'practice' | 'editor'
const desktopTabs: readonly ControlTab[] = ['play', 'practice', 'editor']
const touchTabs: readonly ControlTab[] = ['play', 'practice']
const noTabs: readonly ControlTab[] = []

export function controlPanel(mode: ReturnType<typeof pianoMode>, loaded: boolean, mobile: boolean) {
  const practice = mode.name === 'practice'
  const tabs = !loaded ? noTabs : mobile ? touchTabs : desktopTabs
  return { tabs, initial: practice && loaded ? 'practice' as const : 'play' as const }
}

export function practiceControls(p: Pick<Practice, 'way' | 'level'>) {
  const fixed = p.way === 'wait' || (p.way === 'perform' && p.level === 3)
  const limited = p.way === 'perform' && p.level === 2
  return {
    limits: fixed ? { min: 100, max: 100 } : limited ? { min: 80, max: 100 } : { min: 25, max: 200 },
    metronome: p.way === 'practise' || (p.way === 'perform' && p.level === 1),
  }
}
