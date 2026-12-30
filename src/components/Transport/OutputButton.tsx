import { outputLabel } from '../../audio/outputLabel'
import { ToolbarLabel } from './ToolbarLabel'
import { Volume2 } from 'lucide-react'
import { useNativeAudio } from '../../audio/nativeClient'
import { useDefaultOutputName } from '../../hooks/useDefaultOutputName'
import { useStore } from '../../store'
import { useMidiSettings } from '../../store/midiSettings'
import { t } from '../../utils/i18n'
import Tooltip from '../Tooltip'

export function OutputButton({ compact = false }: { compact?: boolean }) {
  const engine = useStore(s => s.audioEngine)
  const defaultName = useDefaultOutputName()
  const nativeName = useNativeAudio(s => s.status?.deviceName)
  const nativePhase = useNativeAudio(s => s.phase)
  const vstMode = useMidiSettings(s => s.vstMode)
  const vstName = useMidiSettings(s => s.vstName)
  const external = useMidiSettings(s => s.externalOutput)
  const externalConnected = useMidiSettings(s => s.externalConnected)
  const gmOutput = useMidiSettings(s => s.gmOutput)
  const gmPresent = useMidiSettings(s => s.outputs.some(output => output.port === s.gmOutput))

  let endpoint = defaultName || t`Default audio device`
  let available = true
  if (engine === 'external') {
    endpoint = vstMode ? (vstName ? 'VST3 · ' + vstName : external ? 'VST3' : t`No VST3 instrument selected`) : external || t`No MIDI output selected`
    available = externalConnected
  } else if (engine === 'native') {
    available = nativePhase === 'running' && Boolean(nativeName)
    endpoint = available ? nativeName! : t`Low latency output unavailable`
  } else if (engine === 'gm' && gmOutput && gmPresent) {
    endpoint = gmOutput
  }

  return (
    <Tooltip title={t`Output: ${endpoint}`}
      description={available ? t`Click for output settings.` : t`Output unavailable. Click for output settings.`}
      placement="bottom" wrapperStyle={{ flexShrink: 0 }}>
      <button data-tour="audio-output" type="button" className={`app-no-drag toolbar-icon-action${compact ? " toolbar-compact-endpoint" : ""}`} onClick={() => useStore.getState().openSettingsWindow('audio')}
        aria-label={t`Output: ${endpoint}`}
        style={{ color: available ? 'var(--topbar-midi-on)' : 'var(--topbar-midi-off)' }}>
        <Volume2 size={20} />
        <ToolbarLabel>{outputLabel(engine, vstMode)}</ToolbarLabel>
      </button>
    </Tooltip>
  )
}
