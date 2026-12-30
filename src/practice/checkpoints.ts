import { syncAfterWrite } from '../sync/changes'
import {validRule} from './tempoRule'
import { useStore } from '../store'
import { usePractice } from './practiceMode'
import { reviewing } from './reviewState'
import { barOf } from '../utils/debugTimestamp'
import { lessonSteps, type LessonProgress } from './lessonProgress'

export function validCheckpoint(value: LessonProgress | undefined, duration: number, revision: string | null): value is LessonProgress {
  return !!value && value.revision === revision && lessonSteps(null).includes(value.step)
    && Number.isFinite(value.start) && Number.isFinite(value.end) && Number.isFinite(value.cue)
    && value.start >= 0 && value.start <= value.cue && value.cue < value.end && value.end <= duration
    && Number.isFinite(value.speed) && value.speed >= 25 && value.speed <= 200
    && (!value.tempoRule||validRule(value.tempoRule))
    && (value.strict===undefined || typeof value.strict==='boolean')
    && typeof value.ready === 'boolean'
    && (value.rounds === undefined || (Number.isInteger(value.rounds) && value.rounds >= 1 && value.rounds <= 5))
    && Number.isInteger(value.streak) && value.streak >= 0 && typeof value.loop === 'boolean'
}

export function currentCheckpoint(lesson: LessonProgress): LessonProgress {
  const state = useStore.getState()
  const at = state.currentTime
  if (at < lesson.start || at >= lesson.end) return lesson
  const bar = barOf(at, state.barStarts) ?? 1
  // Replay the current bar so an interrupted chord is heard in context.
  const cue = Math.max(lesson.start, state.barStarts[bar - 1] ?? lesson.start)
  return { ...lesson, cue }
}

export function installLessonCheckpoints() {
  const options=(state:ReturnType<typeof usePractice.getState>)=>({
    tempoRule:state.tempoRule,retry:state.retry,autoAdvance:state.autoAdvance,expandLoop:state.expandLoop,fadeFingers:state.fadeFingers,
    cleanRounds:state.cleanRounds,strictRounds:state.strictRounds,
  })
  let disposed=false,changed=false
  const settingsKey='practice.guided.options'
  void window.electronAPI.getPrefs([settingsKey]).then(values=>{
    const saved=values[settingsKey]
    if (disposed || changed || !saved || usePractice.getState().lesson) return
    usePractice.setState({
      tempoRule:validRule(saved.tempoRule)?saved.tempoRule:null,
      autoAdvance:saved.autoAdvance===true,expandLoop:saved.expandLoop===true,fadeFingers:saved.fadeFingers===true,
      strictRounds:saved.strictRounds===true, cleanRounds:[1,2,3,4,5].includes(saved.cleanRounds)?saved.cleanRounds:2,
      retry:['now','bar'].includes(saved.retry)?saved.retry:'continue',
    })
  }).catch(console.error)
  let lastBar: number | undefined
  let lastWrite = ''
  const save = () => {
    const { lesson, active, trial } = usePractice.getState()
    const { midi, songKey } = useStore.getState()
    if (!active || !lesson || trial || reviewing() || !midi?._filePath || lesson.revision !== songKey) return
    const progress = currentCheckpoint(lesson)
    const signature = JSON.stringify([midi._filePath, progress])
    if (signature === lastWrite) return
    lastWrite = signature
    void syncAfterWrite(window.electronAPI.saveLessonCheckpoint(midi._filePath, progress)).catch(error => {
      if (lastWrite === signature) lastWrite = ''
      console.error('[Praxiano] Could not save the lesson position', error)
    })
  }
  const offPractice = usePractice.subscribe((state, before) => {
    if (state.tempoRule!==before.tempoRule || state.autoAdvance!==before.autoAdvance || state.expandLoop!==before.expandLoop ||
        state.fadeFingers!==before.fadeFingers || state.cleanRounds!==before.cleanRounds ||
        state.strictRounds!==before.strictRounds || state.retry!==before.retry) {
      changed=true
      void window.electronAPI.setPrefs({[settingsKey]:options(state)}).catch(console.error)
    }
    if (state.lesson === before.lesson) return
    lastBar = undefined
    // The scored take carries its checkpoint in the same SQLite transaction.
    if (state.lesson?.lastTake && state.lesson.lastTake !== before.lesson?.lastTake) return
    if (state.lesson) save()
    else lastWrite = ''
  })
  const offStore = useStore.subscribe((state, before) => {
    if (!usePractice.getState().lesson || state.midi !== before.midi) return
    if (state.currentTime === before.currentTime && state.playbackState === before.playbackState) return
    const bar = barOf(state.currentTime, state.barStarts) ?? 1
    if (bar !== lastBar || state.playbackState !== before.playbackState) {
      lastBar = bar
      save()
    }
  })
  window.addEventListener('praxiano-background', save)
  window.addEventListener('pagehide', save)
  return () => {
    disposed=true
    offPractice()
    offStore()
    window.removeEventListener('praxiano-background', save)
    window.removeEventListener('pagehide', save)
  }
}
