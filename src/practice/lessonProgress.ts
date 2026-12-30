import {evaluateTempo,type TempoRule} from './tempoRule'
import { cleanTake, RAMP_ROUNDS, RAMP_START, type TakeRecord } from './take'

const steps = ['listen', 'right', 'left', 'wait', 'slow', 'ramp', 'tempo', 'perform'] as const
export type LessonStep = typeof steps[number]
export function lessonSteps(onlyHand: 'L' | 'R' | null): readonly LessonStep[] {
  return onlyHand ? ['listen', ...steps.slice(3)] : steps
}

export interface LessonProgress {
  hand?: TakeRecord['hand']
  tempoRule?:TempoRule
  outcome?: 'slower'|'below'|'ineligible'|'qualified'|'settings' | 'partial' | 'assisted' | 'missed' | 'extra' | 'delay' | 'clean' | 'raised'
  step: LessonStep
  revision: string | null
  difficultRounds?: number
  streak: number
  speed: number
  start: number
  end: number
  loop: boolean
  cue: number
  marks?: Record<string, 'completed' | 'skipped'>
  strict?:boolean
  rounds?: number
  lastTake?: string
  ready: boolean
}

function markKey(p: LessonProgress, step: LessonStep) {
  return [p.loop ? 'loop' : 'song', p.start, p.end, step].join('/')
}

export function stepMark(p: LessonProgress, step: LessonStep) {
  return p.marks?.[markKey(p, step)]
}

export function markStep(p: LessonProgress, status: 'completed' | 'skipped'): LessonProgress {
  if (stepMark(p, p.step) === 'completed') return p
  return { ...p, marks: { ...p.marks, [markKey(p, p.step)]: status } }
}

export function progressAfterTake(previous: LessonProgress, take: TakeRecord, id: string): LessonProgress {
  if (previous.lastTake === id || previous.step === 'listen') return previous
  const { step } = previous
  const passage = take.passage
  const wait = step === 'wait' || step === 'left' || step === 'right'
  const speed = step === 'slow' ? 50 : step === 'ramp' ? previous.speed : 100
  const matched = (!previous.hand || previous.hand === take.hand) && take.wait === wait && take.speed === speed && take.ramp === (step === 'ramp')
    && take.way === (step === 'perform' ? 'perform' : 'practise')
    && (step !== 'perform' || take.level === 3)
    && (step !== 'left' || take.hand === 'L') && (step !== 'right' || take.hand === 'R')
    && passage?.from === previous.start && passage.to === previous.end
    && passage.kind === (previous.loop ? 'loop' : 'song')
  if(take.input==='mic'||take.unstable)return {...previous,lastTake:id,streak:0,difficultRounds:0,ready:false,outcome:'ineligible'}
  if(step==='ramp'&&previous.tempoRule&&matched){
    const result=evaluateTempo(previous.tempoRule,take,previous.streak,previous.difficultRounds??0)
    const next:LessonProgress={...previous,speed:result.speed,ready:result.ready,streak:result.streak,
      difficultRounds:result.failures,outcome:result.outcome,lastTake:id,cue:previous.start}
    return next.ready?markStep(next,'completed'):next
  }
  const complete = take.from <= previous.start + 1e-6 && take.end === (previous.loop ? 'loop' : 'end') && take.coverage?.complete
  // Accompaniment is intentional for the two single-hand steps.
  const allowedHelp = step === 'left' || step === 'right' || !take.assisted
  const outcome: LessonProgress['outcome'] =
    !complete || !take.coverage?.expected ? 'partial' :
    !matched ? 'settings' :
    !allowedHelp ? 'assisted' :
    take.counts.missed || take.counts.hit < take.coverage.expected ? 'missed' :
    take.counts.extra > (previous.strict || take.coverage.expected < 10 ? 0 : 1) ? 'extra' :
    !cleanTake(take) || (previous.strict && (take.delayedCues ?? take.waits) > 0) ? 'delay' : 'clean'
  const clean = outcome === 'clean'
  const rounds = previous.rounds ?? RAMP_ROUNDS
  const streak = clean ? Math.min(previous.streak + 1, rounds) : 0
  const ready = streak === rounds && (step !== 'ramp' || speed === 100)
  const cue = take.end === 'pause' && take.to >= previous.start && take.to < previous.end ? take.to : previous.start
  const difficultRounds = clean ? 0 : matched && complete && !wait && take.counts.hit > 0
    ? (previous.difficultRounds ?? 0) + 1 : previous.difficultRounds
  const next: LessonProgress = { ...previous, outcome, difficultRounds, lastTake: id, streak, ready, cue }
  return ready ? markStep(next, 'completed') : next
}

export function initialSpeed(step: LessonStep) {
  return step === 'slow' ? 50 : step === 'ramp' ? RAMP_START : 100
}
