import { cancelSeek, pause, play, restart, stop } from '../hooks/usePlayback'
import { applySongDefaults, practiceGate, trialHands, performanceRevision, enterPractice, leavePractice, tryInPractice, speedPercent, setSpeedPercent, usePractice } from '../practice/practiceMode'
import { prepareLessonStep } from '../practice/guidedPractice'
import { finishStoppedTake, toggleCard, useSession } from '../practice/session'
import { useReview } from '../practice/reviewState'
import { closeReview, stopPassage, playPassage } from '../practice/review'
import { useStore } from '../store'
import { cancelCountIn } from '../utils/countInRunner'
import { t } from '../utils/i18n'
import { confirmSongAway } from '../utils/unsavedPrompt'
import { queueAutoStartWait } from '../practice/waiting'
import { openSongByPath } from '../utils/queueControl'
import { waitSelected } from './mode'

import { currentMode as current } from './configuration'
import { readTransport } from './usePianoTransport'

// Read state at dispatch time so shortcuts, touch and desktop controls all
// handle a count-in, a held Wait cue or a review passage identically.
function togglePlayback() {
  const { canToggle, running } = readTransport()
  if (!canToggle) return
  if (running) pausePlayback()
  else startPlayback()
}

// Explicit commands are idempotent. A delayed Start must never pause a song
// that began while a library selection or lesson was being prepared.
function startPlayback() {
  const { action, canToggle } = readTransport()
  if (!canToggle) return
  if (action === 'playReview') playPassage()
  else if (action === 'play') play()
}

function pausePlayback() {
  cancelSeek()
  const { action } = readTransport()
  if (action === 'cancelCountIn') return cancelCountIn()
  if (action === 'pauseReview') return stopPassage()
  if (action === 'releaseWait' || action === 'pause') pause()
}

function retryPassage(time: number) {
  const { canToggle, usable } = readTransport()
  if (!usable || !canToggle || !Number.isFinite(time)) return
  closeReview()
  pause()
  useStore.setState({ currentTime: Math.max(0, Math.min(time, useStore.getState().midi?.duration ?? 0)) })
  startPlayback()
}

function stopPlayback() {
  const transport = readTransport()
  if (transport.action === 'cancelCountIn') cancelCountIn()
  if (transport.practice && useReview.getState().open) return stopPassage()
  if (!transport.practice) return stop()
  if (!transport.usable) return
  const before = useSession.getState().card
  pause()
  finishStoppedTake()
  restart()
  if (useSession.getState().card !== before) {
    useSession.setState({ lastTab: 'overview' })
    toggleCard(true)
  }
}

function toggleGuided() {
  const { active, lesson, trial, view } = usePractice.getState()
  if (!lesson && (trial || (!active && !practiceGate().ok))) return 'prepare'
  cancelCountIn()
  closeReview()
  pause()
  const currentTime = useStore.getState().currentTime
  if (lesson) applySongDefaults()
  else if (!practice() || !prepareLessonStep('listen')) return 'unavailable'
  usePractice.setState({ view })
  useStore.setState({ currentTime })
  return 'ok'
}

function toggleWait() {
  const p = usePractice.getState()
  if (!p.active) return
  const waitOn = !waitSelected(p)
  // Only an explicit toggle changes the default. Guided steps temporarily override Wait.
  useStore.setState({ practiceWaitOnEntry: waitOn })
  usePractice.setState({ way: 'practise', waitOn, lesson: null, guidedHand: null })
}

// A course may allow trying an unprepared song. Resuming saved work requires
// an existing lesson and must never silently start a trial.
function lessonEntry(allowTrial = false) {
  if (allowTrial) {
    const gate = practiceGate()
    if (!gate.ok && ['prepare', 'check', 'too-many', 'messy', 'no-piano'].includes(gate.reason)
        && trialHands() && tryInPractice()) return 'trial'
  }
  return enterPractice() ? 'ready' : 'unavailable'
}

function setSpeed(pct: number) {
  const state = useStore.getState()
  if (!state.originalBpm || !Number.isFinite(pct)) return
  if (readTransport().practice) setSpeedPercent(pct)
  else state.setBpm(state.originalBpm * pct / 100)
}

// Selecting Practice again on a paused song emits neither a mode change
// nor a song change. Explicitly arm it without toggling an existing cue.
function libraryPractice() {
  const result = lessonEntry(true)
  if (result !== 'unavailable') queueAutoStartWait()
  return result
}

async function trySongInPractice(path: string) {
  const normalize = (value: string) => value.replace(/\\/g, '/').toLowerCase()
  const selected = () => normalize(useStore.getState().midi?._filePath ?? '') === normalize(path)
  if (!selected() && (await openSongByPath(path) !== 'opened' || !selected())) return
  if (tryInPractice()) queueAutoStartWait()
}

function practice() {
  const state = useStore.getState()
  if (usePractice.getState().active) {
    queueAutoStartWait()
    return true
  }
  if (state.noteEditorActive) return false
  return state.midi ? tryInPractice() : enterPractice(true)
}

// A session visit holds only lightweight practice state, never a MIDI buffer.
// Opening another file or explicitly starting a new activity invalidates it.
function suspend() {
  pausePlayback()
  // Restore the live song before capturing it. Review has a temporary loop,
  // tempo and playhead of its own.
  closeReview()
  const saved = snapshot()
  leavePractice()
  return saved
}

function snapshot() {
  const p = usePractice.getState()
  const s = useStore.getState()
  if (!p.active || !p.songReady || !s.midi) return
  const { lesson, way, hand, guidedHand, view, waitOn, level, hearMine, ramp, autoAdvance } = p
  const { currentTime, loopRegionActive, loopStart, loopEnd } = s
  return {
    path: s.midi._filePath,
    key: s.songKey,
    speed: speedPercent(),
    trial: p.trial,
    practice: { lesson, way, hand, guidedHand, view, waitOn, level, hearMine, ramp, autoAdvance },
    player: { currentTime, loopRegionActive, loopStart, loopEnd },
  }
}
function restore(saved: NonNullable<ReturnType<typeof suspend>>) {
  const s = useStore.getState()
  if (
    !s.midi ||
    s.midi._filePath !== saved.path ||
    s.songKey !== saved.key ||
    usePractice.getState().active
  )
    return
  if (!practice() || usePractice.getState().trial !== saved.trial) return
  usePractice.setState(saved.practice)
  setSpeedPercent(saved.speed)
  useStore.setState(saved.player)
}

async function freePlay() {
  const revision = performanceRevision()
  if (current().name !== 'play') return false
  if (!await confirmSongAway(t`Save your changes before closing the song?`, t`Close Without Saving`, t`Save All & Close`)) return false
  // A different selection may have completed while the prompt was open.
  if (current().name !== 'play' || performanceRevision() !== revision) return false
  cancelCountIn()
  stop()
  useStore.getState().resetAll()
  return true
}

export const PianoEngine = {
  current, transport: readTransport, practice, playMode: leavePractice, freePlay,
  suspend, restore, lessonEntry, libraryPractice, trySongInPractice, setSpeed, toggleGuided, toggleWait,
  startPlayback, pausePlayback, togglePlayback, stopPlayback, retryPassage,
}
