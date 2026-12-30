import { useStore } from '../store'
import { cancelCountIn } from '../utils/countInRunner'
import { stop } from '../hooks/usePlayback'
import { setSpeedPercent, usePractice, type PracticeHand } from './practiceMode'
import { initialSpeed, lessonSteps, type LessonStep, type LessonProgress } from './lessonProgress'
export { lessonSteps, type LessonStep } from './lessonProgress'
import { freshTake } from './listen'

export function prepareLessonStep(step: LessonStep, resume?: LessonProgress, previous = usePractice.getState().lesson): boolean {
  const p = usePractice.getState()
  const state = useStore.getState()
  if (!p.active || !p.songReady || p.trial || !state.midi || !lessonSteps(p.onlyHand).includes(step)) return false
  if (state.countIn) cancelCountIn()
  stop()
  const saved = resume?.revision === state.songKey && resume.step === step && resume.start >= 0 &&
    resume.end <= state.midi.duration && resume.start < resume.end ? resume : undefined
  const passage = saved ?? (previous?.revision === state.songKey ? previous : null)
  if (passage && (saved || !p.lesson)) {
    if (passage.loop) {
      state.setLoopRegionEnabled(true)
      state.setLoopRegion(passage.start, passage.end)
    }
    state.setLoopRegionActive(passage.loop)
  }
  const current = useStore.getState()
  const loop = current.loopRegionActive && current.loopStart !== null && current.loopEnd !== null
  const start = loop ? current.loopStart! : 0
  const end = loop ? current.loopEnd! : state.midi.duration
  const lesson: LessonProgress = saved ?? {
    marks: previous?.revision === state.songKey ? previous?.marks : undefined,
    step, revision: state.songKey, rounds: p.cleanRounds, strict:p.strictRounds, start, end, loop, cue: start, streak: 0, ready: false, speed: step==='ramp'&&p.tempoRule?p.tempoRule.start:initialSpeed(step),
    ...(step==='ramp'&&p.tempoRule?{tempoRule:p.tempoRule,rounds:p.tempoRule.rounds}:{}),
  }
  const hand: PracticeHand = p.onlyHand ?? (step === 'right' ? 'R' : step === 'left' ? 'L' : 'B')
  const waitOn = step === 'right' || step === 'left' || step === 'wait'
  useStore.setState({ currentTime: lesson.cue })
  usePractice.setState({
    way: step === 'perform' ? 'perform' : 'practise',
    lesson: { ...lesson, hand }, strictRounds:lesson.strict===true, cleanRounds: lesson.tempoRule ? p.cleanRounds : lesson.rounds ?? 2, hand, waitOn, ramp: step === 'ramp', hearMine: step === 'listen',
    level: step === 'perform' ? 3 : 1,
    guidedHand: waitOn ? hand : null,
  })
  setSpeedPercent(lesson.speed)
  freshTake()
  return true
}
