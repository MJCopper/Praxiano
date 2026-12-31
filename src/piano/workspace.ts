import type { PracticeView } from '../practice/practiceState'
import type { pianoMode } from './mode'

export type PlayerView = PracticeView | 'pdf'
export type RollSurface = 'song' | 'live' | 'overlay'

const order: PracticeView[] = ['roll', 'score', 'split', 'letters', 'keyboard', 'video']
const full: readonly PlayerView[] = [...order, 'pdf']
const small = full.filter(view => view !== 'split')
const trialViews: readonly PlayerView[] = ['roll', 'pdf']

// Resolve the saved preference without overwriting it on rotation or while
// trying an unprepared song. The picker and the playfield use the same result.
export function playerView(view: PracticeView, compact: boolean, trial: boolean, pdf: boolean) {
  const choices = trial ? trialViews : compact ? small : full
  const current: PlayerView = pdf ? 'pdf' : trial ? 'roll' : compact && view === 'split' ? 'score' : view
  return { current, choices }
}

export function workspaceLayout(mode: ReturnType<typeof pianoMode>, selected: PlayerView,
                                hasSong: boolean, editing: boolean, training: boolean, divideSheet: boolean) {
  const view = hasSong && !editing && !training ? selected : 'roll'
  const pdf = view === 'pdf'
  const sheetOnly = pdf && !divideSheet
  const reference = view === 'keyboard' || view === 'letters' || view === 'video' ? view : null
  const scoreView = view === 'score'
  const splitView = view === 'split'
  const surface: RollSurface = mode.direction === 'rising' && !training ? 'live'
    : !hasSong || reference || scoreView || sheetOnly ? 'overlay' : 'song'
  return { pdf, sheetOnly, reference, scoreView, splitView, surface }
}
