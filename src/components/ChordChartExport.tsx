import { isAndroidApp } from '../platform/android/runtime'
import { useStore } from '../store'
import { t } from '../utils/i18n'
import { ContextMenuItem } from './ContextMenu'

// The desktop PDF exporter reads the stored MIDI, independently of playback.
export function ChordChartExport({ path, close, report }: {
  path: string
  close: () => void
  report: (message: string) => void
}) {
  if (isAndroidApp || !/\.(midi?|kar)$/i.test(path)) return null

  async function save() {
    close()
    const { noteNaming, accidentals, addTranscriptEntry } = useStore.getState()
    try {
      const result = await window.electronAPI.transcriptGenerate(path, noteNaming, accidentals)
      if (result.canceled) return
      if (!result.success || !result.path) throw Error(result.error || t`PDF generation failed`)
      const today = new Date()
      addTranscriptEntry({
        midiPath: path,
        transcriptPath: result.path,
        date: `${today.getDate()}. ${today.getMonth() + 1}. ${today.getFullYear()}`,
      })
    } catch (error) {
      report(error instanceof Error ? error.message : t`PDF generation failed`)
    }
  }

  return <ContextMenuItem onClick={() => void save()}>{t`Export chord chart (PDF)…`}</ContextMenuItem>
}
