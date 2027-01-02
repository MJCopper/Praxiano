import { SlidersVertical, SlidersHorizontal } from 'lucide-react'
import { useStore } from '../../store'
import { useMidiSettings } from '../../store/midiSettings'
import { t } from '../../utils/i18n'
import { IconAction } from './Controls'
import { OutputButton } from '../Transport/OutputButton'
import { MidiInputButton } from '../Transport/MidiInputButton'

export function PlayerActions({ close, openMixer, browsing }: { close: () => void; openMixer?: () => void; browsing?: boolean }) {
  const loaded = useStore(s => !!s.midi)
  const open = useStore(s => s.mixerOpen)
  return (
    <div className="ws-menu-grid ws-menu-audio" role="group" aria-label={t`Audio`}>
      <OutputButton close={close} />
      <MidiInputButton close={close} />
      {!browsing && <button type="button" data-hint={t`Console Mixer`} disabled={!loaded} aria-pressed={open}
        onClick={() => {
          close()
          if (openMixer) openMixer()
          else useStore.getState().setMixerOpen(!open)
        }}>
        <SlidersHorizontal size={18} />{t`Mixer`}
      </button>}
      <InstrumentButton close={close} />
    </div>
  )
}

export function InstrumentButton({ close, root }: { close?: () => void; root?: boolean }) {
  const external = useStore((s) => s.audioEngine === 'external')
  const vstMode = useMidiSettings((s) => s.vstMode)
  const ready = useMidiSettings(
    (s) => s.externalConnected && !s.vstLoading && s.externalOutput?.startsWith('vst3:'),
  )
  const vst = window.electronAPI?.vst
  if (!external || !vstMode || !ready || !vst?.command || !navigator.userAgent.includes('Windows')) return null

  if (close) return (
    <button type="button" data-hint={t`Instrument editor`} onClick={() => { close(); void vst.command('editor') }}>
      <SlidersVertical size={root ? 19 : 18} />{root ? t`VST Instrument` : t`Instrument`}
    </button>
  )
  return (
    <IconAction
      label={t`Instrument`}
      hint={t`Instrument editor`}
      onClick={() => vst.command('editor')}
    >
      <SlidersVertical size={20} />
    </IconAction>
  )
}
