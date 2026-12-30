import { ToolbarLabel } from './ToolbarLabel'
import { useComputerPiano } from '../../store/computerPiano'
import { useStore } from '../../store'
import { useMidiSettings } from '../../store/midiSettings'
import { shortName } from '../../utils/midiDeviceNames'
import { t } from '../../utils/i18n'
import MidiIcon from '../MidiIcon'
import Tooltip from '../Tooltip'

export function MidiInputButton({ compact = false }: { compact?: boolean }) {
  const computerKeyboard = useComputerPiano(s => s.enabled)
  const midiDeviceConnected = useStore((s) => s.midiDeviceConnected)
  const midiDeviceName = useStore((s) => s.midiDeviceName)
  const midiActiveKey = useMidiSettings((s) => s.activeDevice)
  const midiOthers = useMidiSettings((s) => s.devices.filter(d => d.connected && d.key !== s.activeDevice).map(d => d.name).join(', '))
  const label = computerKeyboard ? t`QWERTY` : midiDeviceConnected ? shortName(midiActiveKey || midiDeviceName) : t`No keyboard`
  return (
    <Tooltip
      title={computerKeyboard ? t`Computer keyboard` : midiDeviceConnected ? midiDeviceName : t`No connected keyboards`}
      description={computerKeyboard ? t`Click to change keyboard settings.` : midiDeviceConnected
        ? (midiOthers ? t`Also connected: ${midiOthers}` + '\n' + t`Click for MIDI keyboard settings.` : t`Ready to play. Click for MIDI keyboard settings.`)
        : t`Connect one by USB. Click to \nopen MIDI keyboard settings.`}
      placement="bottom"
      wrapperStyle={{ flexShrink: 0 }}
    >
      <button className={`app-no-drag toolbar-icon-action${compact ? " toolbar-compact-endpoint" : ""}`} data-tour={compact ? undefined : 'midi-keyboard'} onClick={() => useStore.getState().openSettingsWindow('midi')} aria-label={t`MIDI keyboard: ${label}`}
        style={{ color: midiDeviceConnected ? 'var(--topbar-midi-on)' : 'var(--topbar-midi-off)' }}>
        <MidiIcon size={20} />
        <ToolbarLabel>{label}</ToolbarLabel>
      </button>
    </Tooltip>
  )
}
