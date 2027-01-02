import { difficulties, workKey } from '../practice/arrangements'
import { musicXmlPath } from '../practice/midiLibrarySql'
import { TagsManager } from './SettingsPanel/LibraryTags'
import { clientPref, setClientPref } from '../utils/clientPrefs'
import { isAndroidApp } from '../platform/android/runtime'
import { t } from '../utils/i18n'
import { LyricsMark } from './SettingsPanel/LibrarySongName'
import { ChordChartExport } from './ChordChartExport'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ContextMenu, ContextMenuItem } from './ContextMenu'
import { createPortal } from 'react-dom'
import { FolderCog, X } from 'lucide-react'
import { useStore } from '../store'
import { scan } from '../store/curriculum'
import { linkLessons, useLessonIndex } from '../store/lessonIndex'
import { invalidateSyncedHistory, pendingHistoryWrites } from '../practice/history'
import { libraryGroups } from '../practice/libraryGroups'
import { checkRelative, leaf, parent } from '../practice/libraryManager'
import { describe, checkReplacement, summaryText, type Summary, type Policy, type Lesson } from '../practice/songImport'
import { syncChanged } from '../sync/changes'
import type { LocalSong } from '../sync/local'
import { base64ToBytes, bytesToBase64 } from '../utils/base64'
import './libraryManager.css'

const api = (action: string, input?: unknown) => window.electronAPI.syncLocal(action, input)
const manage = (op: string, data: object = {}) => api('manage', { op, ...data })
const ref = (s: LocalSong) => ({ path: s.absolute, digest: s.digest })
const join = (a: string, b: string) => (a ? a + '/' + b : b)
const conforms = (path: string) => /\.(midi?|kar)$/i.test(path)
const bytes = (n: number) => (n < 1048576 ? Math.ceil(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB')
function title(s: LocalSong) {
  if (s.lesson) return { ...s.lesson, artist: s.artist ?? s.lesson.artist, title: s.title ?? s.lesson.title }
  const fallback = describe(s.path, s.digest, '')
  return { ...fallback, difficulty: s.listedDifficulty ?? fallback.difficulty, title: s.title ?? (s.scoreTitle || fallback.title), artist: s.artist ?? (s.composer || fallback.artist) }
}
function index(rows: LocalSong[], key: (s: LocalSong) => string) {
  const map = new Map<string, LocalSong[]>()
  for (const row of rows) {
    const k = key(row)
    if (!map.has(k)) map.set(k, [])
    map.get(k)!.push(row)
  }
  return map
}
const filters = [
  'All songs',
  'Hidden files',
  'Identical files',
  'Same filename',
  'Other arrangements',
  'Older revisions',
  'Missing partner',
  'Uncategorised',
  'Invalid files',
  'Empty folders',
]
const operations = [
  'Move',
  'New folder from selection',
  'Copy',
  'Rename',
  'Song details',
  'Edit metadata',
  'Group arrangements',
  'Separate arrangements',
  'Generate filenames',
  'Replace file',
  'Favourite',
  'Unfavourite',
  'Add tags',
  'Remove tags',
  'Export ZIP',
  'Back up selection',
  'Reset progress',
  'Remove download',
  'Delete everywhere',
]
const folderOps = ['New folder', 'Rename folder', 'Move folder', 'Delete folder', 'Move contents up']
const songActions = (count: number) => operations.filter(op =>
  count === 1 || !['Rename', 'Song details', 'Replace file'].includes(op))
type FileTarget = { path: string; name: string }
type Props = {
  refresh: () => Promise<void>
  initial?: string[]
  fileInfo?: (target: FileTarget) => void
  exportAudio?: (target: FileTarget) => void
}
export default function LibraryManager(props: Props) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="manage-launch"
        aria-label="Manage library"
        data-hint="Manage library"
        onClick={() => setOpen(true)}
      >
        <FolderCog size={16} />
        <span>Manage library</span>
      </button>
      {open && createPortal(<Manager {...props} close={() => setOpen(false)} />, document.body)}
    </>
  )
}
function Manager({ close, refresh, initial, fileInfo, exportAudio }: Props & { close: () => void }) {
  const root = useStore((s) => s.libraryFolder) ?? ''
  const sep = root.includes('\\') ? '\\' : '/'
  const absolute = (path: string) => root + sep + path.split('/').join(sep)
  const relative = (path: string) => path.slice(root.length + 1).replaceAll('\\', '/')
  const dialog = useRef<HTMLDialogElement>(null)
  const [rows, setRows] = useState<LocalSong[]>([])
  const [removedDirs, setRemovedDirs] = useState<string[]>([])
  const [dirs, setDirs] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState(filters[0])
  const [folder, setFolder] = useState('')
  const [popup, setPopup] = useState<{ x: number; y: number; folders?: boolean } | null>(null)
  const popupRef = useRef<HTMLDivElement>(null)
  const [selection, setSelection] = useState(() => new Set(initial))
  const [action, setAction] = useState('')
  const [text, setText] = useState('')
  const [destination, setDestination] = useState('')
  const [edit, setEdit] = useState<Partial<Lesson>>({})
  const [partner, setPartner] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [invalid, setInvalid] = useState<Set<string> | null>(null)
  const [days, setDays] = useState(30)
  const [page, setPage] = useState(0)
  const [file, setFile] = useState<File>()
  const [revisions, setRevisions] = useState<any[]>([])
  const anchor = useRef('')
  const press = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const held = useRef(false)
  const [bin, setBin] = useState(false)
  const live = useMemo(() => rows.filter((s) => !s.removed), [rows])
  const binEmpty = rows.length === live.length && !removedDirs.length
  const active = useMemo(() => (bin ? rows.filter((s) => s.removed) : live), [bin, rows, live])
  const hiddenPaths = useStore(s => s.hiddenLibraryFiles)
  const hidden = useMemo(() => new Set(hiddenPaths), [hiddenPaths])
  const previousFolders = useStore(s => s.lastFolderOf)
  const favourites = useStore((s) => s.libraryFavourites)
  const tags = useStore((s) => s.songTags)
  const links = useLessonIndex((s) => s.links)
  const works = useMemo(() => index(live, song => song.workKey || workKey(title(song))), [live])
  const groups = useMemo(() => libraryGroups(live, filter), [live, filter])
  const names = useMemo(() => filter === 'Same filename'
    ? index(live, (s) => leaf(s.path).toLowerCase()) : null, [live, filter])
  const needsHashes = filter === 'Identical files' || action === 'Storage usage'
  const hashes = useMemo(() => {
    const map = new Map<string, { keep: LocalSong; count: number }>()
    if (!needsHashes) return map
    const score = (s: LocalSong) =>
      (s.takes ?? 0) * 1000 +
      Number(!!s.history) * 100 +
      Number(favourites.has(s.absolute)) * 10 +
      Number(!!s.lesson) +
      (tags[s.absolute]?.length ?? 0)
    // Only the preferred copy and the number of duplicates are displayed.
    for (const song of live) {
      const entry = map.get(song.digest)
      if (!entry) {
        map.set(song.digest, { keep: song, count: 1 })
        continue
      }
      entry.count++
      const delta = score(song) - score(entry.keep)
      if (delta > 0 || (delta === 0 && song.path.localeCompare(entry.keep.path) < 0)) entry.keep = song
    }
    return map
  }, [live, favourites, tags, needsHashes])
  const folders = useMemo(() => {
    const counts = new Map<string, { n: number; size: number }>()
    function add(dir: string, size?: number) {
      for (let d = dir; d; d = parent(d)) {
        if (!counts.has(d)) counts.set(d, { n: 0, size: 0 })
        const c = counts.get(d)!
        if (size !== undefined) {
          c.n++
          c.size += size
        }
      }
    }
    for (const d of bin ? removedDirs : dirs) add(d)
    for (const s of active) add(parent(s.path), s.size)
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [active, dirs, removedDirs, bin])
  const fileTypes = useMemo(
    () => index(live, (s) => s.path.slice(s.path.lastIndexOf('.') + 1).toUpperCase()),
    [live],
  )
  const activeSize = useMemo(() => active.reduce((n, s) => n + s.size, 0), [active])
  const contents = useMemo(() => folder ? active.filter(s => s.path.startsWith(folder + '/')) : active, [active, folder])
  const visible = useMemo(() => {
    const term = query.toLowerCase()
    if (!term && (filter === 'All songs' || bin)) return contents
    if (filter === 'Empty folders') return []
    const matches = contents.filter(s => {
      if (term) {
        const m = title(s)
        if (![s.path, m.artist, m.title, m.workTitle, m.arrangement, m.arranger, m.sourceArtist, ...(Array.isArray(m.aliases) ? m.aliases : []), m.difficulty, m.category, m.notes, ...(tags[s.absolute] ?? [])]
          .join(' ').toLowerCase().includes(term)) return false
      }
      if (groups) return groups.has(s) && (filter !== 'Missing partner' || !links[s.absolute])
      if (names) return names.get(leaf(s.path).toLowerCase())!.length > 1
      if (filter.startsWith('Type · ')) return s.path.toUpperCase().endsWith('.' + filter.slice(7))
      switch (filter) {
        case 'Hidden files': return hidden.has(s.absolute)
        case 'Identical files': return hashes.get(s.digest)!.count > 1
        case 'Uncategorised': {
          const category = title(s).category
          return !category || /unknown|uncategor/i.test(category)
        }
        case 'Invalid files': return invalid?.has(s.path)
        default: return true
      }
    })
    if (filter === 'Identical files') matches.sort((a, b) => a.digest.localeCompare(b.digest))
    if (names) matches.sort((a, b) => leaf(a.path).localeCompare(leaf(b.path)))
    if (filter === 'Other arrangements' && groups)
      matches.sort((a, b) => groups.get(a)!.localeCompare(groups.get(b)!))
    return matches
  }, [contents, query, filter, bin, tags, groups, links, names, hidden, hashes, invalid])
  const selected = useMemo(() => selection.size ? active.filter(s => selection.has(s.absolute)) : [], [active, selection])
  const first = selected[0]
  function clear() {
    setSelection(new Set())
    setPage(0)
    setAction('')
    setNotice('')
    anchor.current = ''
  }
  const [decision, setDecision] = useState<{ summary: Summary; resolve: (policy: Policy) => void }>()
  const pendingImport = useRef<((policy: Policy) => void) | null>(null)
  useEffect(() => () => pendingImport.current?.('cancel'), [])

  async function importSongs(folder: boolean) {
    const store = useStore.getState()
    if (isAndroidApp) {
      const { importAndroidLibrary } = await import('../platform/android/bridge')
      const result = await importAndroidLibrary(folder, summary => new Promise(resolve => {
        pendingImport.current = resolve
        setDecision({ summary, resolve: policy => {
          pendingImport.current = null
          setDecision(undefined)
          resolve(policy)
        } })
      }))
      if (result.moves.length) store.remapLibraryPaths(result.moves)
      result.paths.forEach(invalidateSyncedHistory)
      if (result.imported || result.existing || result.failed || result.skipped)
        setNotice(t`Imported: ${result.imported}. Already in Library: ${result.existing}. Failed: ${result.failed}. Skipped: ${result.skipped}.`)
      if (!result.paths.length && !result.moves.length) return
      await refresh()
    } else if (folder) {
      const result = await window.electronAPI.openFolder()
      if (!result) return
      const path = typeof result === 'string' ? result : result.root
      if (typeof result !== 'string') {
        if (result.moves.length) store.remapLibraryPaths(result.moves)
        result.updated.forEach(invalidateSyncedHistory)
      }
      store.setLibraryFolderAndFiles(path, await window.electronAPI.scanMidiFolder(path))
    } else {
      const file = await window.electronAPI.openMidiFile()
      if (!file?.filePath) return
      await store.notifyLibrarySaved(file.filePath)
    }
    setInvalid(null)
    await load()
  }

  async function exportLibrary() {
    if (!isAndroidApp) {
      await window.electronAPI.openFolderInExplorer(root)
      return
    }
    if (!confirm('Export all active songs as a ZIP archive?')) return
    const { archive } = await import('../practice/libraryArchive')
    const saved = await archive(live, api)
    setNotice(saved ? 'Saved ' + saved : 'Cancelled')
  }

  async function load() {
    const all: LocalSong[] = await api('inventory')
    setRows(all.sort((a, b) => a.path.localeCompare(b.path)))
    setDirs((await manage('folders')).map(relative))
    setRemovedDirs((await manage('binFolders')).map(relative))
    setDays(await manage('retention'))
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setNotice('')
    try {
      await fn()
    } catch (e) {
      setNotice(String(e))
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    dialog.current?.showModal()
    void run(load)
    return () => clearTimeout(press.current)
  }, [])
  function cancelAction() {
    if (!action) close()
    else setAction('')
  }
  function folderMenu(e: React.MouseEvent, path: string) {
    e.preventDefault()
    e.stopPropagation()
    if (path !== folder) {
      clear()
      setFolder(path)
    }
    if (!bin || path) setPopup({ x: e.clientX, y: e.clientY, folders: true })
  }
  function showBin(open: boolean) {
    clear()
    setFolder('')
    setQuery('')
    setFilter('All songs')
    setBin(open)
  }
  function begin(op: string) {
    if (op === 'Recycle Bin') return showBin(true)
    if (op === 'Export folder…') {
      void run(async () => { await window.electronAPI.openFolderInExplorer(absolute(folder)) })
      return
    }
    if (op === 'Export a copy…') {
      void run(async () => { await window.electronAPI.showItemInFolder(first.absolute) })
      return
    }
    if (op === 'File info' || op === 'Export to audio') {
      const name = leaf(first.path)
      close()
      if (op === 'File info') fileInfo?.({path:first.absolute, name})
      else exportAudio?.({path:first.absolute, name:name.replace(/\.[^.]+$/, '')})
      return
    }
    if (op === 'Hide from library' || op === 'Unhide') {
      const paths = new Set(selected.map(s => s.absolute))
      const next = op === 'Unhide' ? hiddenPaths.filter(p => !paths.has(p)) : [...new Set([...hiddenPaths, ...paths])]
      useStore.setState({hiddenLibraryFiles:next})
      clear()
      return
    }
    setText(
      op === 'Rename'
        ? leaf(first.path)
        : op === 'Rename folder'
          ? leaf(folder)
          : '',
    )
    setDestination(op === 'Group arrangements' && selected.length > 1
      ? first.workKey || workKey(title(first)) : op === 'Move folder' ? parent(folder) : '')
    setFile(undefined)
    setAction(op)
    setNotice('')
    setRevisions([])
    setEdit(selected.length === 1 ? title(first) : {})
    setPartner(first ? (links[first.absolute] ?? '') : '')
    if (op === 'Song details')
      void run(async () => setRevisions(await manage('revisions', { items: [ref(first)] })))
  }
  function toggle(s: LocalSong, range = false) {
    const next = new Set(selection)
    const start = visible.findIndex((t) => t.absolute === anchor.current),
      end = visible.indexOf(s)
    if (range && start >= 0)
      for (const t of visible.slice(Math.min(start, end), Math.max(start, end) + 1)) next.add(t.absolute)
    else if (next.has(s.absolute)) next.delete(s.absolute)
    else next.add(s.absolute)
    anchor.current = s.absolute
    setSelection(next)
  }
  async function validate() {
    const bad = new Set<string>()
    for (const s of live.filter(s => conforms(s.path) || musicXmlPath.test(s.path))) {
      try {
        const file = await window.electronAPI.loadMidiFromPath(s.absolute)
        if (!file) throw Error('Unreadable file')
        checkReplacement('playback.mid', base64ToBytes(file.base64))
      } catch {
        bad.add(s.path)
      }
    }
    clear()
    setFilter('Invalid files')
    setFolder('')
    setQuery('')
    setInvalid(bad)
    setNotice(bad.size + ' invalid or unreadable files')
  }
  const isFolder = folderOps.includes(action) || action === 'Restore folder' || action === 'Purge folder'
  const wholeBin = action === 'Empty Recycle Bin' || action === 'Restore all'
  const targetRows =
    action === 'Backup' || action === 'Rebuild analysis'
      ? live
      : wholeBin
        ? active
        : isFolder
          ? action === 'New folder'
            ? []
            : contents
          : selected
  async function apply(action: string) {
    const list = targetRows,
      items = list.map(ref),
      state = useStore.getState()
    const paths = list.map((s) => s.absolute)
    const one = first
    const msg = label(action) + ' · ' + list.length + ' songs' + (folder && isFolder ? ' in ' + folder : '')
    const confirm = (note = '') =>
      window.confirm(
        msg +
          '\n' +
          (list.length && !isFolder
            ? list
                .slice(0, 3)
                .map((s) => s.path)
                .join('\n') +
              (list.length > 3 ? '\n…' : '') +
              '\n'
            : '') +
          note,
      )
    const synced = 'Changes to synced songs will also apply on your other devices.'
    let result = 'Done'
    await pendingHistoryWrites()
    if (
      ![
        'Backup',
        'Back up selection',
        'Export ZIP',
        'Copy',
        'Favourite',
        'Unfavourite',
        'Add tags',
        'Remove tags',
        'Song details',
      ].includes(action) &&
      state.midi?._filePath &&
      paths.includes(state.midi._filePath)
    )
      throw Error('Close the current song first.')
    if (action === 'Restore backup') {
      if (!file) throw Error('Choose a Praxiano backup.')
      if (file.size > 270 * 1024 * 1024) throw Error('Backup is too large.')
      const { readBackup } = await import('../practice/libraryArchive')
      const backup = await readBackup(new Uint8Array(await file.arrayBuffer()))
      const existing = new Set(rows.map((s) => s.path.toLowerCase()))
      const missing = backup.songs.filter((s) => !existing.has(s.path.toLowerCase()))
      if (
        !confirm(
          'Restore ' +
            missing.length +
            ' songs? ' +
            (backup.songs.length - missing.length) +
            ' existing paths will be skipped.',
        )
      )
        return
      const fav = new Set(favourites),
        next = { ...tags }
      for (const s of missing) {
        await api('restoreFile', { path: s.path, bytes: backup.bytes(s.path), lesson: s.lesson })
        const path = absolute(s.path)
        await manage('details', {
          items: [{ path, digest: s.digest }],
          history: s.history,
          checkpoint: s.progress && JSON.parse(s.progress),
        })
        if (s.favourite) fav.add(path)
        next[path] = s.tags
        existing.add(s.path.toLowerCase())
      }
      useStore.setState({
        libraryFavourites: fav,
        songTags: next,
        libraryTags: [...new Set([...state.libraryTags, ...Object.values(next).flat()])],
      })
      for (const s of missing)
        if (
          s.partner &&
          existing.has(s.partner.toLowerCase()) &&
          !useLessonIndex.getState().links[absolute(s.path)] &&
          !useLessonIndex.getState().links[absolute(s.partner)]
        )
          await linkLessons(absolute(s.path), absolute(s.partner))
      result = missing.length + ' songs restored'
    } else if (action === 'Backup' || action === 'Back up selection' || action === 'Export ZIP') {
      if (!confirm('Save a ZIP archive?')) return
      const { archive } = await import('../practice/libraryArchive')
      const saved = await archive(
        list,
        api,
        action !== 'Export ZIP'
          ? (s) => ({
              favourite: favourites.has(s.absolute),
              tags: tags[s.absolute] ?? [],
              partner: links[s.absolute] ? relative(links[s.absolute]) : undefined,
            })
          : undefined,
      )
      setNotice(saved ? 'Saved ' + saved : 'Cancelled')
      setAction('')
      return
    } else if (action === 'Rebuild analysis') {
      if (!confirm('Reanalyse the active library?')) return
      await manage('analyse', { items: live.map(ref) })
      scan(state.libraryFiles, true)
      result = 'Analysis started'
    } else if (action === 'Replace file') {
      const score = musicXmlPath.test(one.path)
      if (!file || !(score ? musicXmlPath.test(file.name) && /\.mxl$/i.test(file.name) === /\.mxl$/i.test(one.path)
        : conforms(one.path) && conforms(file.name))) throw Error('Choose a replacement in the same format.')
      const data = new Uint8Array(await file.arrayBuffer())
      checkReplacement(one.path, data)
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) =>
        b.toString(16).padStart(2, '0'),
      ).join('')
      if (digest === one.digest) throw Error('This is the same file.')
      if (
        !confirm(
          'Replace ' + one.path + ' with ' + file.name + '? Previous takes will be retained. ' + synced,
        )
      )
        return
      const m = title(one)
      await api('import', {
        path: one.path,
        previous: { from: one.absolute, digest: one.digest },
        bytes: bytesToBase64(data),
        lesson: {
          ...m,
          id: m.id || crypto.randomUUID(),
          revision: m.revision + 1,
          digest,
          updated: new Date().toISOString(),
          engine: 'unverified',
          validation: score ? 'MusicXML parsed' : 'MIDI parsed',
        },
      })
    } else if (action === 'Group arrangements' || action === 'Separate arrangements') {
      const grouping = action === 'Group arrangements'
      const target = works.get(destination)?.[0]
      if (grouping && !target) throw Error('Choose the song to group these arrangements under.')
      const name = target && (title(target).workTitle || [title(target).artist, title(target).title].filter(Boolean).join(' - '))
      if (!confirm((grouping ? 'Group under ' + name + '?' : 'Make each selection an independent song?') +
        ' Each file keeps its own difficulty and practice history. ' + synced)) return
      await manage('details', { items: list.map(s => {
        const m = title(s)
        return { ...ref(s), lesson: {
          ...m, id: m.id || crypto.randomUUID(), custom: true, updated: new Date().toISOString(),
          workId: grouping ? destination : 'independent:' + crypto.randomUUID(),
          workTitle: grouping ? name : undefined,
        } }
      }) })
    } else if (action === 'Edit metadata') {
      if (!confirm(synced)) return
      const patch = Object.fromEntries(
        Object.entries(edit).filter(
          ([k, v]) =>
            ['title', 'artist', 'difficulty', 'category', 'notes', 'arrangement'].includes(k) &&
            (v || list.length === 1),
        ),
      )
      const details = list.map((s) => {
        const prior = title(s)
        const m = {
          ...prior,
          ...patch,
          custom: true,
          id: prior.id || crypto.randomUUID(),
          updated: new Date().toISOString(),
        }
        if (m.workTitle && (m.artist !== prior.artist || m.title !== prior.title) &&
            works.get(m.workId || workKey(prior))?.length === 1)
          m.workTitle = [m.artist,m.title].filter(Boolean).join(' - ')
        m.simple = m.difficulty === 'Simple'
        return { ...ref(s), lesson: m }
      })
      if (list.length === 1 && partner !== (links[one.absolute] ?? ''))
        await linkLessons(one.absolute, partner || undefined)
      await manage('details', { items: details })
    } else if (action === 'Favourite' || action === 'Unfavourite') {
      if (!confirm(synced)) return
      state.setFavourites(paths, action === 'Favourite')
    } else if (action === 'Add tags' || action === 'Remove tags') {
      const values = text
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      if (!values.length || values.some((t) => t.length > 128))
        throw Error('Enter tags up to 128 characters each.')
      if (!confirm(text + '\n' + synced)) return
      const next = { ...tags }
      for (const p of paths)
        next[p] =
          action === 'Add tags'
            ? [...new Set([...(tags[p] ?? []), ...values])]
            : (tags[p] ?? []).filter((t) => !values.includes(t))
      useStore.setState({
        songTags: next,
        libraryTags: [...new Set([...state.libraryTags, ...Object.values(next).flat()])],
      })
    } else if (
      [
        'Delete everywhere',
        'Delete folder',
        'Restore',
        'Restore folder',
        'Purge folder',
        'Empty Recycle Bin',
        'Restore all',
        'Purge',
        'Reset progress',
        'Remove download',
      ].includes(action)
    ) {
      const op =
        (
          {
            Restore: 'restore',
            'Restore folder': 'restore',
            'Purge folder': 'purge',
            Purge: 'purge',
            'Empty Recycle Bin': 'purge',
            'Restore all': 'restore',
            'Reset progress': 'reset',
            'Remove download': 'unpin',
          } as Record<string, string>
        )[action] ?? 'trash'
      const note =
        op === 'purge'
          ? 'Permanently delete these songs and their practice history from this device, the server and synced devices? This cannot be undone.'
          : op === 'reset'
            ? 'Permanently reset all practice takes and checkpoints? ' + synced
            : op === 'unpin'
              ? 'Remove local downloads only. Server copies remain available.'
              : op === 'restore'
                ? 'Restore to original folders? ' + synced
                : 'Move to the Recycle Bin? ' + synced
      if (!confirm(note)) return
      await manage(op, {
        items,
        drop: action === 'Delete folder' ? folder : undefined,
        binFolder: wholeBin ? '' : bin && isFolder ? folder : undefined,
      })
      if (['trash', 'unpin', 'purge'].includes(op)) {
        for (const p of paths) state.queueRemove(p)
        if (isAndroidApp && paths.includes(clientPref('androidLastSong') ?? ''))
          void setClientPref('androidLastSong', undefined).catch(console.error)
      }
      if (op === 'purge') {
        state.setFavourites(paths, false)
        const next = { ...tags }
        for (const p of paths) {
          delete next[p]
          if (links[p]) await linkLessons(p)
        }
        useStore.setState({ songTags: next })
      }
      if (isFolder || wholeBin) setFolder('')
      if (wholeBin) setQuery('')
    } else {
      const name = text.trim()
      if (['Rename', 'Rename folder', 'New folder', 'New folder from selection'].includes(action) && (!name || /[\\/]/.test(name)))
        throw Error('Enter a single name.')
      const newGroup = action === 'New folder from selection'
      const dest =
        action === 'New folder' || newGroup
          ? join(folder, name)
          : action === 'Rename folder'
            ? join(parent(folder), name)
            : action === 'Move folder'
              ? join(destination, leaf(folder))
              : action === 'Move contents up'
                ? parent(folder)
                : destination
      if (isFolder && action !== 'New folder' && (dest === folder || dest.startsWith(folder + '/')))
        throw Error('Choose a different parent folder.')
      if (
        (isFolder || newGroup) &&
        action !== 'Move contents up' &&
        folders.some(([d]) => d.toLowerCase() === dest.toLowerCase())
      )
        throw Error('Folder already exists.')
      const create =
        action === 'New folder' || newGroup
          ? [dest]
          : isFolder
            ? folders.map(([d]) => d).filter(d => d === folder || d.startsWith(folder + '/'))
                .map((d) => dest + d.slice(folder.length))
                .map((d) => d.replace(/^\//, ''))
                .filter(Boolean)
            : []
      const used = new Set(
        [...rows.map((r) => r.path), ...folders.map(([d]) => d)].map((p) => p.toLowerCase()),
      )
      const pairs = list
        .map((s) => {
          const m = title(s),
            ext = s.path.slice(s.path.lastIndexOf('.'))
          const generated =
            [m.artist, m.title, m.difficulty]
              .filter(Boolean)
              .join(' - ')
              .replace(/[\\/:*?"<>|]/g, '-') + ext
          let to = join(dest, isFolder ? s.path.slice(folder.length + 1) : leaf(s.path))
          if (action === 'Undo move') {
            if (!previousFolders.has(s.absolute)) throw Error('Move history unavailable.')
            to = join(previousFolders.get(s.absolute) ?? '', leaf(s.path))
          }
          if (action === 'Rename')
            to = join(parent(s.path), name.toLowerCase().endsWith(ext.toLowerCase()) ? name : name + ext)
          if (action === 'Generate filenames') to = join(parent(s.path), generated)
          return { ...ref(s), to: checkRelative(to), from: s.path }
        })
        .filter((r) => r.to !== r.from || action === 'Copy')
      const conflicts: string[] = []
      for (const r of pairs) {
        if (used.has(r.to.toLowerCase())) conflicts.push(r.to)
        used.add(r.to.toLowerCase())
      }
      if (conflicts.length)
        throw Error(conflicts.length + ' conflicts. No changes made. ' + conflicts.slice(0, 3).join(', '))
      if (
        !confirm(
          (isFolder ? 'Destination: ' + (dest || 'Library') + '\n' : '') +
            pairs
              .slice(0, 4)
              .map((r) => r.from + ' → ' + r.to)
              .join('\n') +
            '\n' +
            synced,
        )
      )
        return
      await manage(action === 'Copy' ? 'copy' : 'move', {
        items: pairs,
        create,
        moveTo: isFolder?dest:undefined,
        drop: isFolder && action !== 'New folder' ? folder : undefined,
      })
      if (action !== 'Copy') {
        const history = new Map(previousFolders)
        for (const pair of pairs) {
          history.delete(pair.path)
          if (action === 'Move' || newGroup || action === 'Undo move')
            history.set(absolute(pair.to), parent(pair.from))
        }
        state.setLastFolderOf(history)
        if (isAndroidApp) {
          const last = clientPref('androidLastSong')
          const moved = pairs.find(pair => pair.path === last)
          if (moved) void setClientPref('androidLastSong', absolute(moved.to)).catch(console.error)
        }
      }
      if (action !== 'Copy')
        state.remapLibraryPaths(pairs.map((p) => ({ oldPath: p.path, newPath: absolute(p.to) })))
      if (isFolder) setFolder(dest)
    }
    paths.forEach(invalidateSyncedHistory)
    await refresh()
    await load()
    syncChanged()
    setInvalid(null)
    clear()
    setNotice(result)
  }
  async function changeRetention(next: number) {
    if (next === days || !window.confirm((next
      ? 'Automatically empty the Recycle Bin after ' + next + ' days? Older entries and their practice history may be permanently deleted immediately.'
      : 'Keep deleted songs until you empty the Recycle Bin manually?') + ' Whole-library sync applies this setting to your other devices.')) return
    await manage('retention', { days: next })
    setDays(next)
    syncChanged()
    await manage('expire')
    await load()
    clear()
    setFolder('')
  }
  const label = (op: string) => op.replace('Purge', 'Permanently delete')
  const actions = (ops: string[]) => ops.map((op) => <option key={op} value={op}>{label(op)}</option>)
  const menu = (name: string, ops: string[], disabled = false) => (
    <select value="" aria-label={name} disabled={disabled} onChange={(e) => begin(e.target.value)}>
      <option value="" disabled>
        {name}
      </option>
      {actions(ops)}
    </select>
  )
  const fileActions = bin ? ['Restore', 'Purge'] : songActions(selected.length)
  if (!bin && selected.length) {
    if (selected.every(s => previousFolders.has(s.absolute))) fileActions.push('Undo move')
    if (selected.some(s => !hidden.has(s.absolute))) fileActions.push('Hide from library')
    if (selected.some(s => hidden.has(s.absolute))) fileActions.push('Unhide')
    if (selected.length === 1) {
      if (fileInfo) fileActions.push('File info')
      if (!isAndroidApp) fileActions.push('Export a copy…')
      if (exportAudio) fileActions.push('Export to audio')
    }
  }
  const folderActions = bin ? (folder ? ['Restore folder', 'Purge folder'] : []) : folder ? [...folderOps, ...(!isAndroidApp ? ['Export folder…'] : [])] : ['New folder']
  const folderOptions = useMemo(() => folders.map(([d, c]) => (
    <option key={d} value={d}>
      {d} ({c.n} · {bytes(c.size)})
    </option>
  )), [folders])
  return (
    <dialog
      className="library-manager"
      ref={dialog}
      aria-label="Manage library"
      onDragOver={e => { e.preventDefault(); e.stopPropagation() }}
      onDrop={e => {
        e.preventDefault()
        e.stopPropagation()
        const files = Array.from(e.dataTransfer.files)
        if (busy || action || bin || !root || isAndroidApp || !files.length) return
        void run(async () => {
          try {
            for (const file of files) {
              if (!/\.(midi?|kar|musicxml|xml|mxl|gp[345]?|gpx|cap)$/i.test(file.name)) throw Error(t`Unsupported file type`)
              await window.electronAPI.copyMidiToLibrary(window.electronAPI.getPathForFile(file), root)
            }
          } finally {
            await refresh()
            await load()
          }
        })
      }}
      onClick={e => e.stopPropagation()}
      onPointerDownCapture={e => {
        if (popup && !popupRef.current?.contains(e.target as Node)) setPopup(null)
      }}
      onScrollCapture={e => { if (popup && !popupRef.current?.contains(e.target as Node)) setPopup(null) }}
      onCancel={(e) => {
        e.preventDefault()
        if (popup) return setPopup(null)
        if (!busy) cancelAction()
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if ((e.ctrlKey || e.metaKey) && e.key === 'a' && !action && !(e.target instanceof HTMLInputElement)) {
          e.preventDefault()
          setSelection(new Set(visible.map((s) => s.absolute)))
        }
      }}
    >
      {popup && !busy && !action && (popup.folders || selected.length > 0) && (
        <ContextMenu ref={popupRef} x={popup.x} y={popup.y} className="library-actions"
          ariaLabel={popup.folders ? 'Folder actions' : 'Song actions'}>
          {!popup.folders && !bin && selected.length === 1 && (
            <ChordChartExport path={selected[0].absolute} close={() => setPopup(null)} report={setNotice} />
          )}
          {(popup.folders ? folderActions : fileActions).map(op => (
            <ContextMenuItem key={op} danger={/^(Delete|Purge|Reset|Remove download)/.test(op)} onClick={() => {
              setPopup(null)
              if (['Delete everywhere', 'Restore', 'Purge'].includes(op)) void run(() => apply(op))
              else begin(op)
            }}>
              {op.replace('Purge', 'Permanently delete').replace('Delete everywhere', 'Delete')}
              {['Delete everywhere', 'Purge', 'Restore'].includes(op) && selected.length > 1 ? ` ${selected.length} songs` : ''}…
            </ContextMenuItem>
          ))}
        </ContextMenu>
      )}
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
      <header>
        <strong>{label(action) || (bin ? 'Recycle Bin' : 'Manage library')}</strong>
        {bin && !action && <button disabled={busy} onClick={() => showBin(false)}>Manage library</button>}
        {!action && !bin && <div className="lm-controls lm-transfers">
          <button disabled={busy} onClick={() => run(() => importSongs(false))}>{t`Import MIDI / XML`}</button>
          <button disabled={busy} onClick={() => run(() => importSongs(true))}>{t`Import folder`}</button>
          <button disabled={busy || !live.length || (!isAndroidApp && !root)} onClick={() => run(exportLibrary)}>{t`Export library…`}</button>
        </div>}
        <button aria-label="Close" disabled={busy} onClick={cancelAction}>
          <X size={18} />
        </button>
      </header>
      <fieldset disabled={busy}>
        {!action ? (
          <>
            <div className="lm-controls">
              <select
                aria-label="Folder"
                onContextMenu={e => folderMenu(e, folder)}
                value={folder}
                onChange={(e) => {
                  clear()
                  setFolder(e.target.value)
                }}
              >
                <option value="">
                  All folders ({active.length} · {bytes(activeSize)})
                </option>
                {folderOptions}
              </select>
              {!bin && <select
                aria-label="Filter"
                value={filter}
                onChange={(e) => {
                  const next = e.target.value
                  clear()
                  setFilter(next)
                  setFolder('')
                  setQuery('')
                  if (next === 'Invalid files') void run(validate)
                }}
              >
                {actions(filters)}
                <optgroup label="File type">
                  {actions([...fileTypes.keys()].sort().map((t) => 'Type · ' + t))}
                </optgroup>
              </select>}
              <input
                type="search"
                aria-label="Search"
                placeholder="Search songs, tags or notes"
                value={query}
                onChange={(e) => {
                  clear()
                  setQuery(e.target.value)
                }}
              />
              {(!bin || folder) && menu('Folder actions', folderActions)}
              {!bin && menu('Maintenance', [
                'Recycle Bin', 'Manage tags', 'Storage usage', 'Backup', 'Restore backup', 'Rebuild analysis',
              ])}
            </div>
            {bin && <div className="lm-controls">
              <strong>{active.length} songs · {bytes(activeSize)}</strong>
              <label>Automatically empty{' '}
                <select value={days} onChange={e => {
                  const next = Number(e.target.value)
                  void run(() => changeRetention(next))
                }}>
                  {[0, 7, 30, 60, 90].map(n =>
                    <option key={n} value={n}>{n ? 'After ' + n + ' days' : 'Never'}</option>)}
                </select>
              </label>
              <button disabled={binEmpty} onClick={() => begin('Restore all')}>Restore all</button>
              <button disabled={binEmpty} onClick={() => begin('Empty Recycle Bin')}>Empty Recycle Bin</button>
            </div>}
            <div className="lm-controls">
              <button onClick={() => setSelection(new Set(visible.map((s) => s.absolute)))}>
                {query || filter !== 'All songs' ? 'Select filtered' : 'Select all'} ({visible.length})
              </button>
              <button
                onClick={() =>
                  setSelection(
                    new Set(visible.filter((s) => !selection.has(s.absolute)).map((s) => s.absolute)),
                  )
                }
              >
                Invert
              </button>
              <button onClick={clear}>Clear</button>
              {filter === 'Identical files' && (
                <button
                  onClick={() => {
                    const shown = new Set(visible.map((r) => r.absolute))
                    const extras = visible.filter((s) => {
                      const keep = hashes.get(s.digest)!.keep
                      return (
                        keep !== s &&
                        shown.has(keep.absolute) &&
                        !s.history &&
                        !s.progress &&
                        !favourites.has(s.absolute) &&
                        !tags[s.absolute]?.length &&
                        !links[s.absolute] &&
                        !s.lesson?.custom
                      )
                    })
                    setSelection(new Set(extras.map((s) => s.absolute)))
                    setNotice(
                      'Selected spare copies without history, tags, favourites or custom details. Review before deleting.',
                    )
                  }}
                >
                  Select spare copies
                </button>
              )}
              {menu(
                selected.length + ' selected',
                fileActions,
                !selected.length,
              )}
            </div>
            <div className="lm-songs" onContextMenu={e => { if (e.target === e.currentTarget) folderMenu(e, folder) }}>
              {filter === 'Empty folders'
                ? folders
                    .filter(([, c]) => !c.n)
                    .map(([d]) => (
                      <button
                        key={d}
                        onContextMenu={e => folderMenu(e, d)}
                        onClick={() => {
                          clear()
                          setFolder(d)
                          setFilter('All songs')
                        }}
                      >
                        {d}
                      </button>
                    ))
                : visible.slice(page * 80, page * 80 + 80).map((s) => {
                    const m = title(s)
                    return (
                      <button
                        className="lm-song"
                        onContextMenu={e => {
                          e.preventDefault()
                          e.stopPropagation()
                          clearTimeout(press.current)
                          if (!selection.has(s.absolute)) {
                            anchor.current = s.absolute
                            setSelection(new Set([s.absolute]))
                          }
                          setPopup({ x: e.clientX, y: e.clientY })
                        }}
                        key={s.absolute}
                        aria-pressed={selection.has(s.absolute)}
                        onPointerDown={(e) => {
                          held.current = false
                          if (e.pointerType === 'touch')
                            press.current = setTimeout(() => {
                              held.current = true
                              anchor.current = s.absolute
                              setSelection((old) => new Set([...old, s.absolute]))
                            }, 500)
                        }}
                        onPointerUp={() => clearTimeout(press.current)}
                        onPointerMove={() => clearTimeout(press.current)}
                        onPointerCancel={() => clearTimeout(press.current)}
                        onClick={(e) => {
                          if (!held.current) toggle(s, e.shiftKey)
                          held.current = false
                        }}
                      >
                        <input type="checkbox" readOnly tabIndex={-1} checked={selection.has(s.absolute)} />
                        <span>
                          {leaf(s.path)}<LyricsMark path={s.absolute} />
                          <small>
                            {m.difficulty && m.difficulty + ' · '}{m.arrangement && m.arrangement + ' · '}{m.arranger && m.arranger + ' · '}
                            {parent(s.path) || 'Library'} · {bytes(s.size)} · {s.takes ?? 0} takes · v
                            {m.revision}
                            {s.removed ? ' · Deleted ' + new Date(s.removed).toLocaleDateString() : ''}
                            {favourites.has(s.absolute) ? ' · ★' : ''}
                            {hidden.has(s.absolute) ? ' · Hidden' : ''}
                            {filter === 'Identical files' && hashes.get(s.digest)?.keep === s
                              ? ' · Suggested keeper'
                              : ''}
                          </small>
                        </span>
                      </button>
                    )
                  })}
              {!visible.length && filter !== 'Empty folders' && <p>No matching songs</p>}
            </div>
            {visible.length > 80 && (
              <div className="lm-controls">
                <button disabled={!page} onClick={() => setPage(page - 1)}>
                  Previous
                </button>
                {page + 1} / {Math.ceil(visible.length / 80)}
                <button disabled={(page + 1) * 80 >= visible.length} onClick={() => setPage(page + 1)}>
                  Next
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="lm-editor">
            {action === 'Manage tags' ? <TagsManager /> : <strong>
              {action === 'Storage usage'
                ? 'Library'
                : isFolder
                  ? folder || 'Library'
                  : targetRows.length === 1
                    ? targetRows[0].path
                    : targetRows.length + ' songs'}
            </strong>}
            {wholeBin && <p>This applies to all deleted songs and folders, including those outside the current search or folder.</p>}
            {action === 'Group arrangements' && (
              <label>Song
                <select value={destination} onChange={e => setDestination(e.target.value)}>
                  <option value="">Choose a song</option>
                  {[...works].map(([key, members]) => {
                    const m = title(members[0])
                    return <option key={key} value={key}>
                      {m.workTitle || [m.artist,m.title].filter(Boolean).join(' - ')} · {members[0].path} ({members.length})
                    </option>
                  })}
                </select>
              </label>
            )}
            {['Move', 'Copy', 'Move folder'].includes(action) && (
              <label>
                Destination
                <select value={destination} onChange={(e) => setDestination(e.target.value)}>
                  <option value="">Library root</option>
                  {folderOptions}
                </select>
              </label>
            )}
            {['New folder', 'New folder from selection', 'Rename folder', 'Rename', 'Add tags', 'Remove tags'].includes(action) && (
              <label>
                {action.includes('tags') ? 'Tags separated by commas' : 'Name'}
                <input value={text} onChange={(e) => setText(e.target.value)} />
              </label>
            )}
            {action === 'Storage usage' && (
              <>
                <p>
                  Active library · {live.length} songs · {bytes(live.reduce((n, s) => n + s.size, 0))}
                </p>
                <p>
                  Unique song data · {bytes([...hashes.values()].reduce((n, entry) => n + entry.keep.size, 0))}
                </p>
                <p>
                  Shared copies · {live.length - hashes.size} · Identical files share one copy of the MIDI
                  data.
                </p>
                <p>
                  Recycle Bin · {rows.length - live.length} songs ·{' '}
                  {bytes(rows.filter((s) => s.removed).reduce((n, s) => n + s.size, 0))}
                </p>
                {[...fileTypes].map(([ext, songs]) => (
                  <p key={ext}>
                    {ext} · {songs.length} files · {bytes(songs.reduce((n, s) => n + s.size, 0))}
                  </p>
                ))}
              </>
            )}
            {['Replace file', 'Restore backup'].includes(action) && (
              <input
                type="file"
                accept={action === 'Restore backup' ? '.zip' : /\.mxl$/i.test(first?.path) ? '.mxl'
                  : musicXmlPath.test(first?.path) ? '.xml,.musicxml' : '.mid,.midi,.kar'}
                onChange={(e) => setFile(e.target.files?.[0])}
              />
            )}
            {action === 'Backup' && (
              <p>
                Save active songs, practice history, checkpoints, lesson metadata, favourites, tags and pair
                links.
              </p>
            )}
            {action === 'Song details' && first && (
              <>
                <p>
                  {title(first).artist} · {title(first).title} · {title(first).category} ·{' '}
                  {title(first).difficulty}
                </p>
                <p>
                  {title(first).arrangement} {title(first).notes}
                </p>
                <p>
                  {tags[first.absolute]?.join(', ')}{' '}
                  {links[first.absolute] && ' · Paired with ' + leaf(links[first.absolute])}
                </p>
                <p>
                  {first.takes} takes · {bytes(first.size)} · Revision {title(first).revision}
                </p>
                <small>SHA-256 {first.digest}</small>
                <strong>Arrangements of {title(first).workTitle || title(first).title}</strong>
                {works.get(first.workKey || workKey(title(first)))?.map(s => (
                  <small key={s.absolute}>{s.path} · {title(s).difficulty || 'Unrated'} · {s.takes ?? 0} takes</small>
                ))}
                <strong>Previous revisions</strong>
                {!revisions.length && <p>No previous revisions</p>}
                {revisions.map((r) => (
                  <small key={r.digest}>
                    {new Date(r.retired).toLocaleString()} · {r.digest}
                  </small>
                ))}
              </>
            )}
            {action === 'Edit metadata' && (
              <>
                {selected.length > 1 && <small>Blank fields keep their current values.</small>}
                {(['artist', 'title', 'category', 'arrangement', 'notes'] as const).map((k) => (
                  <label key={k}>
                    {k}
                    <input
                      value={edit[k] ?? ''}
                      onChange={(e) => setEdit({ ...edit, [k]: e.target.value })}
                    />
                  </label>
                ))}
                <label>
                  Difficulty
                  <select
                    value={edit.difficulty ?? ''}
                    onChange={(e) => setEdit({ ...edit, difficulty: e.target.value })}
                  >
                    <option value="">—</option>
                    {actions(edit.difficulty && !difficulties.includes(edit.difficulty)
                      ? [...difficulties, edit.difficulty] : difficulties)}
                  </select>
                </label>
                {selected.length === 1 && (
                  <label>
                    Paired arrangement
                    <select value={partner} onChange={(e) => setPartner(e.target.value)}>
                      <option value="">None</option>
                      {live
                        .filter(
                          (t) => t !== first && (!links[t.absolute] || links[t.absolute] === first.absolute),
                        )
                        .map((t) => (
                          <option key={t.path} value={t.absolute}>
                            {t.path}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
              </>
            )}
            <div className="lm-controls">
              <button onClick={cancelAction}>{action === 'Manage tags' ? 'Done' : 'Cancel'}</button>
              {action !== 'Manage tags' && action !== 'Song details' && action !== 'Storage usage' && (
                <button className="lm-apply" onClick={() => run(() => apply(action))}>
                  Review changes
                </button>
              )}
            </div>
          </div>
        )}
      </fieldset>
      <output role="status">
        {busy
          ? 'Working…'
          : notice ||
            (bin
              ? binEmpty ? 'Recycle Bin is empty.' : 'Select songs or choose a folder to restore or permanently delete.'
              : 'Select songs, then open the selection menu.')}
      </output>
    </dialog>
  )
}
