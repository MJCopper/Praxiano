import { playbackLocked } from '../piano/usePianoTransport'
import { reviewing } from '../practice/reviewState'
import { pianoClock } from '../piano/pianoClock'
import { lessonSteps, markStep } from '../practice/lessonProgress'
import { usePractice, onPerformanceChange } from '../practice/practiceMode'
import { useWaiting } from '../practice/waitState'
import { endHold, pauseWaiting, startWaiting, waitingOn } from '../practice/waiting'
import { useEffect } from 'react'
import { useStore } from '../store'
import { startCountIn, cancelCountIn, isCountingIn } from '../utils/countInRunner'
import { gmJumped, registerGmPlaybackEnd } from './useAudioEngine'

let frame: number | null = null
let clockEpoch = 0
let pendingSeek: ReturnType<typeof setTimeout> | undefined
let resumeEpoch = 0

function stopClock() {
  if (frame !== null) cancelAnimationFrame(frame)
  frame = null
  clockEpoch++
}

type PlaybackState = ReturnType<typeof useStore.getState>
function loopDestination(state: PlaybackState): number {
  const { loopStart, loopEnd, midi } = state
  return loopStart !== null && loopEnd !== null && loopStart < Math.min(loopEnd, midi?.duration ?? Infinity) ? loopStart : 0
}

function resumeLoop(position: number) {
  stopClock()
  resumeAt(position, true)
}

function finishDemonstration() {
  const { active, lesson } = usePractice.getState()
  if (!active || reviewing() || lesson?.step !== 'listen') return false
  stopClock()
  const completed = markStep({ ...lesson, ready: true, cue: lesson.start }, 'completed')
  usePractice.setState({ lesson: completed })
  useStore.setState({ playbackState: 'stopped', currentTime: lesson.start })
  if (usePractice.getState().autoAdvance) {
    const epoch=clockEpoch
    void import('../practice/guidedPractice').then(({prepareLessonStep})=>{
      const p=usePractice.getState()
      const s=useStore.getState()
      if (epoch!==clockEpoch || reviewing() || playbackLocked(s) || !p.active || !p.autoAdvance || p.lesson!==completed ||
          s.playbackState!=='stopped' || s.currentTime!==lesson.start || s.songKey!==lesson.revision ||
          (typeof document!=='undefined' && document.hidden)) return
      if (prepareLessonStep(lessonSteps(p.onlyHand)[1])) play()
    }).catch(console.error)
  }
  return true
}

/** The audio engine can reach its actual end between two display frames. */
export function finishPlayback() {
  const state = useStore.getState()
  if (state.playbackState !== 'playing' || !state.midi) return
  if (finishDemonstration()) return
  if (state.loopRegionActive) resumeLoop(loopDestination(state))
  else useStore.setState({ currentTime: state.midi.duration, playbackState: 'stopped', songEndedAt: Date.now() })
}

function startClock() {
  stopClock()
  const epoch = clockEpoch
  pianoClock.sync(useStore.getState())

  const tick = () => {
    if (epoch !== clockEpoch) return
    frame = null
    const state = useStore.getState()
    const { playbackState, midi, currentTime, loopRegionActive, loopStart, loopEnd } = state
    if (playbackState !== 'playing') { stopClock(); return }

    const player = state.audioEngine === 'gm' || state.audioEngine === 'external' ? (window as any).__praxianoPlayer : null
    let playerPosition: number | undefined
    try {
      const milliseconds = player?.positionMS()
      if (typeof milliseconds === 'number' && Number.isFinite(milliseconds) && milliseconds >= 0) playerPosition = milliseconds / 1000
    } catch {}

    const position = pianoClock.sample(playerPosition, performance.now())
    const duration = midi?.duration ?? 0
    const reachedEnd = duration > 0 && position >= duration
    const reachedRegionEnd = loopRegionActive && loopStart !== null && loopEnd !== null
      && position >= Math.min(loopEnd, duration > 0 ? duration : Infinity)
    if (loopRegionActive && (reachedRegionEnd || reachedEnd)) {
      if (finishDemonstration()) return
      const destination = loopDestination(state)
      if (playerPosition === undefined) {
        resumeLoop(destination)
        return
      }
      try { player.play(); player.jumpMS(Math.floor(destination * 1000)) } catch { resumeLoop(destination); return }
      pianoClock.sample(destination, performance.now())
      useStore.setState({ currentTime: destination })
      gmJumped()
    } else if (reachedEnd) {
      finishPlayback()
      return
    } else if (currentTime !== position) {
      useStore.setState({ currentTime: position })
    }
    if (epoch === clockEpoch) frame = requestAnimationFrame(tick)
  }

  frame = requestAnimationFrame(tick)
}

export function cancelSeek() {
  resumeEpoch++
  clearTimeout(pendingSeek)
  pendingSeek = undefined
}

// Mount once in App. Buttons, the keyboard and dialogs all use the same
// commands, but none of them owns a separate playback clock.
export function usePlaybackClock() {
  useEffect(() => {
    const unregisterGmEnd = registerGmPlaybackEnd(finishPlayback)
    // A delayed seek or loop resume belongs to the mode which requested it.
    const offMode = onPerformanceChange(cancelSeek)
    const unsubscribe = useStore.subscribe((state, previous) => {
      if (state.midi !== previous.midi || (state.playbackState !== previous.playbackState && state.playbackState !== 'paused')) cancelSeek()
      if (state.playbackState === 'playing') {
        if (previous.playbackState !== 'playing' || state.midi !== previous.midi) startClock()
        else if (state.bpm !== previous.bpm || state.originalBpm !== previous.originalBpm || state.audioEngine !== previous.audioEngine) pianoClock.sync(state)
      } else if (previous.playbackState === 'playing') stopClock()
    })
    if (useStore.getState().playbackState === 'playing') startClock()
    return () => {
      offMode()
      unregisterGmEnd()
      unsubscribe()
      cancelSeek()
      stopClock()
    }
  }, [])
}

export function play() {
  if (playbackLocked() || isCountingIn()) return
  cancelSeek()
  if (startWaiting() || startCountIn()) return
  useStore.setState({ playbackState: 'playing' })
}

export function pause() {
  if (isCountingIn()) cancelCountIn()
  cancelSeek()
  pauseWaiting()
  useStore.setState({ playbackState: 'paused' })
}

export function stop() {
  if (isCountingIn()) cancelCountIn()
  cancelSeek()
  endHold(false)
  useStore.setState({ playbackState: 'stopped', currentTime: 0 })
}

function seek(timeSec: number) {
  cancelSeek()
  const currentTime = Math.max(0, timeSec)
  if (useStore.getState().playbackState === 'playing') useStore.setState({ currentTime, playbackState: 'paused' })
  else useStore.setState({ currentTime })
}

function resumeAt(currentTime: number, loop = false) {
  cancelSeek()
  const epoch = resumeEpoch
  const midi = useStore.getState().midi
  useStore.setState({ currentTime, playbackState: 'paused' })
  const resume = () => {
    if (epoch !== resumeEpoch) return
    pendingSeek = undefined
    const state = useStore.getState()
    if (!playbackLocked(state) && state.midi === midi && state.playbackState === 'paused' && state.currentTime === currentTime) {
      useStore.setState({ playbackState: 'playing' })
    }
  }
  if (epoch !== resumeEpoch) return
  if (loop) queueMicrotask(resume)
  else pendingSeek = setTimeout(resume, 20)
}

function seekAndPlay(timeSec: number) {
  const currentTime = Math.max(0, timeSec)
  if (waitingOn()) {
    cancelSeek()
    useStore.setState({ currentTime, playbackState: 'paused' })
    startWaiting()
    return
  }
  resumeAt(currentTime)
}

function shouldResume() {
  return useStore.getState().playbackState === 'playing' || pendingSeek !== undefined || useWaiting.getState().holding
}

function beginScrub() {
  const resume = shouldResume()
  if (isCountingIn()) cancelCountIn()
  if (resume) pause()
  return resume
}

export function restart() {
  const state = useStore.getState()
  if (!state.midi) return
  seekFromControl(state.loopRegionActive ? loopDestination(state) : 0)
}

function toggleLoop() {
  const state = useStore.getState()
  if (!state.midi) return
  state.setLoopRegionActive(!state.loopRegionActive)
  // Enabling a whole-song loop leaves the playhead where it is.
  if (!state.loopRegionActive && state.loopStart !== null && state.loopEnd !== null) restart()
}

function nudgePlayback(delta: number) {
  seekFromControl(useStore.getState().currentTime + delta)
}

function seekFromControl(timeSec: number, resume?: boolean) {
  const { midi } = useStore.getState()
  if (!midi) return
  const position = Math.max(0, Math.min(midi.duration, timeSec))
  const wasPlaying = resume ?? shouldResume()
  if (isCountingIn()) cancelCountIn()
  endHold(false)
  if (wasPlaying && !playbackLocked()) seekAndPlay(position)
  else seek(position)
}

const playback = { beginScrub, restart, toggleLoop, play, pause, stop, seek, seekAndPlay, seekFromControl, nudgePlayback }
export function usePlayback() { return playback }
