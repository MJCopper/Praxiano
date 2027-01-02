import { SyncPanel } from '../../../sync/SyncPanel'
import { Cloud } from 'lucide-react'
import { useStore } from '../../../store'
import { t } from '../../../utils/i18n'
import { simAvailable } from '../../../utils/midiSimulator'
import type { SettingDef } from '../types'

export function QueueTestPanel() {
  if (!simAvailable) return null
  return (
    <div style={{ marginTop: 12, padding: 8, border: '1px dashed var(--border2)', borderRadius: 4 }}>
      <div style={{ fontSize: 9, fontWeight: 600, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 6 }}>{t`Queue · test builds only`}</div>
      <button onClick={() => { useStore.getState().closeSettingsWindow(); useStore.setState({ songEndedAt: Date.now() }) }}
        style={{ padding: '3px 6px', borderRadius: 4, border: '1px dashed var(--border2)', background: 'transparent', color: 'var(--text-inactive)',
          fontSize: 10, fontFamily: 'var(--font-ui)', cursor: 'pointer' }}>{t`The open song just ended`}</button>
      <div style={{ marginTop: 4, fontSize: 9, color: 'var(--text-muted)', fontFamily: 'var(--font-ui)' }}>{t`Works when the open song is the queue's current one.`}</div>
    </div>
  )
}

// Dev mode: open a song exactly as a double click in the system would, through the same path
export function OpenWithTestPanel() {
  if (!simAvailable) return null
  const pick = async () => {
    await window.electronAPI.simulateOpenWith()
  }
  return (
    <div style={{ marginTop: 12, padding: 8, border: '1px dashed var(--border2)', borderRadius: 4 }}>
      <div style={{ fontSize: 9, fontWeight: 600, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 6 }}>{t`Double click · test builds only`}</div>
      <button onClick={() => { void pick() }}
        style={{ padding: '3px 6px', borderRadius: 4, border: '1px dashed var(--border2)', background: 'transparent', color: 'var(--text-inactive)',
          fontSize: 10, fontFamily: 'var(--font-ui)', cursor: 'pointer' }}>{t`Open a song as if double-clicked…`}</button>
    </div>
  )
}

export const LIBRARY_DEFS: SettingDef[] = [
  {id:'sync',icon:Cloud,kind:'choice',Control:SyncPanel},
]
