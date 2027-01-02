import { ArrangementPicker } from './ArrangementPicker'
import { arrangementIndex, songLabel } from '../../utils/arrangementIndex'
import LibraryManager from '../LibraryManager'
import { useCourse } from '../../store/curriculum'
import { LibraryDrawer, replaceRoutineSong } from './LibraryDrawer'
import { onPlayedKey } from '../../piano/noteLifecycle'
import { toggleLibrary, songDetails } from '../Workspace/navigation'
import { phoneLibrary } from '../../utils/libraryWidth'
import { Info } from 'lucide-react'
import { useLessonFilter } from '../Practice/LessonFilter'
import ResumeLesson from '../Practice/ResumeLesson'
import { memo, useState, useDeferredValue, useMemo, useRef, useEffect, useLayoutEffect, useCallback, type ReactNode } from 'react'
import Fuse from 'fuse.js'
import { confirmDialog } from '../../utils/confirmController'
import {
  ChevronDown, ChevronRight,
  FolderOpen, RefreshCw, FileMusic, FileCode2, Guitar,
  Search, X, ArrowLeftRight,
} from 'lucide-react'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import { folderGroups, libraryIndex, type FolderGroup } from '../../utils/libraryIndex'
import { libraryDisplayName, sortBySong } from '../../utils/libraryNames'
import { TempoWarningDot } from '../Transport/TempoWarning'
import { useTempoTrustScan } from '../../hooks/useTempoTrustScan'
import { songHasAllTags } from '../../utils/libraryTags'
import { TagsRow, TagPicker } from './LibraryTags'
import LibraryFolderBox, { FOLDER_SLIDE_MS } from './LibraryFolderBox'
import WindowedSongRows, { SONG_ROW_HEIGHT } from './WindowedSongRows'
import { LibrarySongName } from './LibrarySongName'
import { setLibraryDragPaths } from '../../utils/libraryDrag'
import { libraryPanelWidth, LIBRARY_MIN_WIDTH, LIBRARY_MAX_WIDTH } from '../../utils/libraryWidth'
import type { LibraryFile } from '../../types'
import { detectForeignFormat } from '../../utils/foreignFormatImport'
import { openSongFromPath } from '../../utils/songOpen'
import FileInfoModal from '../FileInfoModal'
import { rebuildSongTempo, copyBarsFrom } from '../../utils/tapTempoSession'
import ExportAudioDialog from '../ExportAudioDialog'
import Tooltip, { TooltipBox, useTooltip } from '../Tooltip'
import { ContextMenu, ContextMenuItem, ContextMenuLabel } from '../ContextMenu'
import { PianoEngine } from '../../piano/PianoEngine'
import { openLessonArrangerFor } from '../../practice/arrangerHands'
import { openSongByPath } from '../../utils/queueControl'

// ─── Shared sub-components ──────────────────────────────────────────────────


// a lesson version Praxiano saved (Prepare, Approve, a rebuild): Song_PRAXIANO_v3.mid
const isLessonVersion = (path: string) => /_PRAXIANO_v\d+\.midi?$/i.test(path)


type RowPlacement = 'top' | 'bottom' | 'left' | 'right'

// ── RowTooltip — wraps a full-width list row (file/folder) with its own
// "Right-click for practice shortcuts"-style tooltip, EXCEPT while a nested interactive
// icon inside the row (star, undo) is itself being hovered and showing its
// own tooltip — without this, hovering the star showed BOTH the row's and
// the star's tooltip stacked on top of each other, since the row's own
// hover state stays true the whole time the pointer is anywhere inside it,
// including over a nested child. `children` gets a `suppress` callback to
// pass down to any nested tooltipped icon (see `FavouriteStar`/
// `RowIconButton` below) — a ref-counter, not a plain boolean, so two
// adjacent suppressing icons (undo + star) can't leave it stuck open if
// their enter/leave events interleave. ─────────────────────────────────────
function RowTooltip({ title, placement = 'top', wrapperStyle, children }: {
  title: string | undefined
  placement?: RowPlacement
  wrapperStyle?: React.CSSProperties
  children: (suppress: (on: boolean) => void) => ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState(false)
  const enter = () => setHover(true)
  const leave = () => setHover(false)
  const suppressCount = useRef(0)
  const [suppressed, setSuppressed] = useState(false)
  const suppress = (on: boolean) => {
    suppressCount.current += on ? 1 : -1
    setSuppressed(suppressCount.current > 0)
  }
  const visible = hover && !suppressed && !!title
  return (
    <div
      ref={ref}
      onMouseEnter={enter}
      onMouseLeave={leave}
      style={{ display: 'block', width: '100%', ...wrapperStyle }}
    >
      {children(suppress)}
      <TooltipBox
        anchorRect={visible ? ref.current?.getBoundingClientRect() ?? null : null}
        content={title ? { title } : null}
        visible={visible}
        placement={placement}
        oneLine
      />
    </div>
  )
}

// ── FavouriteStar — the ★ favourite toggle nested inside a RowTooltip row.
// Reports its own hover to the row via `onHoverChange` so the row can
// suppress its own tooltip while this one is showing. ─────────────────────
function FavouriteStar({ starred, title, onClick, onHoverChange, style }: {
  starred: boolean
  title: string
  onClick: (e: React.MouseEvent) => void
  onHoverChange: (hovering: boolean) => void
  style?: React.CSSProperties
}) {
  const tt = useTooltip<HTMLButtonElement>({ title }, { oneLine: true })
  return (
    <>
      <button
        ref={tt.ref}
        aria-label={title}
        onClick={onClick}
        style={{
          background: 'none', border: 'none', cursor: 'pointer',
          color: starred ? 'var(--text-amber)' : 'var(--state-disabled)',
          display: 'flex', alignItems: 'center', flexShrink: 0,
          fontSize: 'var(--text-sm)', lineHeight: 1, transition: 'color 0.12s',
          ...style,
        }}
        onMouseEnter={e => { tt.onMouseEnter(); onHoverChange(true); if (!starred) e.currentTarget.style.color = 'var(--state-star-hover)' }}
        onMouseLeave={e => { tt.onMouseLeave(); onHoverChange(false); if (!starred) e.currentTarget.style.color = 'var(--state-disabled)' }}
      >★</button>
      {tt.box}
    </>
  )
}

// ── RowIconButton — the song details icon nested inside a
// RowTooltip row. Same suppression-reporting as FavouriteStar. ────────────
function RowIconButton({ tooltip, onClick, onHoverChange, style, children }: {
  tooltip: string
  onClick: (e: React.MouseEvent) => void
  onHoverChange: (hovering: boolean) => void
  style?: React.CSSProperties
  children: ReactNode
}) {
  const tt = useTooltip<HTMLButtonElement>({ title: tooltip }, { oneLine: true })
  return (
    <>
      <button
        ref={tt.ref}
        aria-label={tooltip}
        onClick={onClick}
        style={{
          background: 'none', border: 'none', cursor: 'pointer',
          color: 'var(--text-inactive)', display: 'flex', alignItems: 'center',
          flexShrink: 0, transition: 'color 0.12s',
          ...style,
        }}
        onMouseEnter={e => { tt.onMouseEnter(); onHoverChange(true); e.currentTarget.style.color = 'var(--text-amber)' }}
        onMouseLeave={e => { tt.onMouseLeave(); onHoverChange(false); e.currentTarget.style.color = 'var(--text-inactive)' }}
      >{children}</button>
      {tt.box}
    </>
  )
}


// ─── Library Panel ───────────────────────────────────────────────────────────

// ── Filename span styles — active (amber) and default (muted) ─────────────────
const FILENAME_SPAN_DEFAULT: React.CSSProperties = { fontSize: 'var(--text-sm)', color: 'var(--text-muted)', fontFamily: 'var(--font-ui)' }
const FILENAME_SPAN_ACTIVE:  React.CSSProperties = { fontSize: 'var(--text-sm)', color: 'var(--text-amber)', fontWeight: 500, fontFamily: 'var(--font-ui)' }
// Folder rows, and the loaded song pinned on top of the list
const FOLDER_HEADER_HEIGHT = 30

// ── Where the file list was scrolled to — module-level so it survives the
// drawer closing (which unmounts the panel), not just a switch to Setup ────
let _libraryScrollTop = 0

const LibraryPanel = memo(function LibraryPanel() {
  useTempoTrustScan()
  const libraryFolder = useStore((s) => s.libraryFolder)
  const libraryFiles = useStore((s) => s.libraryFiles)
  const libraryFavourites = useStore((s) => s.libraryFavourites)
  const setLibraryFiles = useStore((s) => s.setLibraryFiles)

  const toggleFavourite = useStore((s) => s.toggleFavourite)
  const libraryNeedsRefresh    = useStore((s) => s.libraryNeedsRefresh)
  const setLibraryNeedsRefresh = useStore((s) => s.setLibraryNeedsRefresh)
  const libraryHighlightPath   = useStore((s) => s.libraryHighlightPath)
  // ── Active-file highlight — reads _filePath private field on parsed midi ──
  const loadedFilePath = useStore(s => s.midi?._filePath)
  // ── Hidden files — client-side exclusion list, no disk change ────────────
  const hiddenLibraryFiles = useStore((s) => s.hiddenLibraryFiles)
  const librarySongFirst          = useStore((s) => s.librarySongFirst)
  const setLibrarySongFirst       = useStore((s) => s.setLibrarySongFirst)
  const remapLibraryPaths  = useStore((s) => s.remapLibraryPaths)
  const setFavourites      = useStore((s) => s.setFavourites)
  const [loading, setLoading] = useState(false)
  const filter = useCourse(s => s.stars ? 'starred' : 'all')
  const setFilter = (mode: 'starred' | 'all') => useCourse.setState({ stars: mode === 'starred' })
  // ── Tags: the pills switched on in the tags row (not remembered, like All / ★),
  // and the pinned tag picker.
  const libraryTags = useStore((s) => s.libraryTags)
  const songTags    = useStore((s) => s.songTags)
  const [activeTags, setActiveTags] = useState<string[]>([])
  const [tagPicker, setTagPicker] = useState<{ x: number; y: number } | null>(null)
  // a tag that's deleted, renamed or taken out of the row can't stay switched on
  const pinnedTags = useStore((s) => s.pinnedTags)
  useEffect(() => {
    setActiveTags(tags => {
      const keep = tags.filter(tag => libraryTags.includes(tag) && pinnedTags.includes(tag))
      return keep.length === tags.length ? tags : keep
    })
  }, [libraryTags, pinnedTags])
  const closeTagPicker = useCallback(() => setTagPicker(null), [])
  // ── Practice queue (its list lives in the top bar): right-click › Add to queue
  // is always offered; using it switches the queue on, so its button shows up ──
  const addToPracticeQueue = (paths: string[]) => {
    const s = useStore.getState()
    s.queueAdd(paths)
  }
  const librarySearch = useCourse(s => s.search)
  const setLibrarySearch = (search: string) => useCourse.setState({ search })
  const deferredSearch = useDeferredValue(librarySearch.trim())
  // The folder whose songs are out in the box over the piano roll (19. 12., the user:
  // opening downwards buried the rest of the Library), and the box sliding back in
  const openFolder = useCourse(s => s.filesFolder)
  const setOpenFolder = (value: React.SetStateAction<string | null>) =>
    useCourse.setState(s => ({ filesFolder: typeof value === 'function' ? value(s.filesFolder) : value }))
  const [folderClosing, setFolderClosing] = useState(false)
  const folderTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const showFolder = (folder: string) => {
    if (folderTimer.current) clearTimeout(folderTimer.current)
    setFolderClosing(false)
    setOpenFolder(folder)
  }
  const closeFolder = useCallback(() => {
    setFolderClosing(true)
    if (folderTimer.current) clearTimeout(folderTimer.current)
    folderTimer.current = setTimeout(() => { setOpenFolder(null); setFolderClosing(false) }, FOLDER_SLIDE_MS)
  }, [])
  useEffect(() => () => { if (folderTimer.current) clearTimeout(folderTimer.current) }, [])
  // Whole "Folders" section (all folder rows, collapsed under one row) — starts expanded
  const [foldersSectionExpanded, setFoldersSectionExpanded] = useState(true)
  // ── Context menu state — practice shortcuts ──
  const [contextMenu, setContextMenu] = useState<{ path: string; x: number; y: number } | null>(null)
  const [fileInfoTarget, setFileInfoTarget] = useState<{ path: string; name: string } | null>(null)
  const [exportTarget, setExportTarget] = useState<{ path: string; name: string } | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  // ── Multi-select and folder state ──────────────────────────────
  const PROTECTED_FOLDERS = ['demo', 'praxiano']
  const isProtectedFolder = (name: string | null | undefined) => !!name && PROTECTED_FOLDERS.includes(name.toLowerCase())
  const isReadOnlyFolder = (name: string | null | undefined) => !!name && name.toLowerCase() === 'demo'
  const [selectedPaths, setSelectedPaths] = useState(() => new Set<string>())
  const [selectionAnchor, setSelectionAnchor] = useState<string | null>(null)
  // Library subfolder names — includes empty folders, which the file-derived
  // folder list below can't see on its own (it only knows about folders that hold midi files).
  const [libraryFolderNames, setLibraryFolderNames] = useState<string[]>([])
  useEffect(() => {
    if (!libraryFolder) { setLibraryFolderNames([]); return }
    let current = true
    window.electronAPI.listLibraryFolders(libraryFolder).then(names => {
      if (current) setLibraryFolderNames(names)
    }).catch(() => { if (current) setLibraryFolderNames([]) })
    return () => { current = false }
  }, [libraryFolder, libraryFiles])

  // ── Close context menu on outside click or Escape ────────────────────────
  useEffect(() => {
    if (!contextMenu) return
    const handleDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setContextMenu(null)
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setContextMenu(null) }
    }
    window.addEventListener('mousedown', handleDown)
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('mousedown', handleDown)
      window.removeEventListener('keydown', handleKey)
    }
  }, [contextMenu])

  // ── Open context menu at cursor position for a library file row ───────────
  // Right-clicking a file that isn't part of the current selection replaces the
  // selection with just that file (standard Explorer behavior).
  const handleContextMenu = (e: React.MouseEvent, filePath: string) => {
    e.preventDefault()
    setSelectedPaths(prev => prev.has(filePath) ? prev : new Set([filePath]))
    setContextMenu({ path: filePath, x: e.clientX, y: e.clientY })
  }

  const refreshAfterFolderOp = async () => {
    setSelectedPaths(new Set())
    setSelectionAnchor(null)
    if (!libraryFolder) return
    try {
      const files = await window.electronAPI.scanMidiFolder(libraryFolder)
      if (useStore.getState().libraryFolder === libraryFolder) setLibraryFiles(files)
    } catch { /* keep stale list rather than clearing it on a transient scan error */ }
  }

  // ── Bulk-favourite toggle for a folder's contents — stars everything if any
  // file isn't starred yet, otherwise unstars everything (checkbox-style). ───
  const handleToggleFolderFavourites = (filesInFolder: LibraryFile[]) => {
    const paths = filesInFolder.map(f => f.path)
    const allStarred = paths.length > 0 && paths.every(p => libraryFavourites.has(p))
    setFavourites(paths, !allStarred)
  }

  // ── Which library subfolder (name only, null = root) a file path currently lives in ──
  const { filesByPath, folderByPath, hiddenPaths, visibleFiles, byFolder, rootFiles } =
    libraryIndex(libraryFiles, libraryFolder, hiddenLibraryFiles, librarySongFirst)
  const currentFolderOf = (filePath: string): string | null => {
    if (!libraryFolder) return null
    const indexed = folderByPath.get(filePath)
    if (indexed) return indexed
    const normRoot = libraryFolder.replace(/\\/g, '/').replace(/\/$/, '')
    const normFile = filePath.replace(/\\/g, '/')
    const rel = normFile.startsWith(normRoot + '/') ? normFile.slice(normRoot.length + 1) : normFile
    const slash = rel.indexOf('/')
    return slash === -1 ? null : rel.slice(0, slash)
  }

  // A version saved into a folder (almost always Praxiano): the folder's row blinks for a
  // moment, so you see where it went. The folder doesn't open by itself.
  const savedInFolder = libraryHighlightPath ? currentFolderOf(libraryHighlightPath) : null

  // ── Row click: plain click loads the file (existing behavior, unchanged) and
  // selects only that row; Ctrl/Cmd toggles it in the selection; Shift selects
  // the range from the last anchor. Modifier clicks never load a file. ────────
  const handleRowClick = (e: React.MouseEvent, filePath: string, orderedPaths: string[]) => {
    if (replaceRoutineSong(filePath)) return
    e.stopPropagation() // don't let the list-background click-to-clear handler fire right after this
    if (e.shiftKey && selectionAnchor) {
      const ai = orderedPaths.indexOf(selectionAnchor)
      const ci = orderedPaths.indexOf(filePath)
      if (ai !== -1 && ci !== -1) {
        const [lo, hi] = ai < ci ? [ai, ci] : [ci, ai]
        setSelectedPaths(new Set(orderedPaths.slice(lo, hi + 1)))
      }
      return
    }
    if (e.ctrlKey || e.metaKey) {
      setSelectedPaths(prev => {
        const next = new Set(prev)
        if (next.has(filePath)) next.delete(filePath); else next.add(filePath)
        return next
      })
      setSelectionAnchor(filePath)
      return
    }
    openSelected(filePath)
  }

  const openSelected = (filePath: string) => {
    setSelectedPaths(new Set([filePath]))
    setSelectionAnchor(filePath)
    void handleLoadFile(filePath).then(result => {
      if (result === 'opened' && phoneLibrary()) useStore.getState().setSettingsPanelOpen(false)
    })
  }

  const handleFileDragStart = (e: React.DragEvent, filePath: string) => {
    if (isReadOnlyFolder(currentFolderOf(filePath))) { e.preventDefault(); return }
    const paths = selectedPaths.has(filePath) ? Array.from(selectedPaths) : [filePath]
    if (!selectedPaths.has(filePath)) { setSelectedPaths(new Set([filePath])); setSelectionAnchor(filePath) }
    setLibraryDragPaths(paths)  // the top bar's practice queue takes them too
    e.dataTransfer.effectAllowed = 'copyMove'
    e.dataTransfer.setData('text/plain', filePath)
  }

  // ── Refresh — re-scans the current folder for new or removed MIDI files ──
  const handleRefresh = async () => {
    if (!libraryFolder) return
    setLoading(true)
    setLibraryNeedsRefresh(false)
    try {
      const files = await window.electronAPI.scanMidiFolder(libraryFolder)
      setLibraryFiles(files)
    } catch {}
    setLoading(false)
  }

  const handleLoadFile = openSongFromPath

  // File Info's tempo tools work on the open song: close File Info and open
  // that one first. False if a save prompt was declined or it wouldn't open.
  const openForTempo = useCallback(async (path: string): Promise<boolean> => {
    setFileInfoTarget(null)
    const same = (p?: string | null) => !!p && p.replace(/\\/g, '/') === path.replace(/\\/g, '/')
    const loaded = () => same((useStore.getState().midi as any)?._filePath)
    if (loaded()) return true
    await handleLoadFile(path)
    if (!loaded()) return false
    // the engines pick the new song up after this render
    await new Promise(r => setTimeout(r, 200))
    return loaded()
  }, [handleLoadFile])

  // ── Fuzzy search — same Fuse.js convention as ChordExplorer (threshold 0.2,
  // ignoreLocation so a match anywhere in the name counts, not just a prefix).
  // Build the name and tag index only when a search is actually requested.
  const searching = !!deferredSearch
  const libraryFuse = useMemo(() => searching ? new Fuse(libraryFiles, {
    keys: ['name', 'artist', 'title', 'workTitle', 'searchTerms', 'difficulty', 'arrangement', { name: 'tags', getFn: file => songTags[file.path] }],
    threshold: 0.2,
    minMatchCharLength: 1,
    ignoreLocation: true,
    useExtendedSearch: false,
  }) : null, [searching, libraryFiles, songTags])

  const folders = useMemo(() => folderGroups(byFolder, libraryFolderNames), [byFolder, libraryFolderNames])
  const inOrder = useCallback((files: LibraryFile[]) => librarySongFirst ? sortBySong(files) : files, [librarySongFirst])

  const {controls, matches, active:lessonFilter, entries, sort} = useLessonFilter(deferredSearch, () => setActiveTags([]))
  // Changing a filter should not repeat the fuzzy search over the entire collection.
  const fuzzy = useMemo(() => libraryFuse?.search(deferredSearch).map(({ item }) => item),
    [libraryFuse, deferredSearch])
  const matchingFiles = useMemo(() => {
    if (!lessonFilter && !activeTags.length) return rootFiles
    const accepts = (file: LibraryFile) =>
      matches(file) && (!activeTags.length || songHasAllTags(songTags, file.path, activeTags))
    if (!fuzzy) return sort(inOrder(visibleFiles.filter(accepts)))
    const term = deferredSearch.toLowerCase()
    const seen = new Set(fuzzy)
    const results: LibraryFile[] = fuzzy.filter(f => !hiddenPaths.has(f.path) && accepts(f))
    for (const file of visibleFiles) {
      if (!seen.has(file) && (file.path.toLowerCase().includes(term) || file.searchTerms?.toLowerCase().includes(term) ||
          entries?.get(file.path)?.title.toLowerCase().includes(term)) && accepts(file)) results.push(file)
    }
    return sort(results)
  }, [matches, lessonFilter, fuzzy, deferredSearch, entries, sort, hiddenPaths, visibleFiles, songTags, activeTags, inOrder, rootFiles])

  // In display order: what a Shift+click range runs over, in the list and in the box
  const arrangements = useMemo(() => arrangementIndex(visibleFiles), [visibleFiles])
  const folderCounts = useMemo(() => new Map(folders.map(g => [g.folder,arrangements.collapse(g.files).length])), [folders,arrangements])
  const [picking, setPicking] = useState<LibraryFile>()
  const choices = picking && arrangements.versions(picking)
  const listFiles = useMemo(() => arrangements.collapse(matchingFiles), [arrangements, matchingFiles])
  const listPaths = useMemo(() => listFiles.map(f => f.path), [listFiles])
  const openGroup = lessonFilter || activeTags.length ? undefined : folders.find(g => g.folder === openFolder)
  const folderSongs = useMemo(() => arrangements.collapse(openGroup?.files ?? []), [arrangements, openGroup])
  const openGroupPaths = useMemo(() => folderSongs.map(file => file.path), [folderSongs])



  // ── The loaded file, pinned in its own bar above the list (see render below)
  // instead of relying on CSS sticky — sticky only holds an element in place
  // while its normal scroll position is still in view; it doesn't pull the
  // element out of a collapsed folder or up from wherever it sorts alphabetically.
  // It also keeps its place in the list or its folder. ──
  const normalizedLoadedPath = loadedFilePath?.replace(/\\/g, '/')
  const loadedFile = useMemo(() => normalizedLoadedPath
    ? filesByPath.get(loadedFilePath!) ?? libraryFiles.find(file => file.path.replace(/\\/g, '/') === normalizedLoadedPath)
    : undefined,
  [filesByPath, loadedFilePath, libraryFiles, normalizedLoadedPath])
  const loadedFileFolder = loadedFile ? currentFolderOf(loadedFile.path) : null

  const toggleFolder = (folder: string) => { if (openFolder === folder && !folderClosing) closeFolder(); else showFolder(folder) }

  const starredCount = useMemo(() => {
    let count = 0
    for (const path of libraryFavourites) if (filesByPath.has(path)) count++
    return count
  }, [libraryFavourites, filesByPath])

  // ── One song: the same row in the list and in a folder's box. `paths` is the
  // order of the rows it stands in ──
  const songRow = (file: LibraryFile, paths: string[], rowIndex: number, afterOpen?: () => void) => {
    const versions = arrangements.versions(file)
    if (versions) return (
      <button key={file.path} type="button" className="library-work" data-ui="library-song"
        style={{ height: SONG_ROW_HEIGHT }} aria-haspopup="dialog"
        onClick={event => { event.stopPropagation(); setPicking(file) }}>
        <FileMusic size={13}/>
        <span>{libraryDisplayName(file.workTitle || file.name, librarySongFirst, file)}</span>
        <small className="arrangement-count">{versions.length} {t`arrangements`} ›</small>
      </button>
    )
    const starred   = libraryFavourites.has(file.path)
    const isLoaded  = !!normalizedLoadedPath && file.path.replace(/\\/g, '/') === normalizedLoadedPath
    const isSelected = selectedPaths.has(file.path)
    // ── Briefly amber-highlighted right after an auto-refreshed save (see
    // notifyLibrarySaved in store/index.ts) — clears itself after ~2.5s. ──
    const isJustSaved = !!libraryHighlightPath &&
      file.path.replace(/\\/g, '/') === libraryHighlightPath.replace(/\\/g, '/')
    // ── Cell border+background is reserved for multi-select (2+ files) — a single selected/loaded file only gets
    // its icon+filename highlighted amber, no cell decoration. ─────────────
    const isMultiSelected = isSelected && selectedPaths.size >= 2
    const fmt = detectForeignFormat(file.path)
    const RowIcon = fmt === 'musicxml' ? FileCode2 : fmt === 'guitarpro' ? Guitar : FileMusic
    // Loaded row is sticky (see below) so its background must be opaque, not
    // the translucent amber tint — otherwise rows scrolling underneath bleed
    // through. Reads as a plain/unselected row; the amber filename still
    // marks it as loaded. isJustSaved takes priority over both — it's a
    // temporary flash, not a persistent state.
    const rowBg = isJustSaved ? 'var(--accent-amber-subtle)' : isLoaded ? 'var(--panel)' : isMultiSelected ? 'var(--accent-amber-subtle)' : 'transparent'
    // ── Draw one bordered "box" around each contiguous run of selected rows,
    // instead of an outline on every individual row — top/bottom border only
    // where the neighbor in visual order isn't also selected. ────────────────
    const prevSelected = isMultiSelected && rowIndex > 0 && selectedPaths.has(paths[rowIndex - 1])
    const nextSelected = isMultiSelected && rowIndex < paths.length - 1 && selectedPaths.has(paths[rowIndex + 1])
    const selectionBorder = '2px solid var(--accent-amber-strong)'
    return (
      <RowTooltip key={file.path} title={t`Right-click for practice shortcuts`}>
        {suppress => (
        <div
          draggable={!isReadOnlyFolder(currentFolderOf(file.path))}
          className={isJustSaved ? 'loop-nudge-blink' : undefined}
          onDragStart={e => handleFileDragStart(e, file.path)}
          onDragEnd={() => { setLibraryDragPaths(null) }}
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            height: SONG_ROW_HEIGHT, boxSizing: 'border-box',
            padding: '0 10px 0 12px',
            cursor: 'pointer', transition: 'background 0.08s',
            background: rowBg,
            borderLeft: isMultiSelected ? selectionBorder : 'none',
            borderRight: isMultiSelected ? selectionBorder : 'none',
            borderTop: isMultiSelected && !prevSelected ? selectionBorder : 'none',
            borderBottom: isMultiSelected && !nextSelected ? selectionBorder : '1px solid var(--border-row)',
          }}
          // Hover only repaints plain (unselected, unloaded) rows — selected/loaded rows
          // keep their amber background on hover instead of flashing to the same gray
          // used for plain hover, which is what made "selected" read as gray before.
          onMouseEnter={e => { if (!isLoaded && !isMultiSelected && !isJustSaved) (e.currentTarget as HTMLElement).style.background = 'var(--bg-tile)' }}
          onMouseLeave={e => { if (!isLoaded && !isMultiSelected && !isJustSaved) (e.currentTarget as HTMLElement).style.background = 'transparent' }}
          onClick={e => {
            handleRowClick(e, file.path, paths)
            if (afterOpen && !e.ctrlKey && !e.metaKey && !e.shiftKey) afterOpen()
          }}
          onContextMenu={e => handleContextMenu(e, file.path)}
          data-ui="library-song"
        >
          <RowIcon size={11} strokeWidth={1.5} style={{ color: isLoaded || isSelected || isJustSaved ? 'var(--text-amber)' : 'var(--text-muted)', flexShrink: 0 }} />
          <LibrarySongName path={file.path} name={libraryDisplayName(songLabel(file), librarySongFirst, file)} spanStyle={isLoaded || isSelected || isJustSaved ? FILENAME_SPAN_ACTIVE : FILENAME_SPAN_DEFAULT} />
          <RowIconButton onHoverChange={suppress} tooltip={t`Song details`} onClick={e => { e.stopPropagation(); songDetails(file.path) }}>
            <Info size={14} />
          </RowIconButton>
          <TempoWarningDot path={file.path} onHoverChange={suppress} />
          <FavouriteStar
            starred={starred}
            title={starred ? t`Remove from favourites` : t`Add to favourites`}
            onClick={e => { e.stopPropagation(); toggleFavourite(file.path) }}
            onHoverChange={suppress}
            style={{ padding: '2px 3px' }}
          />
        </div>
        )}
      </RowTooltip>
    )
  }

  // ── One folder: click opens its songs in the box over the piano roll ──
  const folderRow = (group: FolderGroup, gi: number) => {
    const protectedFolder = isProtectedFolder(group.folder)
    const isOpen = openFolder === group.folder && !folderClosing
    const isJustSaved = savedInFolder === group.folder
    const holdsLoaded = loadedFileFolder === group.folder
    const folderAllStarred = group.files.length > 0 && group.files.every(f => libraryFavourites.has(f.path))
    const row = (suppress: (on: boolean) => void) => (
    <div
      className={isJustSaved ? 'loop-nudge-blink' : undefined}
      data-library-folder={group.folder}
      aria-expanded={isOpen}
      onClick={e => { e.stopPropagation(); toggleFolder(group.folder) }}
      style={{
        display: 'flex', alignItems: 'center', gap: 6,
        padding: '6px 8px', minHeight: FOLDER_HEADER_HEIGHT, boxSizing: 'border-box',
        background: isOpen ? 'var(--bg-tile)' : 'transparent',
        borderTop: gi > 0 ? '1px solid var(--bg-tile)' : 'none',
        cursor: 'pointer', userSelect: 'none',
      }}
      onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = 'var(--bg-tile)' }}
      onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = isOpen ? 'var(--bg-tile)' : 'transparent' }}
    >
      <FolderOpen size={12} style={{ color: isOpen || holdsLoaded ? 'var(--text-amber)' : 'var(--accent-amber-icon-dim)', flexShrink: 0 }} />
        <span style={{
          flex: 1, fontSize: 'var(--text-sm)', color: isOpen || isJustSaved || holdsLoaded ? 'var(--text-amber)' : 'var(--text-tile-subtext)', fontWeight: 600,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {group.folder}
        </span>
      <span style={{ fontSize: 9, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', flexShrink: 0, minWidth: 22, textAlign: 'right' }}>
        {folderCounts.get(group.folder)}
      </span>
      <span style={{ width: 17, display: 'flex', justifyContent: 'center', flexShrink: 0 }}>
        {!protectedFolder && group.files.length > 0 && (
          <FavouriteStar
            starred={folderAllStarred}
            title={folderAllStarred ? t`Unstar all songs in this folder` : t`Star all songs in this folder`}
            onClick={e => { e.stopPropagation(); handleToggleFolderFavourites(group.files) }}
            onHoverChange={suppress}
            style={{ padding: '1px 2px' }}
          />
        )}
      </span>
      <ChevronRight size={11} style={{ color: isOpen ? 'var(--text-amber)' : 'var(--text-inactive)', flexShrink: 0 }} />
    </div>
    )
    return <RowTooltip key={group.folder} title={group.folder}>{row}</RowTooltip>
  }

  // Restore the file list position when the Library reopens.
  const listRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = _libraryScrollTop
  }, [])
  const previousSearch = useRef(deferredSearch)
  useLayoutEffect(() => {
    if (previousSearch.current === deferredSearch) return
    previousSearch.current = deferredSearch
    _libraryScrollTop = 0
    if (listRef.current) listRef.current.scrollTop = 0
  }, [deferredSearch])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>

      {/* ── Everything that finds and sorts songs, as one block (19. 12., the user): search,
          path, filters, tags and the folders. The songs themselves follow below it. ── */}
      <div data-ui="library-header" className={libraryFolder ? 'library-group' : undefined} style={{
        margin: '10px 10px 8px', flexShrink: 0, overflow: 'hidden',
      }}>
        {libraryFolder ? (
          <>
          <div style={{ padding: '8px 8px 5px' }}>
            <ResumeLesson />
            {/* Current folder display */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
              {/* ── Fuzzy search — any artist/song/filename, across all subfolders ── */}
              <div style={{
                flex: 1, display: 'flex', alignItems: 'center', gap: 4,
                border: '1px solid var(--border2)', borderRadius: 4,
                padding: '2px 6px', background: 'var(--bg-modal-header)',
                minWidth: 0,
              }}>
                <Search size={10} style={{ color: 'var(--text-inactive)', flexShrink: 0 }} />
                <input
                  type="text"
                  value={librarySearch}
                  onChange={e => setLibrarySearch(e.target.value)}
                  placeholder={t`Search your library`}
                  style={{
                    flex: 1, minWidth: 0, background: 'none', border: 'none', outline: 'none',
                    fontSize: 10, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)',
                  }}
                />
                {librarySearch && (
                  <Tooltip title={t`Clear search`} oneLine>
                  <button
                    onClick={() => setLibrarySearch('')}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, display: 'flex', color: 'var(--text-inactive)' }}
                  >
                    <X size={10} />
                  </button>
                  </Tooltip>
                )}
              </div>
              <Tooltip title={libraryNeedsRefresh ? t`A file was saved — click to refresh the library` : t`Refresh library`} oneLine>
              <button
                onClick={handleRefresh}
                className={libraryNeedsRefresh ? 'loop-nudge-blink' : undefined}
                style={{
                  background: 'none', border: 'none', cursor: 'pointer',
                  color: libraryNeedsRefresh ? 'var(--text-amber)' : 'var(--text-inactive)', padding: 2, display: 'flex', alignItems: 'center',
                }}
                onMouseEnter={e => e.currentTarget.style.color = 'var(--text-amber)'}
                onMouseLeave={e => e.currentTarget.style.color = libraryNeedsRefresh ? 'var(--text-amber)' : 'var(--text-inactive)'}
              >
                <RefreshCw size={10} style={{ animation: loading ? 'spin 1s linear infinite' : 'none' }} />
              </button>
              </Tooltip>
            </div>

            <div className="library-transfer-actions">
              <LibraryManager refresh={()=>refreshAfterFolderOp()} initial={Array.from(selectedPaths)}
                fileInfo={setFileInfoTarget} exportAudio={setExportTarget} />
              {controls}
            </div>

            {/* Filter tabs, then the tags row under them */}
            <div style={{ display: 'flex', gap: 'var(--space-1)' }}>
              {(['all', 'starred'] as const).map(f => (
                <Tooltip key={f} title={f === 'all' ? t`Show all files` : t`Show favorites only`} oneLine wrapperStyle={f === 'all' ? { flex: 1 } : undefined}>
                <button
                  onClick={() => setFilter(f)}
                  style={{
                    ...(f === 'all' ? { flex: 1, width: '100%', padding: '3px 2px' } : { padding: '3px 6px', whiteSpace: 'nowrap' }),
                    borderRadius: 4, fontSize: 10,
                    border: filter === f ? '1px solid var(--accent-amber-strong)' : '1px solid var(--border2)',
                    background: filter === f ? 'var(--accent-amber-medium)' : 'transparent',
                    color: filter === f ? 'var(--text-amber)' : 'var(--text-inactive)',
                    cursor: 'pointer', transition: 'all 0.12s',
                  }}
                >
                  {f === 'all' ? t`All (${libraryFiles.length})` : `★ ${starredCount}`}
                </button>
                </Tooltip>
              ))}
              <Tooltip title={librarySongFirst ? t`Show artist first` : t`Show song first`} oneLine>
              <button
                onClick={() => setLibrarySongFirst(!librarySongFirst)}
                style={{
                  padding: '3px 6px', borderRadius: 4, fontSize: 10,
                  border: librarySongFirst ? '1px solid var(--accent-amber-strong)' : '1px solid var(--border2)',
                  background: librarySongFirst ? 'var(--accent-amber-medium)' : 'transparent',
                  color: librarySongFirst ? 'var(--text-amber)' : 'var(--text-inactive)',
                  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  transition: 'all 0.12s',
                }}
                onMouseEnter={e => { if (!librarySongFirst) e.currentTarget.style.color = 'var(--text-amber)' }}
                onMouseLeave={e => { if (!librarySongFirst) e.currentTarget.style.color = 'var(--text-inactive)' }}
              >
                <ArrowLeftRight size={10} />
              </button>
              </Tooltip>
            </div>
            {/* always there: empty with a hint until tags are chosen with ▾ */}
            <TagsRow
              active={activeTags}
              onToggle={tag => setActiveTags(a => a.includes(tag) ? a.filter(x => x !== tag) : [...a, tag])}
              onClear={() => setActiveTags([])}
              onOpenPicker={(x, y) => setTagPicker({ x, y })}
            />
          </div>
          {/* The folders, folded away under one row; many of them scroll here */}
          {!lessonFilter && !activeTags.length && folders.length > 0 && (
            <div style={{ borderTop: '1px solid var(--border2)' }}>
              <div
                onClick={() => setFoldersSectionExpanded(v => !v)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 6,
                  padding: '6px 8px', minHeight: FOLDER_HEADER_HEIGHT, boxSizing: 'border-box',
                  cursor: 'pointer', userSelect: 'none',
                }}
              >
                {foldersSectionExpanded
                  ? <ChevronDown size={11} style={{ color: 'var(--text-amber)', flexShrink: 0 }} />
                  : <ChevronRight size={11} style={{ color: 'var(--text-amber)', flexShrink: 0 }} />}
                <span style={{ flex: 1, fontSize: 'var(--text-sm)', color: 'var(--text-tile-subtext)', fontWeight: 600 }}>{t`Folders`}</span>
              </div>
              {foldersSectionExpanded && (
                <div style={{ maxHeight: '30vh', overflowY: 'auto', borderTop: '1px solid var(--bg-tile)' }}>
                  {folders.map(folderRow)}
                </div>
              )}
            </div>
          )}
          </>
        ) : (
          <div className="library-transfer-actions">
            <LibraryManager refresh={() => refreshAfterFolderOp()} />
          </div>
        )}
      </div>

      {/* ── File list ── */}
      <div
        ref={listRef}
        style={{ flex: 1, overflowY: 'auto', position: 'relative' }}
        onScroll={e => { _libraryScrollTop = e.currentTarget.scrollTop; if (contextMenu) setContextMenu(null) }}
        onClick={e => { if (!(e.target as Element).closest('[role="menu"]')) setSelectedPaths(new Set()) }}
      >

        {/* ── Right-click context menu — position:fixed escapes panel overflow ── */}
        {contextMenu && (() => {
          const targets = selectedPaths.has(contextMenu.path) ? [...selectedPaths] : [contextMenu.path]
          return (
          <ContextMenu ref={menuRef} x={contextMenu.x} y={contextMenu.y} className="library-actions" ariaLabel={t`Practice shortcuts`}>
            {/* ── Open the original lesson ── */}
            {targets.length === 1 && isLessonVersion(contextMenu.path) && (
              <>
                <ContextMenuItem
                  onClick={async () => {
                    const path = contextMenu.path
                    setContextMenu(null)
                    const original = await window.electronAPI.originalOf(path)
                    if (original) { void handleLoadFile(original); return }
                    await confirmDialog({ title: t`Original not found`, message: t`The song this version was made from isn't where it was. It may have been moved, renamed or removed.`, buttons: [t`OK`] })
                  }}
                >
                  {t`Open the original`}
                </ContextMenuItem>
              </>
            )}
            <ContextMenuLabel>{t`Practice`}</ContextMenuLabel>
            <ContextMenuItem onClick={() => { addToPracticeQueue(targets); setContextMenu(null) }}>
              {targets.length > 1 ? t`Add ${targets.length} songs to practice queue` : t`Add to practice queue`}
            </ContextMenuItem>
            {/* opens the song in practice mode: a lesson as usual, any other song as it is */}
              <ContextMenuItem  onClick={() => { const path = contextMenu.path; setContextMenu(null); void PianoEngine.trySongInPractice(path) }}>
                {t`Try it in practice mode`}
              </ContextMenuItem>
            {/* the Lesson arranger on this song: any song made a lesson, or a lesson opened on Ready (7. 12.) */}
            {(
              <ContextMenuItem onClick={() => { const path = contextMenu.path; setContextMenu(null); void openLessonArrangerFor(path, p => openSongByPath(p)) }}>
                {t`Lesson arranger…`}
              </ContextMenuItem>
            )}
          </ContextMenu>
          )
        })()}

        {tagPicker && (
          <TagPicker
            x={tagPicker.x} y={tagPicker.y}
            onClose={closeTagPicker} />
        )}

        {/* ── Pinned active file — always the first thing visible, regardless of
            scroll position or folder expand/collapse. Still renders at its
            normal spot inside its folder too in its place — this is
            an always-visible SUMMARY, not a move, so a folder's contents never
            look incomplete just because one of them is the loaded file.
            Exactly FOLDER_HEADER_HEIGHT tall (single line, no wrapping) so
            every other sticky header's offset math below stays correct — a
            taller pinned bar would visually overlap the header stacked right
            under it. ─────────────────────────────────────────────────────── */}
        {loadedFile && (() => {
          const starred = libraryFavourites.has(loadedFile.path)
          const fmt = detectForeignFormat(loadedFile.path)
          const RowIcon = fmt === 'musicxml' ? FileCode2 : fmt === 'guitarpro' ? Guitar : FileMusic
          return (
            <RowTooltip title={t`Right-click for practice shortcuts`} wrapperStyle={{ position: 'sticky', top: 0, zIndex: 5 }}>
              {suppress => (
              <div
                style={{
                  display: 'flex', alignItems: 'center', gap: 6,
                  padding: '0 10px', minHeight: FOLDER_HEADER_HEIGHT, boxSizing: 'border-box',
                  background: 'var(--panel)',
                  borderBottom: '1px solid var(--accent-amber-strong)',
                }}
                onContextMenu={e => handleContextMenu(e, loadedFile!.path)}
              >
                <RowIcon size={11} strokeWidth={1.5} style={{ color: 'var(--text-amber)', flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'baseline', gap: 6 }}>
                  <LibrarySongName path={loadedFile.path} name={libraryDisplayName(songLabel(loadedFile), librarySongFirst, loadedFile)} spanStyle={FILENAME_SPAN_ACTIVE} />
                </div>
                <TempoWarningDot path={loadedFile.path} onHoverChange={suppress} />
                <FavouriteStar
                  starred={starred}
                  title={starred ? t`Remove from favourites` : t`Add to favourites`}
                  onClick={e => { e.stopPropagation(); toggleFavourite(loadedFile!.path) }}
                  onHoverChange={suppress}
                  style={{ padding: '2px 3px' }}
                />
              </div>
              )}
            </RowTooltip>
          )
        })()}

        {/* Empty state */}
        {libraryFolder && listFiles.length === 0 &&
          (lessonFilter || activeTags.length > 0 || !folders.some(g => g.files.length > 0)) && (
          <div style={{ padding: '16px 14px', fontSize: 'var(--text-xs)', color: 'var(--text-muted)', textAlign: 'center' }}>
            {deferredSearch
              ? t`No files matching "${deferredSearch}".`
              : filter === 'starred' ? t`No starred files yet.
Star a file with ★`
              : lessonFilter || activeTags.length ? t`No matching files.` : t`No MIDI files found.`}
          </div>
        )}

        <WindowedSongRows files={listFiles} pinnedHeader={!!loadedFile}
          renderRow={(file, index) => songRow(file, listPaths, index)} />

      </div>

      {choices && <ArrangementPicker files={choices} close={() => setPicking(undefined)} choose={file => {
        if (openGroup) closeFolder()
        if (replaceRoutineSong(file.path)) return
        openSelected(file.path)
      }}/>}
      {openGroup && (() => {
        return (
          <LibraryFolderBox
            key={openGroup.folder} folder={openGroup.folder} count={openGroupPaths.length} closing={folderClosing}
            onClose={closeFolder} onScroll={() => setContextMenu(null)}
          >
            <WindowedSongRows files={folderSongs} renderRow={(file, index) => songRow(file, openGroupPaths, index, closeFolder)} />
          </LibraryFolderBox>
        )
      })()}

      {exportTarget && <ExportAudioDialog path={exportTarget.path} name={exportTarget.name} onClose={() => setExportTarget(null)} />}
      {fileInfoTarget && (
        <FileInfoModal
          filePath={fileInfoTarget.path}
          fileName={fileInfoTarget.name}
          onClose={() => setFileInfoTarget(null)}
          onRebuildTempo={async (path) => { if (await openForTempo(path)) rebuildSongTempo() }}
          onCopyBars={async (path, source) => {
            if (await openForTempo(path)) copyBarsFrom(source.bytes.slice().buffer as ArrayBuffer, source.name)
          }}
          onRenamed={(oldPath, newPath, newName) => {
            setLibraryFiles(useStore.getState().libraryFiles.map(f => f.path === oldPath ? { ...f, path: newPath, name: newName } : f))
            remapLibraryPaths([{ oldPath, newPath }])
            setFileInfoTarget({ path: newPath, name: newName })
          }}
        />
      )}
    </div>
  )
})

// ─── Settings Panel ──────────────────────────────────────────────────────────



function focusLibraryTrigger() {
  const link = document.querySelector<HTMLElement>('[data-library-toggle]')
  const target = link?.offsetWidth ? link : document.querySelector<HTMLElement>('[data-player-menu]')
  target?.focus({ preventScroll: true })
}

function closeLibraryWindow() {
  focusLibraryTrigger()
  toggleLibrary()
}

function SettingsPanel({ mobileFiles, toolbarOverPlayer }: { mobileFiles?: ReactNode; toolbarOverPlayer: boolean }) {
  return (
    <LibraryWindow toolbarOverPlayer={toolbarOverPlayer}>
      <LibraryDrawer onClose={closeLibraryWindow}>
        {mobileFiles ?? <LibraryPanel />}
      </LibraryDrawer>
    </LibraryWindow>
  )
}

// Keep the list and queue mounted and unchanged while the window resizes.
function LibraryWindow({ children, toolbarOverPlayer }: { children: ReactNode; toolbarOverPlayer: boolean }) {
  const [preview, setPreview] = useState<number | null>(null)
  const libraryWidth = useStore(s => s.libraryWidth)
  const [phone, setPhone] = useState(phoneLibrary)
  const [maxWidth, setMaxWidth] = useState(() => libraryPanelWidth(LIBRARY_MAX_WIDTH, window.innerWidth))
  const panelWidth = Math.min(preview ?? libraryWidth, maxWidth)
  const resize = (width: number) => {
    const next = Math.max(LIBRARY_MIN_WIDTH, Math.min(width, maxWidth))
    if (next !== panelWidth) useStore.getState().setLibraryWidth(next)
  }
  const drag = useRef<{ id: number; x: number; width: number; next: number; frame: number | null } | null>(null)
  const cancelDrag = useCallback(() => {
    const active = drag.current
    if (!active) return
    drag.current = null
    if (active.frame !== null) cancelAnimationFrame(active.frame)
    setPreview(null)
  }, [])
  useLayoutEffect(() => {
    const onResize = () => {
      cancelDrag()
      setPhone(phoneLibrary())
      setMaxWidth(libraryPanelWidth(LIBRARY_MAX_WIDTH, window.innerWidth))
    }
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      const active = drag.current
      if (active && active.frame !== null) cancelAnimationFrame(active.frame)
    }
  }, [cancelDrag])
  const library = useRef<HTMLDivElement>(null)
  // React capture also sees Library-owned portals mounted under document.body.
  const inside = useRef<PointerEvent | null>(null)
  useLayoutEffect(() => {
    const dismiss = () => {
      if (!useStore.getState().settingsPanelOpen) return
      if (useCourse.getState().filesFolder) useCourse.setState({ filesFolder: null })
      toggleLibrary()
    }
    const outside = (event: PointerEvent) => {
      if (inside.current === event || (event.target as Element).closest?.('[data-library-toggle]')) return
      dismiss()
    }
    window.addEventListener('pointerdown', outside)
    const unsubscribe = onPlayedKey(event => {
      // A MIDI attack must not discard edits or interrupt a library operation.
      if (event.on && !document.querySelector('dialog.library-manager[open]')) dismiss()
    })
    return () => {
      window.removeEventListener('pointerdown', outside)
      unsubscribe()
    }
  }, [])

  useLayoutEffect(() => {
    const panel = library.current
    if (!panel) return
    if (phone) {
      const viewport = window.visualViewport
      if (!viewport) return
      const align = () => {
        panel.style.setProperty('--library-height', viewport.height + 'px')
        panel.style.setProperty('--library-top', viewport.offsetTop + 'px')
      }
      align()
      viewport.addEventListener('resize', align)
      viewport.addEventListener('scroll', align)
      return () => {
        viewport.removeEventListener('resize', align)
        viewport.removeEventListener('scroll', align)
      }
    }
    if (!toolbarOverPlayer) return
    const toolbar = panel.closest('[data-fullscreen-player]')?.querySelector<HTMLElement>(':scope > :is(.pf-bar,.android-transport)')
    if (!toolbar) return
    const align = () => panel.style.setProperty('--library-toolbar', toolbar.offsetHeight + 'px')
    align()
    const observer = new ResizeObserver(align)
    observer.observe(toolbar)
    return () => observer.disconnect()
  }, [phone, toolbarOverPlayer])

  useLayoutEffect(() => {
    const panel = library.current
    return () => {
      // Escape may dismiss the window while a control inside still has focus.
      if (panel?.contains(document.activeElement)) focusLibraryTrigger()
    }
  }, [])

  return (
    <div ref={library} onPointerDownCapture={e => { inside.current = e.nativeEvent }} role="region" aria-label={t`Library`} className="player-drawer" data-library-open style={{ width: panelWidth }}>
      <div className="player-drawer-body">{children}</div>
      {!phone && maxWidth > LIBRARY_MIN_WIDTH && (
        <div className="drawer-resize app-no-drag" role="separator" tabIndex={0}
          aria-label={t`Panel width`} aria-orientation="vertical"
          aria-valuemin={LIBRARY_MIN_WIDTH} aria-valuemax={maxWidth} aria-valuenow={panelWidth}
          data-hint={t`Drag or use the arrow keys to resize. Double-click to reset.`}
          onPointerDown={e => {
            if (drag.current || e.button !== 0 || !e.isPrimary) return
            e.preventDefault()
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { id: e.pointerId, x: e.clientX, width: panelWidth, next: panelWidth, frame: null }
          }}
          onPointerMove={e => {
            const active = drag.current
            if (!active || active.id !== e.pointerId) return
            const width = Math.max(LIBRARY_MIN_WIDTH, Math.min(maxWidth, Math.round(active.width + e.clientX - active.x)))
            if (active.next === width) return
            active.next = width
            if (active.frame !== null) return
            active.frame = requestAnimationFrame(() => {
              active.frame = null
              setPreview(active.next)
            })
          }}
          onPointerUp={e => {
            const active = drag.current
            if (!active || active.id !== e.pointerId) return
            cancelDrag()
            if (active.next !== active.width) useStore.getState().setLibraryWidth(active.next)
          }}
          onPointerCancel={e => { if (drag.current?.id === e.pointerId) cancelDrag() }}
          onLostPointerCapture={e => { if (drag.current?.id === e.pointerId) cancelDrag() }}
          onDoubleClick={() => resize(LIBRARY_MIN_WIDTH)}
          onKeyDown={e => {
            const width = e.key === 'Home' ? LIBRARY_MIN_WIDTH : e.key === 'End' ? maxWidth
              : e.key === 'ArrowLeft' ? panelWidth - 5 : e.key === 'ArrowRight' ? panelWidth + 5 : null
            if (width === null) return
            e.preventDefault()
            e.stopPropagation()
            resize(width)
          }}
        />
      )}
    </div>
  )
}

export default memo(SettingsPanel)
