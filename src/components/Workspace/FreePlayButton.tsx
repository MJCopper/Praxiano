import { PianoEngine } from '../../piano/PianoEngine'
import { Piano } from 'lucide-react'
import { usePianoMode } from '../../piano/usePianoTransport'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import { IconAction } from './Controls'

export const closePlayerSong = PianoEngine.freePlay

export function FreePlayButton({ onClosed }: { onClosed?: () => void }) {
  const editing = useStore(s => s.noteEditorActive)
  const mode = usePianoMode()
  if (mode.name !== 'play' || editing) return null
  return (
    <IconAction label={t`Free Play`} title={t`Close the current song and play freely`}
      onClick={async () => { if (await closePlayerSong()) onClosed?.() }}>
      <Piano size={19} />
    </IconAction>
  )
}
