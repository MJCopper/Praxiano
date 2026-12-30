import { Piano } from 'lucide-react'
import { stop } from '../../hooks/usePlayback'
import { usePractice } from '../../practice/practiceMode'
import { useStore } from '../../store'
import { cancelCountIn } from '../../utils/countInRunner'
import { t } from '../../utils/i18n'
import { confirmSongAway } from '../../utils/unsavedPrompt'
import { IconAction } from './Controls'

export async function closePlayerSong() {
  if (usePractice.getState().active) return false
  if (!await confirmSongAway(t`Save your changes before closing the song?`, t`Close Without Saving`, t`Save All & Close`)) return false
  if (usePractice.getState().active) return false
  cancelCountIn()
  stop()
  useStore.getState().resetAll()
  return true
}

export function FreePlayButton({ onClosed }: { onClosed?: () => void }) {
  const loaded = useStore(s => !!s.midi && !s.noteEditorActive)
  const practicing = usePractice(s => s.active)
  if (!loaded || practicing) return null
  return (
    <IconAction label={t`Free Play`} title={t`Close the current song and play freely`}
      onClick={async () => { if (await closePlayerSong()) onClosed?.() }}>
      <Piano size={19} />
    </IconAction>
  )
}
