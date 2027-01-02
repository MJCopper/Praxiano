import { catalogueDirectory } from '../../utils/libraryIndex'
import { ArrangementPicker } from '../../components/SettingsPanel/ArrangementPicker'
import { arrangementIndex, songLabel } from '../../utils/arrangementIndex'
import { replaceRoutineSong } from '../../components/SettingsPanel/LibraryDrawer'
import { useCourse } from '../../store/curriculum'
import { Info } from 'lucide-react'
import { songDetails } from '../../components/Workspace/navigation'
import { LyricsMark } from '../../components/SettingsPanel/LibrarySongName'
import LibraryManager from '../../components/LibraryManager'
import { useLessonFilter } from '../../components/Practice/LessonFilter'
import ResumeLesson from '../../components/Practice/ResumeLesson'
import { memo, useDeferredValue, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Folder, ListPlus } from 'lucide-react'
import { useStore } from '../../store'
import type { LibraryFile } from '../../types'
import { t } from '../../utils/i18n'
import { openSongByPath } from '../../utils/queueControl'
import { basename, dirname } from './path'

const sortNames = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

type LibraryIndex = {
  byFolder: Map<string, LibraryFile[]>
  entries: { file: LibraryFile; searchName: string }[]
  folders: Map<string, string[]>
}
const libraryIndexes = new WeakMap<LibraryFile[], { root: string; index: LibraryIndex }>()

function libraryIndex(files: LibraryFile[], root: string): LibraryIndex {
  const cached = libraryIndexes.get(files)
  if (cached?.root === root) return cached.index
  const byFolder = new Map<string, LibraryFile[]>()
  const folderChildren = new Map<string, Set<string>>()
  const sorted = [...files].sort((a, b) => sortNames.compare(songLabel(a), songLabel(b)) || sortNames.compare(a.path, b.path))
  const directoryFor = catalogueDirectory(files)
  const entries = sorted.map(file => {
    const directory = directoryFor(file)
    let siblings = byFolder.get(directory)
    if (!siblings) { siblings = []; byFolder.set(directory, siblings) }
    siblings.push(file)
    return { file, searchName: [file.name,file.path,file.workTitle,file.searchTerms,file.arrangement,file.difficulty].join(' ').toLowerCase() }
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
  const index = { byFolder, entries, folders }
  libraryIndexes.set(files, { root, index })
  return index
}

const ROW_HEIGHT = 56
const BUFFER_ROWS = 6
let fileScroll = { key: '', top: 0 }
const scrollBand = (top: number) => Math.max(0, Math.floor(top / ROW_HEIGHT)) * ROW_HEIGHT

function LibraryRows({ scrollKey, folders, songs, folderRow, songRow, empty }: {
  scrollKey: string
  folders: string[]
  songs: LibraryFile[]
  folderRow: (name: string) => ReactNode
  songRow: (file: LibraryFile) => ReactNode
  empty: ReactNode
}) {
  const list = useRef<HTMLDivElement>(null)
  const [viewport, setViewport] = useState({ top: 0, height: ROW_HEIGHT * 10 })
  const [focused, setFocused] = useState<number | null>(null)
  const count = folders.length + songs.length

  useLayoutEffect(() => {
    const element = list.current
    if (!element) return
    if (fileScroll.key === scrollKey) element.scrollTop = fileScroll.top
    const measure = () => {
      const top = scrollBand(element.scrollTop), height = element.clientHeight
      setViewport(previous => previous.top === top && previous.height === height ? previous : { top, height })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [])

  const rowAt = (y: number) => {
    return Math.floor(y / ROW_HEIGHT)
  }
  const start = Math.max(0, rowAt(viewport.top) - BUFFER_ROWS)
  const end = Math.min(count, rowAt(viewport.top + viewport.height + ROW_HEIGHT) + BUFFER_ROWS + 1)
  const mounted = new Set<number>()
  for (let row = start; row < end; row++) mounted.add(row)
  if (focused !== null && focused < count) mounted.add(focused)

  return (
    <div className="android-library-list" ref={list} onScroll={event => {
      fileScroll = { key: scrollKey, top: event.currentTarget.scrollTop }
      const top = scrollBand(event.currentTarget.scrollTop)
      setViewport(previous => previous.top === top ? previous : { ...previous, top })
    }}>
      {!count ? empty : (
        <div style={{ position: 'relative', height: count * ROW_HEIGHT }}>
          {[...mounted].sort((a, b) => a - b).map(row => {
            const file = songs[row - folders.length]
            const child = folders[row]
            return <div
              key={file ? file.path : child}
              className={'android-library-window-row'}
              style={{ position: 'absolute', insetInline: 0, top: row * ROW_HEIGHT, height: ROW_HEIGHT }}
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
  const all = useStore(s => s.settingsPanelOpen ? s.libraryFiles : null)
  const hidden = useStore(s => s.hiddenLibraryFiles)
  const files = useMemo(() => {
    if (!all || !hidden.length) return all
    const excluded = new Set(hidden)
    return all.filter(f => !excluded.has(f.path))
  }, [all, hidden])
  const root = useStore(s => s.libraryFolder) ?? '/Library'
  const queue = useStore(s => s.settingsPanelOpen ? s.queue.paths : null)
  const folder = useCourse(s => s.filesFolder)
  const setFolder = (filesFolder: string | null) => useCourse.setState({ filesFolder })
  const query = useCourse(s => s.search)
  const setQuery = (search: string) => useCourse.setState({ search })
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const close = () => useStore.getState().setSettingsPanelOpen(false)
  const parent = folder ?? root
  const prefix = parent + '/'
  const searching = useDeferredValue(query.trim().toLowerCase())
  const queued = useMemo(() => new Set(queue), [queue])
  const lesson = useLessonFilter(searching)
  const tags = useStore(s => searching ? s.songTags : null)
  const index = useMemo(() => open && files ? libraryIndex(files, root) : null, [files, root, open])
  const matching = useMemo(() => {
    if (!index) return []
    if (!searching && !lesson.active) return index.byFolder.get(parent) ?? []
    const matches: LibraryFile[] = []
    for (const {file, searchName} of index.entries) {
      if (searching && !searchName.includes(searching) && !lesson.entries?.get(file.path)?.title.toLowerCase().includes(searching)
          && !tags?.[file.path]?.some(tag => tag.toLowerCase().includes(searching))) continue
      if (lesson.matches(file)) matches.push(file)
    }
    return lesson.sort(matches)
  }, [index, parent, searching, lesson.matches, lesson.active, lesson.entries, lesson.sort, tags])
  useLayoutEffect(() => {
    if (index && folder && !index.byFolder.has(folder) && !index.folders.has(folder))
      useCourse.setState({ filesFolder: null })
  }, [index, folder])
  const arrangements = useMemo(() => arrangementIndex(index && files ? files : []), [files,index])
  const songs = useMemo(() => arrangements.collapse(matching), [matching,arrangements])
  const [picking,setPicking] = useState<LibraryFile>()
  const choices = picking && arrangements.versions(picking)
  useLayoutEffect(() => { if (!open) setPicking(undefined) }, [open])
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
  const play = (file: LibraryFile) => run(async () => {
    if (replaceRoutineSong(file.path)) return
    const result = await openSongByPath(file.path)
    if (result === 'opened') close()
    if (result === 'failed') throw new Error(t`Could not open ${file.name}`)
  })
  const songRow = (file: LibraryFile) => {
    const versions = arrangements.versions(file)
    if (versions) return <div key={file.path} className="android-song-row">
      <button className="android-song-title" disabled={busy} aria-haspopup="dialog" onClick={() => setPicking(file)}>
        <span>{file.workTitle || file.name}</span>
        <small>{versions.length} {t`arrangements`} ›</small>
      </button>
    </div>
    return (
    <div key={file.path} className="android-song-row">
      <button className="android-song-title" disabled={busy} onClick={() => play(file)}>
        <span data-hint={file.name}>{songLabel(file)}<LyricsMark path={file.path} /></span>
        {searching && <small>{dirname(file.path).slice(root.length + 1) || t`Library`}</small>}
      </button>
      <button type="button" aria-label={t`Song details`} onClick={() => songDetails(file.path)}><Info size={17} /></button>
      <button type="button" aria-label={t`Add to practice queue: ${file.name}`} disabled={busy || queued.has(file.path)} onClick={() => {
        const state = useStore.getState()
        state.queueAdd([file.path])
        setNotice(t`Added to practice queue`)
      }}><ListPlus size={18} /></button>
    </div>
  )
  }
  return (
    <section className="android-library" aria-label={t`Song library`} aria-busy={busy}>
      <div className="android-library-header">
        <input aria-label={t`Search library`} type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={t`Search songs`} />

      </div>
      <div className="android-library-header android-library-actions">
        <LibraryManager refresh={refresh}/>
        {lesson.controls}
      </div>
      {!searching && !folder && <ResumeLesson />}
      {!lesson.active && folder && <button className="android-library-parent" onClick={() => setFolder(dirname(folder) === root ? null : dirname(folder))}>
        {t`Parent folder`} · {basename(folder)}
      </button>}
      {error && <p role="alert">{error}</p>}
      {(busy || notice) && <p role="status">{busy ? t`Working…` : notice}</p>}
      {choices && <ArrangementPicker files={choices} close={() => setPicking(undefined)} choose={play}/>}
      <LibraryRows
        key={JSON.stringify([parent, searching, songs.length])}
        scrollKey={JSON.stringify([parent, searching])}
        folders={subfolders}
        songs={songs}
        folderRow={child => (
          <div className="android-song-row">
            <button className="android-song-title" onClick={() => setFolder(prefix + child)}><Folder size={18} /><span data-hint={child}>{child}</span></button>
          </div>
        )}
        songRow={songRow}
        empty={!busy && <p>{lesson.active ? t`No matching files.` : t`Choose Manage library to import songs.`}</p>}
      />

    </section>
  )
}

export default memo(AndroidLibrary)
