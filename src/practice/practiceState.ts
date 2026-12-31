import { create } from 'zustand'

// Source state only. Input and rendering can read the mode without loading
// the lesson arranger, library or playback commands.
export type GateReason = 'off' | 'no-song' | 'editing' | 'no-piano' | 'too-many' | 'messy' | 'prepare' | 'check'
export type PracticeWay = 'practise' | 'wait' | 'perform'
export type PracticeHand = 'L' | 'B' | 'R'
export type PracticeView = 'roll' | 'split' | 'score' | 'letters' | 'keyboard' | 'video'

interface PracticeUi {
  lesson: import('./lessonProgress').LessonProgress | null
  autoAdvance: boolean
  fadeFingers: boolean
  expandLoop: boolean
  tempoRule:import('./tempoRule').TempoRule|null
  strictRounds:boolean
  cleanRounds: number
  retry: 'continue' | 'now' | 'bar'
  guidedHand: PracticeHand | null
  active: boolean
  way: PracticeWay
  hand: PracticeHand        // Practise only; the other two ways are both hands
  waitOn: boolean           // Practise only: the song waits for your notes
  level: 1 | 2 | 3          // Performance only
  view: PracticeView
  hearMine: boolean         // hear your own part quietly as a guide (Practise)
  ramp: boolean             // Practise: speed up gradually
  onlyHand: 'L' | 'R' | null  // the song's piano is one hand throughout: always that hand
  songReady: boolean        // a song ready to practise is open (else: pick one from the playlist)
  notReady: GateReason | null // why the open song can't be practised (shown while picking)
  // Try it as it is: a song that isn't a lesson yet, played with Praxiano's guess at
  // the hands: both hands only, no score, nothing kept (trialCard says why)
  trial: boolean
  trialCard: boolean        // the card saying what's missing and what to do
}


export const usePractice = create<PracticeUi>(() => ({
  tempoRule:null, lesson: null, autoAdvance: false, fadeFingers: false, expandLoop: false, strictRounds:false, cleanRounds: 2, retry: 'continue', guidedHand: null, active: false, way: 'practise', hand: 'B', waitOn: true, level: 1, view: 'roll', hearMine: false, ramp: false, onlyHand: null,
  songReady: false, notReady: null, trial: false, trialCard: false,
}))
