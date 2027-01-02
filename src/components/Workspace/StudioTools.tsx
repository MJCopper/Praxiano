import {
  AudioLines,
  BookOpen,
  CircleDot,
  FileMusic,
  FolderOpen,
  Library,
  ListMusic,
  Piano,
  Video,
  type LucideIcon,
} from 'lucide-react'
import { formatTime } from '../../utils/midiParser'
import { useState } from 'react'
import { useMidiFile } from '../../hooks/useMidiFile'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import { Action } from './Controls'
import { visit } from './navigation'

export function studioTools() {
  return {
    record: { label: t`Record MIDI`, icon: CircleDot },
    audio: { label: t`Transcribe to MIDI`, icon: AudioLines },
    bank: { label: t`Build SoundFont`, icon: Piano },
    video: { label: t`Piano video`, icon: Video },
    hands: { label: t`Lesson editor`, icon: BookOpen },
    arrange: { label: t`Create lessons and simplify chords`, icon: ListMusic },
    letters: { label: t`Letter sheets`, icon: FileMusic },
    tutorial: { label: t`Tutorial`, icon: BookOpen },
  }
}

export type StudioTool = keyof ReturnType<typeof studioTools>

export function ToolAction({
  icon: Icon,
  label,
  disabled,
  run,
}: {
  icon: LucideIcon
  label: string
  disabled?: boolean
  run: () => void
}) {
  return (
    <Action disabled={disabled} onClick={run}>
      <Icon size={18} />
      <span>{label}</span>
    </Action>
  )
}

export function StudioSong() {
  const midi = useStore((s) => s.midi)
  const name = midi?.fileName
  const { openFileWithError } = useMidiFile()
  const [failed, setFailed] = useState(false)
  const [opening, setOpening] = useState(false)
  async function open() {
    setOpening(true)
    setFailed(false)
    try {
      await openFileWithError(() => setFailed(true))
    } finally {
      setOpening(false)
    }
  }
  return (
    <div className="ws-studio-song">
      <div>
        <strong data-hint={name}>{name || t`Choose a song`}</strong>
        {midi && (
          <small>
            {formatTime(midi.duration)} · {t`Tracks · ${midi.tracks.length}`}
          </small>
        )}
        {!name && <small>{t`Open a song to make lessons or export a copy.`}</small>}
        {failed && <small role="alert">{t`Could not open the song.`}</small>}
      </div>
      <Action disabled={opening} onClick={() => visit('learn')}>
        <Library size={17} />
        {t`Library`}
      </Action>
      <Action primary={!name} disabled={opening} onClick={open}>
        <FolderOpen size={17} />
        {t`Open file`}
      </Action>
    </div>
  )
}

export function ToolHeading({ tool }: { tool: string }) {
  const song = useStore((s) => s.midi?.fileName)
  const tools = studioTools()
  if (!Object.hasOwn(tools, tool)) return null
  const { label, icon: Icon } = tools[tool as StudioTool]
  return (
    <h2 className="ws-tool-title">
      <Icon size={20} />
      {label}
      {song && (tool === 'arrange' || tool === 'hands' || tool === 'video' || tool === 'letters') && (
        <small data-hint={song}>{song}</small>
      )}
    </h2>
  )
}
