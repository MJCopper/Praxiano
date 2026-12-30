import { useCourse } from '../store/curriculum'
import { openSongByPath } from '../utils/queueControl'
import { useMemo, useState } from 'react'
import { FolderOpen } from 'lucide-react'
import { useMidiFile } from '../hooks/useMidiFile'
import { useStore } from '../store'
import { t } from '../utils/i18n'
import FreePlay from './PianoRoll/FreePlay'
import './freePlay.css'

export default function EmptyState({ mobile = false }: { mobile?: boolean }) {
  const [importError, setImportError] = useState('')
  const { openFile, openFileWithError } = useMidiFile()
  const items = useCourse((s) => s.items)
  const hidden = useStore((s) => s.hiddenLibraryFiles)
  const showHidden = useStore((s) => s.showHiddenLibraryFiles)
  const recent = useMemo(() => {
    const excluded = new Set(showHidden ? [] : hidden)
    return items
      .filter((i) => i.progress.last > 0 && !excluded.has(i.path) && !i.edit?.exclude)
      .sort((a, b) => b.progress.last - a.progress.last)
      .slice(0, 5)
  }, [items, hidden, showHidden])
  const [opening, setOpening] = useState(false)
  async function reopen(path: string) {
    if (!path || opening) return
    setOpening(true)
    setImportError('')
    try {
      const result = await openSongByPath(path, false)
      if (result !== 'opened' && result !== 'cancelled') setImportError(t`Could not open this file.`)
    } catch {
      setImportError(t`Could not open this file.`)
    } finally {
      setOpening(false)
    }
  }
  const effects = useStore((s) => s.hitEffectsEnabled)
  return (
    <div className="free-play" data-glow={effects}>
      <FreePlay />
      <div className="free-play-prompt">
        {mobile && <strong>{t`Free play`}</strong>}
        <button
          onClick={() => {
            setImportError('')
            if (mobile)
              void openFileWithError((e) =>
                setImportError(e instanceof Error ? e.message : t`Could not open this file.`),
              )
            else openFile()
          }}
        >
          <FolderOpen size={17} />
          {t`Open a file`}
          {!mobile && <kbd>Ctrl+O</kbd>}
        </button>
        {recent.length > 0 && (
          <select
            value=""
            disabled={opening}
            aria-label={t`Recently practised`}
            onChange={(e) => void reopen(e.target.value)}
          >
            <option value="">{t`Recently practised`}</option>
            {recent.map((i) => (
              <option value={i.path} key={i.path}>
                {i.path.split(/[\\/]/).pop()}
              </option>
            ))}
          </select>
        )}
        {importError && <span role="alert">{importError}</span>}
      </div>
    </div>
  )
}
