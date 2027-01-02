import { BellDot, Hand, Combine, KeyboardMusic, Music2, TriangleAlert, ListOrdered, MousePointerClick, Ruler, Lightbulb, Keyboard, UserRound, Ear, History, Music, Scissors, Share2 } from 'lucide-react'
import { PracticeKeysPanel, PianistPanel, ListenTestPanel, PracticeHistoryPanel, ScoreTestPanel, HandReadingPanel, ArrangerPanel, LessonArrangerPanel } from './practice'
import type { SettingDef } from '../types'
import { SimulatorPanel, KeyRangeTestPanel, KeyLightsTestPanel } from './midi'
import { ExplorersHearPreview, UnsavedWarningPreview } from './playback'
import { QueueTestPanel, OpenWithTestPanel } from './library'
import { NewVersionPreview } from './appearance'
import { ResetLibraryPanel, FreshWindowPanel, RESET_DEV_ICONS } from './reset'
import { ChoppedNotesPanel } from './pianoRoll'
import { ShareHandsPanel } from './shareHands'

// ── Dev Tools — every "test builds only" tool in one group, shown only in dev
// mode (simAvailable: npm run dev, test builds, Ctrl+Alt+Shift+D). Each tool is
// still its own panel from the group it tests; to be sorted into tabs later. ──
export const DEVTOOLS_DEFS: SettingDef[] = [
  { id: 'devKeyboard', icon: KeyboardMusic, kind: 'choice', Control: SimulatorPanel },
  { id: 'devKeyRange', icon: Ruler, kind: 'choice', Control: KeyRangeTestPanel },
  { id: 'devKeyLights', icon: Lightbulb, kind: 'choice', Control: KeyLightsTestPanel },
  { id: 'devPracticeKeys', icon: Keyboard, kind: 'choice', Control: PracticeKeysPanel },
  { id: 'devPianist', icon: UserRound, kind: 'choice', Control: PianistPanel },
  { id: 'devListen', icon: Ear, kind: 'choice', Control: ListenTestPanel },
  { id: 'devPracticeHistory', icon: History, kind: 'choice', Control: PracticeHistoryPanel },
  { id: 'devScore', icon: Music, kind: 'choice', Control: ScoreTestPanel },
  { id: 'devHands', icon: Hand, kind: 'choice', Control: HandReadingPanel },
  { id: 'devShareHands', icon: Share2, kind: 'choice', Control: ShareHandsPanel },
  { id: 'devArranger', icon: Combine, kind: 'choice', Control: ArrangerPanel },
  { id: 'devLessonArranger', icon: Combine, kind: 'choice', Control: LessonArrangerPanel },
  { id: 'devExplorers', icon: Music2, kind: 'choice', Control: ExplorersHearPreview },
  { id: 'devClosingWarning', icon: TriangleAlert, kind: 'choice', Control: UnsavedWarningPreview },
  { id: 'devQueue', icon: ListOrdered, kind: 'choice', Control: QueueTestPanel },
  { id: 'devChoppedNotes', icon: Scissors, kind: 'choice', Control: ChoppedNotesPanel },
  { id: 'devOpenWith', icon: MousePointerClick, kind: 'choice', Control: OpenWithTestPanel },
  { id: 'devNewVersion', icon: BellDot, kind: 'choice', Control: NewVersionPreview },
  { id: 'devFreshWindow', icon: RESET_DEV_ICONS.fresh, kind: 'choice', Control: FreshWindowPanel },
  { id: 'devReset', icon: RESET_DEV_ICONS.library, kind: 'choice', Control: ResetLibraryPanel },
]
