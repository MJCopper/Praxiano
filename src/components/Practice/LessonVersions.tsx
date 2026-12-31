import './lessonLibrary.css'
import { useCourse } from '../../store/curriculum'
import { grades } from '../../practice/curriculum'
import { linkLessons, useLessonIndex } from '../../store/lessonIndex'
import { useMemo, useState, useRef } from 'react'
import { useStore } from '../../store'
import { openSongByPath } from '../../utils/queueControl'
import { t } from '../../utils/i18n'

const suffix = / - (Simple|Easy|Medium|Hard|Lesson)\.midi?$/i

// Include the directory and artist in the match. Never rewrite or transpose files.
function versions(path: string | undefined, files: readonly { path: string }[]) {
  const current = path?.match(suffix)
  if (!path || !current) return []
  const prefix = path.slice(0, current.index)
  return files.flatMap((file) => {
    if (file.path === path || !file.path.startsWith(prefix)) return []
    const match = file.path.slice(prefix.length).match(suffix)
    return match?.index === 0 ? [{ path: file.path, label: match[1] }] : []
  })
}

export default function LessonVersions() {
  const path = useStore((s) => s.midi?._filePath)
  return path ? <VersionsForSong key={path} path={path} /> : null
}

function VersionsForSong({ path }: { path: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const files = useStore((s) => s.libraryFiles)
  const links = useLessonIndex((s) => s.links)
  const ready = useLessonIndex((s) => s.ready)
  const [query, setQuery] = useState('')
  const linked = links[path]
  const catalogue = useCourse((s) => s.items)
  const other = useMemo(() => {
    if (linked && files.some((f) => f.path === linked))
      return [{ path: linked, label: linked.split(/[\\/]/).pop() }]
    const entry = catalogue.find((i) => i.path === path)
    if (!entry) return versions(path, files).filter((item) => !links[item.path])
    const paths = new Set(files.map((f) => f.path))
    return catalogue
      .filter((i) => i.path !== path && paths.has(i.path) && !links[i.path] && i.group === entry.group)
      .sort((a, b) => a.level - b.level)
      .map((i) => ({ path: i.path, label: grades[i.level] }))
  }, [catalogue, path, files, links, linked])
  const candidates = useMemo(() => {
    const result: string[] = []
    const term = query.trim().toLowerCase()
    if (term)
      for (const file of files) {
        if (file.path !== path && !links[file.path] && file.path.toLowerCase().includes(term))
          result.push(file.path)
        if (result.length === 11) break
      }
    return result
  }, [query, files, path, links])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  async function choose(target: string) {
    setBusy(true)
    setError(false)
    try {
      const result = await openSongByPath(target)
      if (result === 'opened') useStore.getState().setSettingsPanelOpen(false)
      else if (result === 'failed') setError(true)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  async function pair(target?: string) {
    if (busy) return
    setBusy(true)
    try {
      await linkLessons(path, target)
      dialog.current?.close()
      setQuery('')
      setError(false)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  if (files.length < 2 && !linked) return null
  const name = (value: string) =>
    value
      .split(/[\\/]/)
      .pop()
      ?.replace(/\.midi?$/i, '')
  return (
    <div className="lesson-versions">
      {other.map((item) => (
        <button key={item.path} disabled={busy} data-hint={item.path} onClick={() => choose(item.path)}>
          {item.label}
        </button>
      ))}
      <button
        disabled={busy}
        aria-haspopup="dialog"
        onClick={() => {
          setError(false)
          dialog.current?.showModal()
        }}
      >{t`Pair versions`}</button>
      <dialog
        ref={dialog}
        className="lesson-pairing"
        aria-label={t`Pair versions`}
        onKeyDown={(e) => e.stopPropagation()}
        onClose={() => {
          setQuery('')
          setError(false)
        }}
      >
        <header>
          <strong>{t`Pair versions`}</strong>
          <button onClick={() => dialog.current?.close()}>{t`Close`}</button>
        </header>
        <div className="pair-current" data-hint={path}>
          {name(path)}
        </div>
        <input
          type="search"
          aria-label={t`Find another arrangement`}
          placeholder={t`Find another arrangement`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="pair-results">
          {linked && (
            <>
              <span>
                {t`Paired with`} · {name(linked)}
              </span>
              <button disabled={busy} onClick={() => pair()}>{t`Restore automatic pairing`}</button>
            </>
          )}
          {!query.trim() ? (
            <small>{t`Search by song, artist or folder. Select a result to pair the two versions.`}</small>
          ) : !candidates.length ? (
            <small role="status">{t`No matching unpaired lessons.`}</small>
          ) : null}
          {candidates.slice(0, 10).map((item) => (
            <button key={item} disabled={busy || !ready} onClick={() => pair(item)}>
              <strong>{name(item)}</strong>
              <small>{item}</small>
            </button>
          ))}
          {candidates.length > 10 && (
            <small>{t`Showing the first 10 matches. Narrow your search to see others.`}</small>
          )}
        </div>
        {error && <span role="alert">{t`Could not save this pairing.`}</span>}
      </dialog>
      {error && !dialog.current?.open && <span role="alert">{t`Could not load or save this version.`}</span>}
    </div>
  )
}
