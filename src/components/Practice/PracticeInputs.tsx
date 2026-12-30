import { Minus, Plus } from 'lucide-react'
import { useState } from 'react'
import { useMic } from '../../practice/acoustic'
import { useStore } from '../../store'
import { useComputerPiano } from '../../store/computerPiano'
import { useMidiSettings } from '../../store/midiSettings'
import { modelName } from '../../utils/midiDeviceNames'
import { t } from '../../utils/i18n'
import { MicrophoneControl } from './Microphone'
import './practiceInputs.css'

export function useInputName() {
  const mic = useMic((s) => s.enabled)
  const computer = useComputerPiano((s) => s.enabled)
  const devices = useMidiSettings((s) => s.devices)
  const selected = useMidiSettings((s) => s.selectedDevices)
  const mode = useMidiSettings((s) => s.listenMode)
  const listening = devices.filter((d) => d.connected && (mode === 'all' || selected.includes(d.key)))
  if (mic) return t`Microphone`
  if (computer) return t`Computer keyboard`
  if (!listening.length) return t`On-screen keyboard`
  if (listening.length === 1) return modelName(listening[0].key) || listening[0].name
  return mode === 'all' ? t`Every keyboard` : t`${listening.length} MIDI keyboards`
}

export function QuickInputs({ close }: { close: () => void }) {
  const name = useInputName()
  const [open, setOpen] = useState(false)
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {t`Input`} · {name}
      </summary>
      {open && <PracticeInputs close={close} />}
    </details>
  )
}

export function PracticeInputs({ close }: { close: () => void }) {
  const devices = useMidiSettings((s) => s.devices).filter((d) => d.connected)
  const selected = useMidiSettings((s) => s.selectedDevices)
  const all = useMidiSettings((s) => s.listenMode) === 'all'
  const mic = useMic((s) => s.enabled)
  const computer = useComputerPiano((s) => s.enabled)
  const octave = useComputerPiano((s) => s.octave)
  function playOn(key: string | null) {
    const m = useMidiSettings.getState()
    if (key === null) m.set({ listenMode: 'all' })
    else {
      m.set({ listenMode: 'selected', selectedDevices: [key] })
      useMidiSettings.setState({ activeDevice: key })
    }
    close()
  }
  return (
    <div className="practice-inputs">
      <div className="input-heading">{t`Play on`}</div>
      <small>{t`You can also play the on-screen keyboard.`}</small>
      <button
        disabled={mic}
        aria-pressed={computer}
        onClick={() => useComputerPiano.setState({ enabled: !computer })}
      >{t`Computer keyboard`}</button>
      {computer && (
        <div className="input-octave" role="group" aria-label={t`Octave`}>
          <button
            disabled={mic || octave <= 0}
            aria-label={t`Lower octave`}
            onClick={() => useComputerPiano.setState({ octave: octave - 1 })}
          >
            <Minus size={16} />
          </button>
          <output>{t`Octave ${octave}`}</output>
          <button
            disabled={mic || octave >= 7}
            aria-label={t`Raise octave`}
            onClick={() => useComputerPiano.setState({ octave: octave + 1 })}
          >
            <Plus size={16} />
          </button>
        </div>
      )}
      <div className="input-heading">{t`MIDI keyboards`}</div>
      {!devices.length && <small>{t`No MIDI keyboard connected.`}</small>}
      {(devices.length > 1 || (!all && devices.length === 1)) && (
        <button disabled={mic} aria-pressed={all} onClick={() => playOn(null)}>{t`Every keyboard`}</button>
      )}
      {devices.map((d) => (
        <button
          key={d.key}
          disabled={mic}
          aria-pressed={all ? devices.length === 1 : selected.includes(d.key)}
          onClick={() => playOn(d.key)}
        >
          {modelName(d.key) || d.name}
        </button>
      ))}
      <button
        onClick={() => {
          close()
          useStore.getState().openSettingsWindow('midi')
        }}
      >{t`MIDI keyboard settings`}</button>
      <div className="input-heading">{t`Microphone`}</div>
      <MicrophoneControl />
    </div>
  )
}
