import {
  FileText,
  Type,
  Video,
  Piano as PianoView,
  Columns3,
  SixteenthNotes,
  SquareAxisHorizontal,
  type LucideIcon,
} from 'lucide-react'
import { useCompactAndroidLayout } from '../../platform/android/runtime'
import { playerView } from '../../piano/workspace'
import { useSheet } from '../Practice/SheetPanel'
import { usePractice, type PracticeView } from '../../practice/practiceMode'
import { t } from '../../utils/i18n'

export function playerViews() {
  const views: Record<PracticeView | 'pdf', { name: string; icon: LucideIcon; tip: string }> = {
    pdf: { name: t`PDF`, icon: FileText, tip: t`Open a PDF alongside the song.` },
    letters: { name: t`Letter notes`, icon: Type, tip: t`Follow the notes by name.` },
    keyboard: { name: t`Keyboard only`, icon: PianoView, tip: t`Hide the falling notes.` },
    video: { name: t`Video reference`, icon: Video, tip: t`Follow a local video with the song.` },
    roll: { name: t`Waterfall`, icon: Columns3, tip: t`The notes fall onto the keyboard.` },
    split: {
      name: t`Split`,
      icon: SquareAxisHorizontal,
      tip: t`The score above, the piano roll below it, half and half.`,
    },
    score: { name: t`Sheet music`, icon: SixteenthNotes, tip: t`The notes written out, a page at a time.` },
  }
  return views
}

export function useWorkspaceView() {
  const compact = useCompactAndroidLayout()
  const view = usePractice(s => s.view)
  const trial = usePractice(s => s.active && s.trial)
  const pdf = useSheet(s => s.open)
  return { compact, ...playerView(view, compact, trial, pdf) }
}

export function selectView(view: PracticeView | 'pdf') {
  useSheet.setState({ open: view === 'pdf' })
  if (view !== 'pdf') usePractice.setState({ view })
}
