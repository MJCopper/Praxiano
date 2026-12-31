import { useComputerPiano } from '../../store/computerPiano'
import { useStore } from '../../store'
import { useMidiSettings } from '../../store/midiSettings'
import { shortName } from '../../utils/midiDeviceNames'
import { t } from '../../utils/i18n'
import MidiIcon from '../MidiIcon'

export function MidiInputButton({ close }: { close: () => void }) {
  const computerKeyboard = useComputerPiano(s => s.enabled)
  const midiDeviceConnected = useStore((s) => s.midiDeviceConnected)
  const midiDeviceName = useStore((s) => s.midiDeviceName)
  const midiActiveKey = useMidiSettings((s) => s.activeDevice)
  const midiOthers = useMidiSettings((s) => s.devices.filter(d => d.connected && d.key !== s.activeDevice).map(d => d.name).join(', '))
  const label = computerKeyboard ? t`QWERTY` : midiDeviceConnected ? shortName(midiActiveKey || midiDeviceName) : t`No keyboard`
  return (
    <button type="button" data-hint={computerKeyboard ? label : [midiDeviceName, midiOthers].filter(Boolean).join(', ') || label}
      onClick={() => { close(); useStore.getState().openSettingsWindow('midi') }}>
      <MidiIcon size={18} />
      <span>{t`Input devices`}<small data-endpoint="midi">{label}</small></span>
    </button>
  )
}
