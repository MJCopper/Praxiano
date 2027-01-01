import LibraryManager from '../../components/LibraryManager'
import { invalidateSyncedHistory } from '../../practice/history'
import { summaryText, type Policy, type Summary } from '../../practice/songImport'
import { useLessonFilter } from '../../components/Practice/LessonFilter'
import LessonVersions from '../../components/Practice/LessonVersions'
import ResumeLesson from '../../components/Practice/ResumeLesson'
import { memo, useDeferredValue, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Folder, FolderOpen, ListPlus, Pencil, Trash2, X } from 'lucide-react'
import { useStore } from '../../store'
import type { LibraryFile } from '../../types'
import { t } from '../../utils/i18n'
import { openSongByPath } from '../../utils/queueControl'
import { usePlayback } from '../../hooks/usePlayback'
import { importAndroidLibrary, updateAndroidLastSong } from './bridge'
import { basename, dirname } from './path'

const sortNames = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

type LibraryIndex = {
  byFolder: Map<string, LibraryFile[]>
  entries: { file: LibraryFile; searchName: string }[]
  folders: Map<string, string[]>
  destinations: string[]
}
const libraryIndexes = new WeakMap<LibraryFile[], { root: string; index: LibraryIndex }>()

function libraryIndex(files: LibraryFile[], root: string): LibraryIndex {
  const cached = libraryIndexes.get(files)
  if (cached?.root === root) return cached.index
  const byFolder = new Map<string, LibraryFile[]>()
  const folderChildren = new Map<string, Set<string>>()
  const sorted = [...files].sort((a, b) => sortNames.compare(a.name, b.name) || sortNames.compare(a.path, b.path))
  const entries = sorted.map(file => {
    const directory = file.path.slice(0, file.path.lastIndexOf('/'))
    let siblings = byFolder.get(directory)
    if (!siblings) { siblings = []; byFolder.set(directory, siblings) }
    siblings.push(file)
    return { file, searchName: file.name.toLocaleLowerCase() }
  })
  const destinations = new Set([root])
  for (const directory of byFolder.keys()) {
    for (let path = directory; path.startsWith(root + '/') && !destinations.has(path);) {
      destinations.add(path)
      const separator = path.lastIndexOf('/')
      const ancestor = path.slice(0, separator)
      let children = folderChildren.get(ancestor)
      if (!children) { children = new Set(); folderChildren.set(ancestor, children) }
      children.add(path.slice(separator + 1))
      path = ancestor
    }
  }
  const folders = new Map([...folderChildren].map(([path, children]) => [path, [...children].sort(sortNames.compare)]))
  const index = { byFolder, entries, folders, destinations: [...destinations].sort(sortNames.compare) }
  libraryIndexes.set(files, { root, index })
  return index
}

const ROW_HEIGHT = 56
const BUFFER_ROWS = 6
const EDIT_HEIGHT = 152
const scrollBand = (top: number) => Math.max(0, Math.floor(top / ROW_HEIGHT)) * ROW_HEIGHT

function LibraryRows({ folders, songs, editing, folderRow, songRow, empty }: {
  folders: string[]
  songs: LibraryFile[]
  editing: string | null
  folderRow: (name: string) => ReactNode
  songRow: (file: LibraryFile) => ReactNode
  empty: ReactNode
}) {
  const list = useRef<HTMLDivElement>(null)
  const edit = useRef<HTMLDivElement>(null)
  const [viewport, setViewport] = useState({ top: 0, height: ROW_HEIGHT * 10 })
  const [editHeight, setEditHeight] = useState(EDIT_HEIGHT)
  const [focused, setFocused] = useState<number | null>(null)
  const editSong = useMemo(() => editing ? songs.findIndex(file => file.path === editing) : -1, [editing, songs])
  const editRow = editSong < 0 ? -1 : folders.length + editSong
  const count = folders.length + songs.length
  const extra = editRow < 0 ? 0 : editHeight - ROW_HEIGHT

  useLayoutEffect(() => {
    const element = list.current
    if (!element) return
    const measure = () => {
      const top = scrollBand(element.scrollTop), height = element.clientHeight
      setViewport(previous => previous.top === top && previous.height === height ? previous : { top, height })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    const element = edit.current
    if (!element) return
    const measure = () => setEditHeight(Math.ceil(element.getBoundingClientRect().height))
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [editRow, editing])

  const rowAt = (y: number) => {
    if (editRow >= 0 && y >= editRow * ROW_HEIGHT) {
      if (y < editRow * ROW_HEIGHT + editHeight) return editRow
      y -= extra
    }
    return Math.floor(y / ROW_HEIGHT)
  }
  const start = Math.max(0, rowAt(viewport.top) - BUFFER_ROWS)
  const end = Math.min(count, rowAt(viewport.top + viewport.height + ROW_HEIGHT) + BUFFER_ROWS + 1)
  const mounted = new Set<number>()
  for (let row = start; row < end; row++) mounted.add(row)
  // Keep the edit form and any focused control mounted even if scrolled away.
  if (editRow >= 0) mounted.add(editRow)
  if (focused !== null && focused < count) mounted.add(focused)

  return (
    <div className="android-library-list" ref={list} onScroll={event => {
      const top = scrollBand(event.currentTarget.scrollTop)
      setViewport(previous => previous.top === top ? previous : { ...previous, top })
    }}>
      {!count ? empty : (
        <div style={{ position: 'relative', height: count * ROW_HEIGHT + extra }}>
          {[...mounted].sort((a, b) => a - b).map(row => {
            const file = songs[row - folders.length]
            const child = folders[row]
            return <div
              key={file ? file.path : child}
              ref={row === editRow ? edit : undefined}
              className={row === editRow ? 'android-library-edit-row' : 'android-library-window-row'}
              style={{ position: 'absolute', insetInline: 0, top: row * ROW_HEIGHT + (editRow >= 0 && row > editRow ? extra : 0), height: row === editRow ? undefined : ROW_HEIGHT }}
              onFocusCapture={() => setFocused(row)}
              onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null) }}
            >
              {file ? songRow(file) : folderRow(child)}
            </div>
          })}
        </div>
      )}
    </div>
  )
}

function AndroidLibrary() {
  const open = useStore(s => s.settingsPanelOpen)
  const files = useStore(s => s.settingsPanelOpen ? s.libraryFiles : null)
  const root = useStore(s => s.libraryFolder) ?? '/Library'
  const queue = useStore(s => s.settingsPanelOpen ? s.queue.paths : null)
  const { stop } = usePlayback()
  const [folder, setFolder] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [destination, setDestination] = useState(root)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const close = () => useStore.getState().setSettingsPanelOpen(false)
  const parent = folder ?? root
  const prefix = parent + '/'
  const searching = useDeferredValue(query.trim().toLocaleLowerCase())
  const queued = useMemo(() => new Set(queue), [queue])
  const lesson = useLessonFilter(open)
  const index = useMemo(() => open && files ? libraryIndex(files, root) : null, [files, root, open])
  const songs = useMemo(() => {
    if (!index) return []
    if (!searching && !lesson.active) return index.byFolder.get(parent) ?? []
    const matches: LibraryFile[] = []
    for (const entry of index.entries) if (entry.searchName.includes(searching) && lesson.matches(entry.file)) matches.push(entry.file)
    return matches
  }, [index, parent, searching, lesson.matches, lesson.active])
  const [decision, setDecision] = useState<{ summary: Summary; resolve: (p: Policy) => void }>()
  useLayoutEffect(() => {
    if (decision && !index) decision.resolve('cancel')
  }, [decision, index])
  if (!index) return null
  const subfolders = searching || lesson.active ? [] : index.folders.get(parent) ?? []

  const refresh = async () => {
    useStore.getState().setLibraryFiles(await window.electronAPI.scanMidiFolder(root))
  }
  const run = (action: () => Promise<void>) => {
    setError('')
    setNotice('')
    setBusy(true)
    void action().catch(err => setError(err instanceof Error ? err.message : String(err))).finally(() => setBusy(false))
  }
  const importSongs = (directory: boolean) => run(async () => {
    const result = await importAndroidLibrary(directory, summary => new Promise(resolve => {
      setDecision({ summary, resolve: policy => { setDecision(undefined); resolve(policy) } })
    }))
    if (result.moves.length) useStore.getState().remapLibraryPaths(result.moves)
    result.paths.forEach(invalidateSyncedHistory)
    if (result.paths.length) await refresh()
    if (result.imported || result.existing || result.failed || result.skipped) {
      setNotice(t`Imported: ${result.imported}. Already in Library: ${result.existing}. Failed: ${result.failed}. Skipped: ${result.skipped}.`)
    }
  })
  const songRow = (file: LibraryFile) => editing === file.path ? (
    <form key={file.path} className="android-song-row android-song-edit" onSubmit={event => {
      event.preventDefault()
      run(async () => {
        let newPath = file.path
        if(!window.confirm("Save changes to "+file.name+"?"))return
        const relink = (oldPath: string, nextPath: string) => {
          const state = useStore.getState()
          state.remapLibraryPaths([{ oldPath, newPath: nextPath }])
          updateAndroidLastSong(oldPath, nextPath)
        }
        try {
          if (name.trim() !== file.name) {
            const result = await window.electronAPI.renameLibraryFile(file.path, name.trim())
            if (!result.ok || !result.newPath) throw new Error(result.reason ?? t`Could not rename the song`)
            newPath = result.newPath
            relink(file.path, newPath)
          }
          if (destination !== dirname(newPath)) {
            const [move] = await window.electronAPI.moveLibraryFiles([newPath], destination, null)
            if (move) relink(move.oldPath, move.newPath)
          }
        } catch (error) {
          if (newPath !== file.path) {
            setEditing(newPath)
            setName(basename(newPath))
            await refresh()
          }
          throw error
        }
        setEditing(null)
        await refresh()
      })
    }}>
      <input aria-label={t`New name`} value={name} onChange={event => setName(event.target.value)} autoFocus required />
      <label>{t`Move to folder`}
        <select value={destination} onChange={event => setDestination(event.target.value)}>
          {index.destinations.map(path =>
            <option key={path} value={path}>{path === root ? t`Library` : path.slice(root.length + 1)}</option>)}
        </select>
      </label>
      <button disabled={busy}>{t`Save`}</button>
      <button type="button" onClick={() => setEditing(null)}>{t`Cancel`}</button>
    </form>
  ) : (
    <div key={file.path} className="android-song-row">
      <button className="android-song-title" disabled={busy} onClick={() => run(async () => {
        const result = await openSongByPath(file.path)
        if (result === 'opened') close()
        if (result === 'failed') throw new Error(t`Could not open ${file.name}`)
      })}>
        <span data-hint={file.name}>{file.name}</span>
        {searching && <small>{dirname(file.path).slice(root.length + 1) || t`Library`}</small>}
      </button>
      <button type="button" aria-label={t`Add to practice queue: ${file.name}`} disabled={busy || queued.has(file.path)} onClick={() => {
        const state = useStore.getState()
        state.setQueueEnabled(true)
        state.queueAdd([file.path])
        setNotice(t`Added to practice queue`)
      }}><ListPlus size={18} /></button>
      <button type="button" aria-label={t`Rename or move ${file.name}`} disabled={busy} onClick={() => {
        setName(file.name)
        setDestination(dirname(file.path))
        setEditing(file.path)
      }}><Pencil size={17} /></button>
      <button type="button" aria-label={t`Delete ${file.name}`} disabled={busy} onClick={() => {
        if (!window.confirm(t`Move "${file.name}" to the Recycle Bin on all synced devices?`)) return
        run(async () => {
          const row = (await window.electronAPI.syncLocal('inventory')).find((s:any)=>s.absolute===file.path)
          await window.electronAPI.syncLocal('manage',{op:'trash',items:[{path:file.path,digest:row.digest}]})
          const state = useStore.getState()
          state.queueRemove(file.path)
          if ((state.midi as { _filePath?: string } | null)?._filePath === file.path) {
            stop()
            state.setMidi(null)
          }
          updateAndroidLastSong(file.path)
          await refresh()
        })
      }}><Trash2 size={17} /></button>
    </div>
  )
  return (
    <section className="android-library" aria-label={t`Song library`} aria-busy={busy}>
      {decision && <dialog ref={node => { if (node && !node.open) node.showModal() }}
        style={{ background: '#14181e', color: 'white', border: '1px solid #475261', borderRadius: 12, maxWidth: '90vw', margin: 'auto' }}
        onCancel={() => decision.resolve('cancel')}>
        <strong>Import songs</strong>
        <p>{summaryText(decision.summary)}</p>
        {!!(decision.summary.changed + decision.summary.renamed) &&
          <p>Updates keep practice history. Changed arrangements start with a fresh checkpoint.</p>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button onClick={() => decision.resolve('update')}>{decision.summary.changed + decision.summary.renamed ? 'Update existing' : 'Import'}</button>
          {!!(decision.summary.changed + decision.summary.renamed) && <>
            <button onClick={() => decision.resolve('both')}>Keep both</button>
            <button onClick={() => decision.resolve('skip')}>Skip existing</button>
          </>}
          <button onClick={() => decision.resolve('cancel')}>Cancel</button>
        </div>
      </dialog>}
      <div className="android-library-header">
        <input aria-label={t`Search library`} type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={t`Search songs`} />
        <button aria-label={t`Close library`} onClick={close}><X size={20} /></button>
      </div>
      <div className="android-library-header android-library-actions">
        <LibraryManager refresh={refresh}/>
        <button disabled={busy} onClick={() => importSongs(false)}><FolderOpen size={18} />{t`Import files`}</button>
        <button disabled={busy} onClick={() => importSongs(true)}><Folder size={18} />{t`Import folder`}</button>
      </div>
      {lesson.controls}
      {!searching && !folder && <ResumeLesson />}
      {!searching && <LessonVersions />}
      {!searching && folder && <button className="android-library-parent" onClick={() => setFolder(dirname(folder) === root ? null : dirname(folder))}>
        {t`Parent folder`} · {basename(folder)}
      </button>}
      {error && <p role="alert">{error}</p>}
      {(busy || notice) && <p role="status">{busy ? t`Working…` : notice}</p>}
      <LibraryRows
        key={JSON.stringify([parent, searching, songs.length])}
        folders={subfolders}
        songs={songs}
        editing={editing}
        folderRow={child => (
          <div className="android-song-row">
            <button className="android-song-title" onClick={() => setFolder(prefix + child)}><Folder size={18} /><span data-hint={child}>{child}</span></button>
          </div>
        )}
        songRow={songRow}
        empty={!busy && <p>{searching ? t`No songs match your search.` : t`No songs here yet. Import MIDI files to get started.`}</p>}
      />

    </section>
  )
}

export default memo(AndroidLibrary)
