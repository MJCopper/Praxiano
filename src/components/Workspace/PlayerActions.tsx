import { SyncIndicator } from '../../sync/SyncPanel'
import { SlidersVertical, SlidersHorizontal } from 'lucide-react'
import { useStore } from '../../store'
import { useMidiSettings } from '../../store/midiSettings'
import { t } from '../../utils/i18n'
import { IconAction } from './Controls'
import { PlayerMenu } from './PlayerMenu'
import { OutputButton } from '../Transport/OutputButton'
import { MidiInputButton } from '../Transport/MidiInputButton'

export function PlayerActions({ compact = false }: { compact?: boolean }) {
  return (
    <>
      <PlayerMenu />
      <MixerButton />
      <OutputButton compact={compact} />
      <InstrumentButton />
      <MidiInputButton compact={compact} />
      <SyncIndicator compact />
    </>
  )
}

export function InstrumentButton() {
  const external = useStore((s) => s.audioEngine === 'external')
  const vstMode = useMidiSettings((s) => s.vstMode)
  const ready = useMidiSettings(
    (s) => s.externalConnected && !s.vstLoading && s.externalOutput?.startsWith('vst3:'),
  )
  const vst = window.electronAPI?.vst
  if (!external || !vstMode || !ready || !vst?.command || !navigator.userAgent.includes('Windows')) return null

  return (
    <IconAction
      label={t`Instrument`}
      title={t`Instrument editor`}
      onClick={() => vst.command('editor')}
    >
      <SlidersVertical size={20} />
    </IconAction>
  )
}

function MixerButton() {
  const loaded = useStore(s => !!s.midi)
  const open = useStore(s => s.mixerOpen)
  return (
    <IconAction label={t`Mixer`} title={t`Console Mixer`} disabled={!loaded}
      aria-pressed={open} onClick={() => useStore.getState().setMixerOpen(!open)}>
      <SlidersHorizontal />
    </IconAction>
  )
}
