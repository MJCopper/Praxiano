import { useTraining } from '../../practice/training'
import { PianoEngine } from '../../piano/PianoEngine'
import { usePianoMode } from '../../piano/usePianoTransport'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import { IconAction } from './Controls'

export const closePlayerSong = PianoEngine.freePlay

export function FreePlayButton({ onClosed }: { onClosed?: () => void }) {
  const trainingOpen = useTraining(s => s.open)
  const editing = useStore(s => s.noteEditorActive)
  const mode = usePianoMode()
  if (mode.name !== 'play' || editing || trainingOpen) return null
  return (
    <IconAction label={t`Free Play`} aria-label={t`Free Play`} hint={t`Close the current song and play freely`}
      onClick={async () => { if (await closePlayerSong()) onClosed?.() }}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10 11C8 7 5 5 1 4l3 6 3 2-2 1 5 2-1 5 3-2 3 2-1-5 5-2-2-1 3-2 3-6c-4 1-7 3-9 7V9l2-1-2-1a2 2 0 0 0-4 1Z" />
      </svg>
    </IconAction>
  )
}
