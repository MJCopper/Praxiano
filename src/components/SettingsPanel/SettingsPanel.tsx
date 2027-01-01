import LibraryManager, { LibraryAction, folderOps, songActions, type LibraryRequest } from '../LibraryManager'
import { syncChanged } from '../../sync/changes'
import type { LocalSong } from '../../sync/local'
import { invalidateSyncedHistory, pendingHistoryWrites } from '../../practice/history'
import { useLessonFilter } from '../Practice/LessonFilter'
import LessonVersions from '../Practice/LessonVersions'
import ResumeLesson from '../Practice/ResumeLesson'
import { memo, useState, useDeferredValue, useMemo, useRef, useEffect, useLayoutEffect, useCallback, type ReactNode } from 'react'
import Fuse from 'fuse.js'
import { confirmDialog } from '../../utils/confirmController'
import {
  ChevronLeft, ChevronDown, ChevronRight,
  FolderOpen, FolderOutput, Folders, RefreshCw, FileMusic, FileCode2, Guitar, Library,
  Search, X, Undo2, ChevronsDownUp, ArrowLeftRight,
} from 'lucide-react'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import { libraryDisplayName, sortBySong } from '../../utils/libraryNames'
import { TempoWarningDot } from '../Transport/TempoWarning'
import { useTempoTrustScan } from '../../hooks/useTempoTrustScan'
import { useLyricsScan } from '../../hooks/useLyricsScan'
import { songHasAllTags } from '../../utils/libraryTags'
import { TagsRow, TagPicker } from './LibraryTags'
import LibraryFolderBox, { FOLDER_SLIDE_MS } from './LibraryFolderBox'
import WindowedSongRows, { SONG_ROW_HEIGHT } from './WindowedSongRows'
import MoveToFolder from './MoveToFolder'
import { LibrarySongName } from './LibrarySongName'
import { setLibraryDragPaths } from '../../utils/libraryDrag'
import { libraryPanelWidth, LIBRARY_MIN_WIDTH, LIBRARY_MAX_WIDTH } from '../../utils/libraryWidth'
import type { NoteNaming, Accidentals, TranscriptEntry, LibraryFile } from '../../types'
import { MarqueeText } from '../MarqueeText'
import { detectForeignFormat } from '../../utils/foreignFormatImport'
import { openSongFromPath } from '../../utils/songOpen'
import FileInfoModal from '../FileInfoModal'
import { rebuildSongTempo, copyBarsFrom } from '../../utils/tapTempoSession'
import ExportAudioDialog from '../ExportAudioDialog'
import Tooltip, { TooltipBox, useTooltip } from '../Tooltip'
import { ContextMenu, ContextMenuItem, ContextMenuDivider, ContextMenuLabel } from '../ContextMenu'
import { trySongInPractice } from '../../practice/practiceMode'
import { openLessonArrangerFor } from '../../practice/arrangerHands'
import { openSongByPath } from '../../utils/queueControl'
import { RateButton, DevModeBadge } from '../Settings/controls'

// ── Spin keyframe for transcript loading animation ────────────────────────────
if (typeof document !== 'undefined' && !document.getElementById('praxiano-transcript-anim')) {
  const s = document.createElement('style')
  s.id = 'praxiano-transcript-anim'
  s.textContent = '@keyframes praxiano-transcript-spin { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }'
  document.head.appendChild(s)
}

// ─── Shared sub-components ──────────────────────────────────────────────────


// a lesson version Praxiano saved (Prepare, Approve, a rebuild): Song_PRAXIANO_v3.mid
const isLessonVersion = (path: string) => /_PRAXIANO_v\d+\.midi?$/i.test(path)

// ── Section header — icon + uppercase group label row ──────────────────────
function SectionHeader({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 6,
      padding: '5px 10px',
      background: 'var(--bg-row)',
      borderTop: '1px solid var(--bg-tile)',
      borderBottom: '1px solid var(--bg-tile)',
    }}>
      <span style={{ color: 'var(--text-inactive)', display: 'flex', alignItems: 'center' }}>{icon}</span>
      <span style={{
        flex: 1, fontSize: 10, fontWeight: 700,
        textTransform: 'uppercase', letterSpacing: '0.1em', color: 'var(--text-dimmest)',
      }}>
        {label}
      </span>
    </div>
  )
}







// ─── Transcript icon — sits in the FileMusic slot; manages its own state ───────
function TranscriptIcon({ filePath, noteNaming, accidentals, addTranscriptEntry, isLoaded, onHoverChange }: {
  filePath: string
  noteNaming: NoteNaming
  accidentals: Accidentals
  addTranscriptEntry: (entry: TranscriptEntry) => void
  isLoaded?: boolean
  // Lets a wrapping RowTooltip suppress its own "Right-click for options" tip
  // while the pointer is over this icon — same pattern as FavouriteStar. ──
  onHoverChange?: (hovering: boolean) => void
}) {
  const IDLE_TOOLTIP = t`Click to create a chord transcript PDF in Praxiano folder.`
  const [state, setState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')
  const [tooltip, setTooltip] = useState(IDLE_TOOLTIP)
  const revertRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => { if (revertRef.current) clearTimeout(revertRef.current) }, [])

  // ── Trigger generation — stops row click propagation ─────────────────────
  const handleClick = async () => {
    if (state === 'loading') return
    setState('loading')
    setTooltip(t`Generating…`)
    if (revertRef.current) clearTimeout(revertRef.current)
    try {
      const result = await window.electronAPI.transcriptGenerate(filePath, noteNaming, accidentals)
      if (result.success && result.path) {
        setState('success')
        const fname = result.path.split(/[\\/]/).pop() ?? result.path
        setTooltip(t`✓ Saved — ${fname}`)
        const today = new Date()
        addTranscriptEntry({
          midiPath: filePath,
          transcriptPath: result.path,
          date: `${today.getDate()}. ${today.getMonth() + 1}. ${today.getFullYear()}`,
        })
      } else {
        setState('error')
        setTooltip(result.error ?? t`PDF generation failed`)
      }
    } catch (err: any) {
      setState('error')
      setTooltip(err?.message ?? t`PDF generation failed`)
    }
    revertRef.current = setTimeout(() => {
      setState('idle')
      setTooltip(IDLE_TOOLTIP)
    }, 3000)
  }

  const iconColor = state === 'success' ? 'var(--text-amber)' : state === 'error' ? 'var(--status-error)' : 'var(--text-dimmest)'

  return (
    <Tooltip title={tooltip} oneLine placement="right" wrapperStyle={{ flexShrink: 0 }}>
    <div
      onClick={(e) => { e.stopPropagation(); void handleClick() }}
      className={isLoaded && state === 'idle' ? 'loop-nudge-blink' : undefined}
      style={{
        cursor: state === 'loading' ? 'wait' : 'pointer',
        color: iconColor,
        display: 'flex', alignItems: 'center', flexShrink: 0,
        transition: 'color 0.2s',
        animation: state === 'loading' ? 'praxiano-transcript-spin 1s linear infinite' : 'none',
      }}
      onMouseEnter={e => { onHoverChange?.(true); if (state === 'idle') (e.currentTarget as HTMLElement).style.color = 'var(--text-amber)' }}
      onMouseLeave={e => { onHoverChange?.(false); if (state === 'idle') (e.currentTarget as HTMLElement).style.color = 'var(--text-dimmest)' }}
    >
      <FileMusic size={11} strokeWidth={1.5} />
    </div>
    </Tooltip>
  )
}

// ── MarqueeFilename — alias for MarqueeText with library-specific font style ──
const FILENAME_SPAN_STYLE: React.CSSProperties = { fontSize: 'var(--text-sm)', color: 'var(--text-muted)', fontFamily: 'var(--font-ui)' }
function MarqueeFilename({ name }: { name: string }) {
  return <MarqueeText name={name} spanStyle={FILENAME_SPAN_STYLE} />
}

type RowPlacement = 'top' | 'bottom' | 'left' | 'right'

// ── RowTooltip — wraps a full-width list row (file/folder) with its own
// "Right-click for options"-style tooltip, EXCEPT while a nested interactive
// icon inside the row (star, undo) is itself being hovered and showing its
// own tooltip — without this, hovering the star showed BOTH the row's and
// the star's tooltip stacked on top of each other, since the row's own
// hover state stays true the whole time the pointer is anywhere inside it,
// including over a nested child. `children` gets a `suppress` callback to
// pass down to any nested tooltipped icon (see `FavouriteStar`/
// `RowIconButton` below) — a ref-counter, not a plain boolean, so two
// adjacent suppressing icons (undo + star) can't leave it stuck open if
// their enter/leave events interleave. ─────────────────────────────────────
// Shown above the row (inside the drawer, not over the piano roll), and only
// after the pointer has rested on it for ROW_TIP_DELAY_MS — running the
// mouse down the list doesn't flash a tip on every song
const ROW_TIP_DELAY_MS = 3000
function RowTooltip({ title, placement = 'top', wrapperStyle, children }: {
  title: string | undefined
  placement?: RowPlacement
  wrapperStyle?: React.CSSProperties
  children: (suppress: (on: boolean) => void) => ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const enter = () => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => setHover(true), ROW_TIP_DELAY_MS) }
  const leave = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; setHover(false) }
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

// ── RowIconButton — the Undo-move / Undo-all-moves icon nested inside a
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
// Revealed-hidden-file row (showHiddenLibraryFiles on) — dimmest amber shade,
// not a generic gray fade, so it still reads as "library color" not "disabled".
const FILENAME_SPAN_HIDDEN:  React.CSSProperties = { fontSize: 'var(--text-sm)', color: 'var(--text-amber-dimmest)', fontFamily: 'var(--font-ui)' }

// Folder rows, and the loaded song pinned on top of the list
const FOLDER_HEADER_HEIGHT = 30

// ── Where the file list was scrolled to — module-level so it survives the
// drawer closing (which unmounts the panel), not just a switch to Setup ────
let _libraryScrollTop = 0

const LibraryPanel = memo(function LibraryPanel({ hidden = false }: { hidden?: boolean }) {
  useTempoTrustScan()
  useLyricsScan()
  const libraryFolder = useStore((s) => s.libraryFolder)
  const libraryFiles = useStore((s) => s.libraryFiles)
  const libraryFavourites = useStore((s) => s.libraryFavourites)
  const setLibraryFiles = useStore((s) => s.setLibraryFiles)
  const setLibraryFolderAndFiles = useStore((s) => s.setLibraryFolderAndFiles)
  const toggleFavourite = useStore((s) => s.toggleFavourite)
  const hideDemoFolder  = useStore((s) => s.hideDemoFolder)
  const demoFiles       = useStore((s) => s.demoFiles)
  const libraryNeedsRefresh    = useStore((s) => s.libraryNeedsRefresh)
  const setLibraryNeedsRefresh = useStore((s) => s.setLibraryNeedsRefresh)
  const libraryHighlightPath   = useStore((s) => s.libraryHighlightPath)
  // ── Chord Transcription — needed to show per-file transcript icon ─────────
  const chordTranscriptionEnabled = useStore((s) => s.chordTranscriptionEnabled)
  const noteNaming                = useStore((s) => s.noteNaming)
  const accidentals               = useStore((s) => s.accidentals)
  const addTranscriptEntry        = useStore((s) => s.addTranscriptEntry)
  // ── Active-file highlight — reads _filePath private field on parsed midi ──
  const loadedFilePath = useStore(s => s.midi?._filePath)
  // ── Hidden files — client-side exclusion list, no disk change ────────────
  const hiddenLibraryFiles = useStore((s) => s.hiddenLibraryFiles)
  const hideLibraryFile    = useStore((s) => s.hideLibraryFile)
  const unhideLibraryFile  = useStore((s) => s.unhideLibraryFile)
  const showHiddenLibraryFiles    = useStore((s) => s.showHiddenLibraryFiles)
  const setShowHiddenLibraryFiles = useStore((s) => s.setShowHiddenLibraryFiles)
  const librarySongFirst          = useStore((s) => s.librarySongFirst)
  const setLibrarySongFirst       = useStore((s) => s.setLibrarySongFirst)
  const remapLibraryPaths  = useStore((s) => s.remapLibraryPaths)
  const setFavourites      = useStore((s) => s.setFavourites)
  const lastFolderOf       = useStore((s) => s.lastFolderOf)
  const setLastFolderOf    = useStore((s) => s.setLastFolderOf)
  const foldersWithUndo    = useStore((s) => s.foldersWithUndo)
  const [loading, setLoading] = useState(false)
  const [filter, setFilter] = useState<'all' | 'starred'>('all')
  // ── Tags: the pills switched on in the tags row (not remembered, like All / ★),
  // and the tick list (right-click › Tags…, or the row's ▾) ──
  const libraryTags = useStore((s) => s.libraryTags)
  const songTags    = useStore((s) => s.songTags)
  const [activeTags, setActiveTags] = useState<string[]>([])
  const [tagPicker, setTagPicker] = useState<{ x: number; y: number; mode: 'song' | 'pin'; paths?: string[] } | null>(null)
  // a tag that's deleted, renamed or taken out of the row can't stay switched on
  const pinnedTags = useStore((s) => s.pinnedTags)
  useEffect(() => { setActiveTags(a => a.filter(tag => libraryTags.includes(tag) && pinnedTags.includes(tag))) }, [libraryTags, pinnedTags])
  const closeTagPicker = useCallback(() => setTagPicker(null), [])
  // ── Practice queue (its list lives in the top bar): right-click › Add to queue
  // is always offered; using it switches the queue on, so its button shows up ──
  const addToPracticeQueue = (paths: string[]) => {
    const s = useStore.getState()
    if (!s.queueEnabled) s.setQueueEnabled(true)
    s.queueAdd(paths)
  }
  const [librarySearch, setLibrarySearch] = useState('')
  const deferredSearch = useDeferredValue(librarySearch.trim())
  // The folder whose songs are out in the box over the piano roll (19. 12., the user:
  // opening downwards buried the rest of the Library), and the box sliding back in
  const [openFolder, setOpenFolder] = useState<string | null>(null)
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
  // switched to Setup: the box goes with the Library
  useEffect(() => { if (hidden) { setOpenFolder(null); setFolderClosing(false) } }, [hidden])
  // Whole "Folders" section (all folder rows, collapsed under one row) — starts expanded
  const [foldersSectionExpanded, setFoldersSectionExpanded] = useState(true)
  // ── Context menu state — file/multi-select menu (path+x+y) or folder menu (folder+x+y) ──
  const [contextMenu, setContextMenu] = useState<{ path: string; x: number; y: number; seq: number } | null>(null)
  const contextMenuSeq = useRef(0)
  const [fileInfoTarget, setFileInfoTarget] = useState<{ path: string; name: string } | null>(null)
  const [exportTarget, setExportTarget] = useState<{ path: string; name: string } | null>(null)
  const exportAudioEnabled = useStore((s) => s.exportAudioEnabled)
  const [request, setRequest] = useState<LibraryRequest | null>(null)
  const [folderContextMenu, setFolderContextMenu] = useState<{ folder: string; x: number; y: number } | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const folderMenuRef = useRef<HTMLDivElement>(null)

  // ── Multi-select + folder organization state ──────────────────────────────
  const PROTECTED_FOLDERS = ['demo', 'praxiano']
  const isProtectedFolder = (name: string | null | undefined) => !!name && PROTECTED_FOLDERS.includes(name.toLowerCase())
  // ── Narrower than isProtectedFolder — for FILES, not the folder itself.
  // "Praxiano" isn't one well-known folder: every saved version lands in an
  // "Praxiano" folder next to its source (see electron/main.ts getPraxianoOutputDir),
  // so using the folder-level check here blocked organizing any saved version
  // ever created. Demo is genuinely read-only bundled content and stays
  // blocked; Praxiano is the user's own output and shouldn't be. ────────────────
  const isReadOnlyFolder = (name: string | null | undefined) => !!name && name.toLowerCase() === 'demo'
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set())
  const [selectionAnchor, setSelectionAnchor] = useState<string | null>(null)
  const [draggingPaths, setDraggingPaths] = useState<string[] | null>(null)
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null)
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  // Library subfolder names — includes empty folders, which the file-derived
  // folder list below can't see on its own (it only knows about folders that hold midi files).
  const [libraryFolderNames, setLibraryFolderNames] = useState<string[]>([])
  useEffect(() => {
    if (!libraryFolder) { setLibraryFolderNames([]); return }
    window.electronAPI.listLibraryFolders(libraryFolder).then(setLibraryFolderNames).catch(() => {})
  }, [libraryFolder, libraryFiles])

  // ── Library sidebar drag-and-drop state ───────────────────────────────────
  const [isDragOver, setIsDragOver]   = useState(false)
  const [dropError, setDropError]     = useState<string | null>(null)
  const dropErrorTimer                = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ── Show a timed error inside the panel, clearing any previous timer ──────
  const showDropError = (msg: string) => {
    if (dropErrorTimer.current) clearTimeout(dropErrorTimer.current)
    setDropError(msg)
    dropErrorTimer.current = setTimeout(() => setDropError(null), 2500)
  }

  // ── dragover: prevent browser default + light up the drop zone ────────────
  // Only for real OS file drags (dataTransfer carries a "Files" type) — our own
  // internal row-to-folder drags use "text/plain" and must not trigger this
  // panel-wide overlay, or the whole library flashes an amber border on every
  // internal drag instead of just the target folder.
  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(true)
  }

  // ── dragleave: clear highlight only when pointer leaves the container ──────
  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return
    if (e.currentTarget.contains(e.relatedTarget as Node)) return
    setIsDragOver(false)
  }

  // ── drop: add file to library — never touches playback state ─────────────
  // Reuses copyMidiToLibrary IPC (collision-safe copy) and getPathForFile
  // from the main-area drop zone implementation. No confirmation modal needed.
  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(false)

    const file = e.dataTransfer.files[0]
    if (!file) return

    if (!/\.(mid|midi|kar|musicxml|xml|mxl|gp|gp3|gp4|gp5|gpx|cap)$/i.test(file.name)) {
      showDropError(t`Unsupported file type. Praxiano accepts .mid, .musicxml, .mxl, .gp/.gp5, .cap, and .kar files.`)
      return
    }

    const currentLibraryFolder = (useStore.getState() as any).libraryFolder as string | null
    if (!currentLibraryFolder) {
      showDropError(t`The library is still loading.`)
      return
    }

    const filePath = window.electronAPI.getPathForFile(file)
    try {
      await window.electronAPI.copyMidiToLibrary(filePath, currentLibraryFolder)
      const files = await window.electronAPI.scanMidiFolder(currentLibraryFolder)
      setLibraryFiles(files)
    } catch (err) {
      console.error('[Praxiano] library sidebar drop failed:', err)
      showDropError(t`Could not copy file into library.`)
    }
  }

  // ── Close context menu on outside click or Escape ────────────────────────
  useEffect(() => {
    if (!contextMenu && !folderContextMenu) return
    const handleDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setContextMenu(null)
      if (folderMenuRef.current && !folderMenuRef.current.contains(e.target as Node)) setFolderContextMenu(null)
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setContextMenu(null); setFolderContextMenu(null) }
    }
    window.addEventListener('mousedown', handleDown)
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('mousedown', handleDown)
      window.removeEventListener('keydown', handleKey)
    }
  }, [contextMenu, folderContextMenu])

  // ── Open context menu at cursor position for a library file row ───────────
  // Right-clicking a file that isn't part of the current selection replaces the
  // selection with just that file (standard Explorer behavior).
  const handleContextMenu = (e: React.MouseEvent, filePath: string) => {
    e.preventDefault()
    setSelectedPaths(prev => prev.has(filePath) ? prev : new Set([filePath]))
    setContextMenu({ path: filePath, x: e.clientX, y: e.clientY, seq: ++contextMenuSeq.current })
  }

  const handleFolderContextMenu = (e: React.MouseEvent, folder: string) => {
    e.preventDefault()
    // Protected folders (Praxiano) still get the menu — just Show in explorer,
    // not Rename/Move/Delete (guarded inside the menu render below).
    setFolderContextMenu({ folder, x: e.clientX, y: e.clientY })
  }

  // ── Refresh + remap favourites/hidden after any create/rename/delete/move ──
  const refreshAfterFolderOp = async (pairs?: { oldPath: string; newPath: string }[]) => {
    if (pairs && pairs.length > 0) remapLibraryPaths(pairs)
    if (!libraryFolder) return
    try {
      const files = await window.electronAPI.scanMidiFolder(libraryFolder)
      if (useStore.getState().libraryFolder === libraryFolder) setLibraryFiles(files)
    } catch { /* keep stale list rather than clearing it on a transient scan error */ }
  }

  const deleteSongs = async (paths: string[]) => {
    setContextMenu(null)
    try {
      const inventory: LocalSong[] = await window.electronAPI.syncLocal('inventory')
      const live = new Map(inventory.filter(row => !row.removed).map(row => [row.absolute, row]))
      const items = paths.map(path => {
        const row = live.get(path)
        if (!row) throw Error(t`The library changed. Refresh and select the songs again.`)
        return { path, digest: row.digest }
      })
      const choice = await confirmDialog({
        title: paths.length === 1 ? t`Delete song?` : t`Delete ${paths.length} songs?`,
        message: t`Move to the Recycle Bin? Changes to synced songs will also apply on your other devices.`,
        detail: paths.slice(0, 3).map(path => live.get(path)!.path).join('\n') + (paths.length > 3 ? '\n…' : ''),
        buttons: [t`Delete`, t`Cancel`], destructiveIndex: 0, startOnSafe: true,
      })
      if (choice !== 0) return
      await pendingHistoryWrites()
      const state = useStore.getState()
      if (state.midi?._filePath && paths.includes(state.midi._filePath)) throw Error(t`Close the current song first.`)
      await window.electronAPI.syncLocal('manage', { op: 'trash', items })
      for (const path of paths) {
        state.queueRemove(path)
        invalidateSyncedHistory(path)
      }
      setSelectedPaths(new Set())
      setSelectionAnchor(null)
      syncChanged()
      await refreshAfterFolderOp()
    } catch (error) {
      showDropError(error instanceof Error ? error.message : t`Could not delete songs.`)
    }
  }

  const handleCreateFolder = async (namePrefill?: string) => {
    if (!libraryFolder) return
    if(!window.confirm("Create a new library folder?"))return
    const name = await window.electronAPI.createLibraryFolder(libraryFolder, namePrefill ?? t`New Folder`)
    await refreshAfterFolderOp()
    setFoldersSectionExpanded(true)
    setRenamingFolder(name)
    setRenameDraft(name)
    return name
  }

  const commitFolderRename = async () => {
    const folder = renamingFolder
    const draft = renameDraft.trim()
    setRenamingFolder(null)
    if (!libraryFolder || !folder || !draft || draft === folder) return
    if(!window.confirm("Rename "+folder+" to "+draft+" and update all songs inside?"))return
    const result = await window.electronAPI.renameLibraryFolder(libraryFolder, folder, draft)
    if (!result.ok) return
    setOpenFolder(o => (o === folder ? result.name ?? draft : o))
    // Renaming a folder changes every contained file's path — remap lastFolderOf's
    // keys (files that live in it) and values (files elsewhere whose recorded undo
    // destination was this folder) to the new name, same for foldersWithUndo, or a
    // rename silently wipes undo state that should last the whole session.
    const pairs = result.pairs ?? []
    const pathRemap = new Map(pairs.map(p => [p.oldPath, p.newPath]))
    const nextLastFolderOf = new Map<string, string | null>()
    for (const [path, prevFolder] of useStore.getState().lastFolderOf) {
      const newPath = pathRemap.get(path) ?? path
      const newPrevFolder = prevFolder === folder ? result.name ?? draft : prevFolder
      nextLastFolderOf.set(newPath, newPrevFolder)
    }
    useStore.getState().setLastFolderOf(nextLastFolderOf)
    const nextFoldersWithUndo = new Set(useStore.getState().foldersWithUndo)
    if (nextFoldersWithUndo.has(folder)) { nextFoldersWithUndo.delete(folder); nextFoldersWithUndo.add(result.name ?? draft) }
    useStore.getState().setFoldersWithUndo(nextFoldersWithUndo)
    await refreshAfterFolderOp(pairs)
  }

  // ── Move a set of file paths into destFolder (null = library root) ────────
  const moveFilesToFolder = async (paths: string[], destFolder: string | null) => {
    if (!libraryFolder || paths.length === 0) return
    const movable = paths.filter(p => !isReadOnlyFolder(currentFolderOf(p)) && currentFolderOf(p) !== destFolder)
    if (movable.length === 0) return
    const prevFolders = new Map(movable.map(p => [p, currentFolderOf(p)]))
    if(!window.confirm("Move "+movable.length+" songs to "+(destFolder||"Library")+"?"))return
    const pairs = await window.electronAPI.moveLibraryFiles(movable, libraryFolder, destFolder)
    // Read/write via getState() rather than the reactive `lastFolderOf` closure — this
    // function can run several times back-to-back within one handler (folder-level undo),
    // and a stale closure would make each call clobber the previous one's update.
    const nextLastFolderOf = new Map(useStore.getState().lastFolderOf)
    for (const { oldPath, newPath } of pairs) nextLastFolderOf.set(newPath, prevFolders.get(oldPath) ?? null)
    useStore.getState().setLastFolderOf(nextLastFolderOf)
    // ── Folder-level undo flag — tracked directly by name rather than derived by
    // matching file paths against lastFolderOf on every render (which requires the
    // moved file's *new* path to exactly match what the next rescan reports back;
    // this is simpler and can't silently drift out of sync with that). ───────────
    if (destFolder && pairs.length > 0) {
      const nextFoldersWithUndo = new Set(useStore.getState().foldersWithUndo)
      nextFoldersWithUndo.add(destFolder)
      useStore.getState().setFoldersWithUndo(nextFoldersWithUndo)
    }
    await refreshAfterFolderOp(pairs)
    setSelectedPaths(new Set())
  }

  // ── Undo (or redo, if run twice) the most recent move of a single file ────
  const handleUndoMove = (filePath: string) => {
    const prevFolder = lastFolderOf.get(filePath)
    if (prevFolder === undefined) return
    moveFilesToFolder([filePath], prevFolder)
  }

  // ── Undo every file currently sitting in `folder`, each back to its own
  // recorded previous location (not necessarily all the same place). Falls back
  // to library root for any file missing a specific record — this button only
  // shows when the folder is flagged undo-eligible at all (moved into this
  // session), so every file here got here somehow and root is always a safe,
  // reversible destination even if the exact origin wasn't captured. Grouped by
  // destination and awaited sequentially — moveFilesToFolder reads fresh state
  // via getState() so back-to-back calls don't race each other. ────────────────
  const handleUndoFolder = async (folder: string, filesInFolder: LibraryFile[]) => {
    const byDest = new Map<string | null, string[]>()
    for (const file of filesInFolder) {
      const prevFolder = lastFolderOf.get(file.path) ?? null
      const list = byDest.get(prevFolder) ?? []
      list.push(file.path)
      byDest.set(prevFolder, list)
    }
    for (const [dest, paths] of byDest) await moveFilesToFolder(paths, dest)
    const nextFoldersWithUndo = new Set(useStore.getState().foldersWithUndo)
    nextFoldersWithUndo.delete(folder)
    useStore.getState().setFoldersWithUndo(nextFoldersWithUndo)
  }

  // ── Bulk-favourite toggle for a folder's contents — stars everything if any
  // file isn't starred yet, otherwise unstars everything (checkbox-style). ───
  const handleToggleFolderFavourites = (filesInFolder: LibraryFile[]) => {
    const paths = filesInFolder.map(f => f.path)
    const allStarred = paths.length > 0 && paths.every(p => libraryFavourites.has(p))
    setFavourites(paths, !allStarred)
  }

  // ── Which library subfolder (name only, null = root) a file path currently lives in ──
  const currentFolderOf = (filePath: string): string | null => {
    if (!libraryFolder) return null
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
    setSelectedPaths(new Set([filePath]))
    setSelectionAnchor(filePath)
    handleLoadFile(filePath)
  }

  const handleFileDragStart = (e: React.DragEvent, filePath: string) => {
    if (isReadOnlyFolder(currentFolderOf(filePath))) { e.preventDefault(); return }
    const paths = selectedPaths.has(filePath) ? Array.from(selectedPaths) : [filePath]
    if (!selectedPaths.has(filePath)) { setSelectedPaths(new Set([filePath])); setSelectionAnchor(filePath) }
    setDraggingPaths(paths)
    setLibraryDragPaths(paths)  // the top bar's practice queue takes them too
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', filePath) // OS drag needs a payload even though we read draggingPaths directly
  }

  const handleFolderDrop = async (e: React.DragEvent, folder: string | null) => {
    e.preventDefault()
    e.stopPropagation()
    setDragOverFolder(null)
    const paths = draggingPaths
    setDraggingPaths(null)
    if (!paths || paths.length === 0) return
    await moveFilesToFolder(paths, folder)
  }

  // ── Folder picker — opens Electron folder dialog and scans for MIDI files ─
  // "Import a MIDI folder" blinks to say where to start, until it's clicked, and
  // never while a tour is showing (its rings blink the same way: a blink left
  // after closing the tour looked like a step that hadn't closed)
  const [folderAsked, setFolderAsked] = useState(false)
  const practiceOn = useStore(s => s.practiceModeEnabled)
  const tourShowing = useStore(s => s.tourActive !== null)
  const handlePickFolder = async () => {
    setFolderAsked(true)
    try {
      setLoading(true)
      const result = await window.electronAPI.openFolder()
      if (!result) { setLoading(false); return }
      const root = typeof result === 'string' ? result : result.root
      if (typeof result !== 'string' && result.moves.length) useStore.getState().remapLibraryPaths(result.moves)
      if (typeof result !== 'string') result.updated.forEach(invalidateSyncedHistory)
      const files = await window.electronAPI.scanMidiFolder(root)
      setLibraryFolderAndFiles(root, files)
      setLoading(false)
    } catch (err) {
      console.error('Failed to scan folder:', err)
      setLoading(false)
    }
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
  const libraryFuse = useMemo(() => searching ? new Fuse(libraryFiles.map(f => ({ ...f, tags: songTags[f.path] ?? [] })), {
    keys: ['name', 'tags'],
    threshold: 0.2,
    minMatchCharLength: 1,
    ignoreLocation: true,
    useExtendedSearch: false,
  }) : null, [searching, libraryFiles, songTags])

  const filesByPath = useMemo(() => new Map(libraryFiles.map(file => [file.path, file])), [libraryFiles])
  const hiddenPaths = useMemo(() => new Set(hiddenLibraryFiles), [hiddenLibraryFiles])
  const visibleFiles = useMemo(() => showHiddenLibraryFiles || hiddenPaths.size === 0
    ? libraryFiles
    : libraryFiles.filter(file => !hiddenPaths.has(file.path)),
  [libraryFiles, hiddenPaths, showHiddenLibraryFiles])
  const inOrder = useCallback((files: LibraryFile[]) => librarySongFirst ? sortBySong(files) : files, [librarySongFirst])

  type FolderGroup = { folder: string; files: LibraryFile[] }
  // Grouping and sorting depend on library contents, independent of the search.
  const { folders, rootFiles } = useMemo(() => {
    const rootFiles: LibraryFile[] = []
    const folderMap = new Map<string, LibraryFile[]>()

    const normRoot = libraryFolder ? libraryFolder.replace(/\\/g, '/').replace(/\/$/, '') : null
    for (const file of visibleFiles) {
      if (normRoot === null) { rootFiles.push(file); continue }
      const normFile = file.path.replace(/\\/g, '/')
      const rel = normFile.startsWith(normRoot)
        ? normFile.slice(normRoot.length).replace(/^\//, '')
        : file.name
      const parts = rel.split('/')
      if (parts.length <= 1) {
        rootFiles.push(file)
      } else {
        const folder = parts[0]
        if (!folderMap.has(folder)) folderMap.set(folder, [])
        folderMap.get(folder)!.push(file)
      }
    }

    // ── Include empty folders too (no midi files yet), so a freshly-created or
    // previously created empty folder still gets a row to drop files into ──
    for (const name of libraryFolderNames) if (!folderMap.has(name)) folderMap.set(name, [])

    const folders: FolderGroup[] = []

    // ── Sort folders: Praxiano always topmost, Demo pinned next, rest alphabetical ──
    Array.from(folderMap.entries())
      .sort((a, b) => {
        if (a[0].toLowerCase() === 'praxiano') return -1
        if (b[0].toLowerCase() === 'praxiano') return 1
        if (a[0].toLowerCase() === 'demo') return -1
        if (b[0].toLowerCase() === 'demo') return 1
        return a[0].localeCompare(b[0])
      })
      .forEach(([folder, files]) => folders.push({ folder, files: inOrder(files) }))

    return { folders, rootFiles: inOrder(rootFiles) }
  }, [visibleFiles, libraryFolder, libraryFolderNames, inOrder])

  const {controls,matches,active:lessonFilter} = useLessonFilter()
  // Changing a filter should not repeat the fuzzy search over the entire collection.
  const searchResults = useMemo(() => libraryFuse?.search(deferredSearch).map(({ item }) => item),
    [libraryFuse, deferredSearch])
  const listFiles = useMemo(() => {
    const accepts = (file: LibraryFile) =>
      (filter !== 'starred' || libraryFavourites.has(file.path)) &&
      matches(file) && (!activeTags.length || songHasAllTags(songTags, file.path, activeTags))
    if (searchResults)
      return searchResults.filter(file => (showHiddenLibraryFiles || !hiddenPaths.has(file.path)) && accepts(file))
    if (lessonFilter || filter === 'starred' || activeTags.length)
      return inOrder(visibleFiles.filter(accepts))
    return rootFiles
  }, [matches, lessonFilter, searchResults, showHiddenLibraryFiles, hiddenPaths, visibleFiles, filter, libraryFavourites, songTags, activeTags, inOrder, rootFiles])

  // In display order: what a Shift+click range runs over, in the list and in the box
  const listPaths = useMemo(() => listFiles.map(f => f.path), [listFiles])
  const shownFolders = useMemo(() => hideDemoFolder ? folders.filter(g => g.folder.toLowerCase() !== 'demo') : folders, [folders, hideDemoFolder])
  const openGroup = shownFolders.find(g => g.folder === openFolder)
  const openGroupPaths = useMemo(() => openGroup?.files.map(file => file.path) ?? [], [openGroup])

  const realFolders = useMemo(() => libraryFolderNames.filter(f => !isProtectedFolder(f)).sort((a, b) => a.localeCompare(b)), [libraryFolderNames])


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
    const starred   = libraryFavourites.has(file.path)
    const isLoaded  = !!normalizedLoadedPath && file.path.replace(/\\/g, '/') === normalizedLoadedPath
    const isSelected = selectedPaths.has(file.path)
    const isHidden  = hiddenPaths.has(file.path)
    // ── Briefly amber-highlighted right after an auto-refreshed save (see
    // notifyLibrarySaved in store/index.ts) — clears itself after ~2.5s. ──
    const isJustSaved = !!libraryHighlightPath &&
      file.path.replace(/\\/g, '/') === libraryHighlightPath.replace(/\\/g, '/')
    // ── Cell border+background is reserved for multi-select (2+ files, the
    // drag/create-folder gesture) — a single selected/loaded file only gets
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
      <RowTooltip key={file.path} title={t`Right-click for options`}>
        {suppress => (
        <div
          draggable={!isReadOnlyFolder(currentFolderOf(file.path))}
          className={isJustSaved ? 'loop-nudge-blink' : undefined}
          onDragStart={e => handleFileDragStart(e, file.path)}
          onDragEnd={() => { setDraggingPaths(null); setLibraryDragPaths(null) }}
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
          data-tour="library-song"
        >
          {/* ── Icon doubles as transcript trigger when transcription is on; otherwise shows format-specific icon ── */}
          {chordTranscriptionEnabled ? (
            <TranscriptIcon filePath={file.path} noteNaming={noteNaming} accidentals={accidentals} addTranscriptEntry={addTranscriptEntry} onHoverChange={suppress} isLoaded={isLoaded || isJustSaved} />
          ) : (
            <RowIcon size={11} strokeWidth={1.5} style={{ color: isHidden ? 'var(--text-amber-dimmest)' : isLoaded || isSelected || isJustSaved ? 'var(--text-amber)' : 'var(--text-muted)', flexShrink: 0 }} />
          )}
          <LibrarySongName path={file.path} name={libraryDisplayName(file.name, librarySongFirst)} spanStyle={isHidden ? FILENAME_SPAN_HIDDEN : isLoaded || isSelected || isJustSaved ? FILENAME_SPAN_ACTIVE : FILENAME_SPAN_DEFAULT} />
          {lastFolderOf.has(file.path) && (
            <RowIconButton
              tooltip={t`Move back: ${lastFolderOf.get(file.path) ?? t`library root`}`}
              onClick={e => { e.stopPropagation(); handleUndoMove(file.path) }}
              onHoverChange={suppress}
              style={{ padding: '2px 3px' }}
            >
              <Undo2 size={11} />
            </RowIconButton>
          )}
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
    const isDropTarget = !protectedFolder && dragOverFolder === group.folder
    const isRenaming = renamingFolder === group.folder
    const isOpen = openFolder === group.folder && !folderClosing
    const isJustSaved = savedInFolder === group.folder
    const holdsLoaded = loadedFileFolder === group.folder
    const isProtectedHover = protectedFolder && dragOverFolder === group.folder
    const folderHasUndo = foldersWithUndo.has(group.folder)
    const folderAllStarred = group.files.length > 0 && group.files.every(f => libraryFavourites.has(f.path))
    // Same "Right-click for options" wording/style as file rows — this used
    // to spell out the whole action list ("Expand folder — right-click for
    // rename/delete/move options") in the amber heading, with no description
    // row, which overflowed the tooltip's own maxWidth since a heading is
    // whiteSpace:nowrap by design (meant for short labels, not full sentences).
    const folderRowTitle = isRenaming || protectedFolder ? undefined : t`Right-click for options`
    const row = (suppress: (on: boolean) => void) => (
    <div
      className={isJustSaved ? 'loop-nudge-blink' : undefined}
      data-library-folder={group.folder}
      aria-expanded={isOpen}
      onClick={e => { e.stopPropagation(); if (!isRenaming) toggleFolder(group.folder) }}
      onContextMenu={e => handleFolderContextMenu(e, group.folder)}
      onDragOver={e => {
        setDragOverFolder(group.folder)
        if (!protectedFolder) e.preventDefault() // protected: no preventDefault → OS shows its own "no drop" cursor
      }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOverFolder(null) }}
      onDrop={e => !protectedFolder && handleFolderDrop(e, group.folder)}
      style={{
        display: 'flex', alignItems: 'center', gap: 6,
        padding: '6px 8px', minHeight: FOLDER_HEADER_HEIGHT, boxSizing: 'border-box',
        background: isDropTarget ? 'var(--accent-amber-subtle)' : isProtectedHover ? 'var(--status-protected-tint-bg)' : isOpen ? 'var(--bg-tile)' : 'transparent',
        outline: isDropTarget ? '1px solid var(--accent-amber-strong)' : isProtectedHover ? '1px solid var(--status-protected)' : 'none',
        outlineOffset: -1,
        borderTop: gi > 0 ? '1px solid var(--bg-tile)' : 'none',
        cursor: isRenaming ? 'default' : 'pointer', userSelect: 'none',
      }}
      onMouseEnter={e => { if (!isDropTarget && !isProtectedHover) (e.currentTarget as HTMLElement).style.background = 'var(--bg-tile)' }}
      onMouseLeave={e => { if (!isDropTarget && !isProtectedHover) (e.currentTarget as HTMLElement).style.background = isOpen ? 'var(--bg-tile)' : 'transparent' }}
    >
      <FolderOpen size={12} style={{ color: isOpen || holdsLoaded ? 'var(--text-amber)' : 'var(--accent-amber-icon-dim)', flexShrink: 0 }} />
      {isRenaming ? (
        <input
          autoFocus
          value={renameDraft}
          onClick={e => e.stopPropagation()}
          onChange={e => setRenameDraft(e.target.value)}
          onFocus={e => e.currentTarget.select()}
          onBlur={commitFolderRename}
          onKeyDown={e => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') setRenamingFolder(null)
          }}
          style={{
            flex: 1, minWidth: 0, background: 'var(--bg-modal-header)',
            border: '1px solid var(--accent-amber-strong)', borderRadius: 3,
            color: 'var(--text-default)', fontSize: 'var(--text-xs)', padding: '2px 5px',
          }}
        />
      ) : (
        <span style={{
          flex: 1, fontSize: 'var(--text-sm)', color: isOpen || isJustSaved || holdsLoaded ? 'var(--text-amber)' : 'var(--text-tile-subtext)', fontWeight: 600,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {group.folder}
        </span>
      )}
      {/* ── Live drag feedback — native title tooltips don't reliably show mid-drag ── */}
      {isProtectedHover && (
        <span style={{ fontSize: 9, color: 'var(--status-protected)', flexShrink: 0, whiteSpace: 'nowrap' }}>{t`Can't move to system folder`}</span>
      )}
      {isDropTarget && (
        <span style={{ fontSize: 9, color: 'var(--text-amber)', flexShrink: 0, whiteSpace: 'nowrap' }}>{t`Move to`} {group.folder}</span>
      )}
      {!protectedFolder && folderHasUndo && (
        <RowIconButton
          tooltip={t`Undo all moves into this folder (this session only)`}
          onClick={e => { e.stopPropagation(); handleUndoFolder(group.folder, group.files) }}
          onHoverChange={suppress}
          style={{ padding: '1px 2px' }}
        >
          <Undo2 size={10} />
        </RowIconButton>
      )}
      <span style={{ fontSize: 9, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', flexShrink: 0, minWidth: 22, textAlign: 'right' }}>
        {group.files.length}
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
    return <RowTooltip key={group.folder} title={folderRowTitle}>{row}</RowTooltip>
  }

  // ── Back to where the list was when the panel shows again (Setup → Library,
  // or the drawer reopening) instead of the top ─────────────────────────────
  const listRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!hidden && listRef.current) listRef.current.scrollTop = _libraryScrollTop
  }, [hidden])
  const previousSearch = useRef(deferredSearch)
  useLayoutEffect(() => {
    if (previousSearch.current === deferredSearch) return
    previousSearch.current = deferredSearch
    _libraryScrollTop = 0
    if (listRef.current) listRef.current.scrollTop = 0
  }, [deferredSearch])

  return (
    <div style={{ display: hidden ? 'none' : 'flex', flexDirection: 'column', height: '100%' }}>

      {/* ── Everything that finds and sorts songs, as one block (19. 12., the user): search,
          path, filters, tags and the folders. The songs themselves follow below it. ── */}
      <div data-tour="library-header" style={{
        margin: '10px 10px 8px', flexShrink: 0, overflow: 'hidden',
        ...(libraryFolder ? { border: '1px solid var(--accent-amber-dim-border)', borderRadius: 'var(--radius-lg)', background: 'var(--bg-row)' } : {}),
      }}>
        {libraryFolder ? (
          <>
          <div style={{ padding: '8px 8px 5px' }}>
            {!hidden && <><ResumeLesson /><LessonVersions /></>}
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
              <LibraryManager refresh={()=>refreshAfterFolderOp()} initial={Array.from(selectedPaths)}/>
              <button type="button" data-tour="library-folder" onClick={handlePickFolder} disabled={loading}>
                <FolderOpen size={14} aria-hidden="true" />{t`Import folder`}
              </button>
              <button type="button" disabled={loading || !libraryFiles.length}
                onClick={() => window.electronAPI.openFolderInExplorer(libraryFolder)}>
                <FolderOutput size={14} aria-hidden="true" />{t`Export library…`}
              </button>
            </div>

            {controls}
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
              <Tooltip title={t`New folder`} oneLine>
              <button
                onClick={() => handleCreateFolder()}
                style={{
                  padding: '3px 6px', borderRadius: 4, fontSize: 10,
                  border: '1px solid var(--border2)', background: 'transparent',
                  color: 'var(--text-inactive)', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}
                onMouseEnter={e => e.currentTarget.style.color = 'var(--text-amber)'}
                onMouseLeave={e => e.currentTarget.style.color = 'var(--text-inactive)'}
              >
                <Folders size={10} />
              </button>
              </Tooltip>
              <Tooltip title={showHiddenLibraryFiles ? t`Hide hidden files in library` : t`Reveal hidden files in library`} oneLine>
              <button
                onClick={() => setShowHiddenLibraryFiles(!showHiddenLibraryFiles)}
                style={{
                  padding: '3px 6px', borderRadius: 4, fontSize: 10,
                  border: showHiddenLibraryFiles ? '1px solid var(--accent-amber-strong)' : '1px solid var(--border2)',
                  background: showHiddenLibraryFiles ? 'var(--accent-amber-medium)' : 'transparent',
                  color: showHiddenLibraryFiles ? 'var(--text-amber)' : 'var(--text-inactive)',
                  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  transition: 'all 0.12s',
                }}
                onMouseEnter={e => { if (!showHiddenLibraryFiles) e.currentTarget.style.color = 'var(--text-amber)' }}
                onMouseLeave={e => { if (!showHiddenLibraryFiles) e.currentTarget.style.color = 'var(--text-inactive)' }}
              >
                <ChevronsDownUp size={10} />
              </button>
              </Tooltip>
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
              onOpenPicker={(x, y) => setTagPicker({ x, y, mode: 'pin' })}
            />
          </div>
          {/* The folders, folded away under one row; many of them scroll here */}
          {!lessonFilter && shownFolders.length > 0 && (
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
                <div style={{ maxHeight: '30vh', overflowY: 'auto', borderTop: '1px solid var(--bg-tile)' }} onScroll={() => setFolderContextMenu(null)}>
                  {shownFolders.map(folderRow)}
                </div>
              )}
            </div>
          )}
          </>
        ) : (
          <button
            onClick={handlePickFolder}
            data-tour="library-folder"
            className={folderAsked || tourShowing ? undefined : 'loop-nudge-blink'}
            style={{
              width: '100%', padding: '8px 0', borderRadius: 'var(--radius-md)',
              border: '1px dashed var(--text-amber)', background: 'transparent',
              color: 'var(--text-amber)', fontSize: 'var(--text-xs)', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              transition: 'all 0.15s',
            }}
          >
            <FolderOpen size={13} />
            {t`Import a MIDI folder`}
          </button>
        )}
      </div>

      {/* ── File list — also the library drop zone ── */}
      <div
        ref={listRef}
        style={{ flex: 1, overflowY: 'auto', position: 'relative' }}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onScroll={e => { if (!hidden) _libraryScrollTop = e.currentTarget.scrollTop; setContextMenu(null) }}
        onClick={e => { if (!(e.target as Element).closest('[role="menu"]')) setSelectedPaths(new Set()) }}
      >

        {/* ── Drag-over highlight — amber border + tint, pointer-events none ─── */}
        {isDragOver && (
          <div style={{
            position: 'absolute', inset: 0,
            border: '2px solid var(--text-amber)',
            background: 'var(--accent-amber-tint-bg)',
            pointerEvents: 'none',
            zIndex: 10,
          }} />
        )}

        {/* ── Drop error toast — scoped inside the panel, auto-dismissed ─────── */}
        {dropError && (
          <div style={{
            position: 'absolute', bottom: 8, left: 8, right: 8,
            background: 'var(--bg-panel2)', border: '1px solid var(--drag-handle-dot)',
            borderRadius: 5, padding: '6px 10px',
            color: 'var(--text-default)', fontSize: 'var(--text-xs)',
            textAlign: 'center', pointerEvents: 'none',
            zIndex: 11, boxShadow: '0 2px 8px rgba(0,0,0,0.4)',
          }}>
            {dropError}
          </div>
        )}

        {request && <LibraryAction request={request} close={() => setRequest(null)} refresh={async () => {
          setSelectedPaths(new Set())
          setSelectionAnchor(null)
          await refreshAfterFolderOp()
        }} />}
        {/* ── Right-click context menu — position:fixed escapes panel overflow ── */}
        {contextMenu && (() => {
          const targets = selectedPaths.has(contextMenu.path) ? [...selectedPaths] : [contextMenu.path]
          // Organize actions show unless EVERY selected file is read-only (Demo)
          const canOrganize = !targets.every(p => isReadOnlyFolder(currentFolderOf(p)))
          return (
          <ContextMenu ref={menuRef} x={contextMenu.x} y={contextMenu.y} className="library-actions" ariaLabel={t`File actions`}>
            <ContextMenuLabel>{t`Files`}</ContextMenuLabel>
            <ContextMenuItem
              onClick={() => {
                const path = contextMenu.path
                const name = filesByPath.get(path)?.name ?? path.split(/[\/]/).pop() ?? path
                setFileInfoTarget({ path, name })
                setContextMenu(null)
              }}
            >
              {t`File info`}
            </ContextMenuItem>
            <ContextMenuItem
              onClick={() => { window.electronAPI.showItemInFolder(contextMenu.path); setContextMenu(null) }}
            >
              {t`Export a copy…`}
            </ContextMenuItem>
            {!targets.some(path => isReadOnlyFolder(currentFolderOf(path))) && (
              <ContextMenuItem danger onClick={() => void deleteSongs(targets)}>
                {targets.length === 1 ? t`Delete…` : t`Delete ${targets.length} songs…`}
              </ContextMenuItem>
            )}
            <ContextMenuDivider />
            <ContextMenuLabel>{targets.length === 1 ? t`Manage song` : t`Manage ${targets.length} songs`}</ContextMenuLabel>
            {songActions(targets.length).filter(op => op !== 'Delete everywhere').map(op => (
              <ContextMenuItem key={op}
                disabled={targets.some(path => isReadOnlyFolder(currentFolderOf(path))) && !['Copy', 'Song details', 'Export ZIP', 'Back up selection'].includes(op)}
                danger={op === 'Reset progress' || op === 'Remove download'}
                onClick={() => {
                  setContextMenu(null)
                  setRequest({ op, paths: targets })
                }}>
                {op}…
              </ContextMenuItem>
            ))}
            <ContextMenuDivider />
            {/* ── A lesson version (prepared or rebuilt): its original, or away to the bin ── */}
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
                <ContextMenuItem
                  onClick={async () => {
                    const path = contextMenu.path
                    const name = path.split(/[\\/]/).pop() ?? path
                    setContextMenu(null)
                    const choice = await confirmDialog({
                      title: t`Remove this version?`,
                      message: t`“${name}” goes to the bin. The song as written and its other versions stay as they are.`,
                      buttons: [t`Remove`, t`Cancel`], destructiveIndex: 0, startOnSafe: true,
                    })
                    if (choice !== 0) return
                    const r = await window.electronAPI.removeVersion(path)
                    if (r.ok) await refreshAfterFolderOp()
                  }}
                >
                  {t`Remove this version`}
                </ContextMenuItem>
              </>
            )}
            {hiddenPaths.has(contextMenu.path) ? (
              <ContextMenuItem
                onClick={() => { unhideLibraryFile(contextMenu.path); setContextMenu(null) }}
              >
                {t`Unhide`}
              </ContextMenuItem>
            ) : (
              <ContextMenuItem
                onClick={() => { hideLibraryFile(contextMenu.path); setContextMenu(null) }}
              >
                {t`Hide from library`}
              </ContextMenuItem>
            )}

            {lastFolderOf.has(contextMenu.path) && (
              <ContextMenuItem
                onClick={() => { const path = contextMenu.path; setContextMenu(null); handleUndoMove(path) }}
              >
                {t`Undo move`}
              </ContextMenuItem>
            )}

            {/* ── Organize actions — hidden only if EVERY selected file is protected
                (Demo/Praxiano). A mixed selection still shows this: the move backend
                already skips protected-folder files individually (fs:moveLibraryFiles
                in main.ts), so hiding the whole block for one protected file in an
                otherwise-movable multi-select blocked the rest for no reason. ────── */}
            {canOrganize && (
              <ContextMenuItem
                onClick={async () => {
                  const moveSet = Array.from(selectedPaths.size > 0 ? selectedPaths : [contextMenu.path])
                  setContextMenu(null)
                  const name = await handleCreateFolder()
                  if (name) await moveFilesToFolder(moveSet, name)
                }}
              >
                {t`New folder from selection`}
              </ContextMenuItem>
            )}

            {exportAudioEnabled && (
              <ContextMenuItem
                onClick={() => {
                  const path = contextMenu.path
                  // either separator: a Windows path in one piece would otherwise
                  // become part of the export's file name
                  const name = filesByPath.get(path)?.name ?? path.split(/[\\/]/).pop() ?? path
                  // the song's name without its file extension (.mid, .gp5, .musicxml…)
                  setExportTarget({ path, name: name.replace(/\.[^.\\/]+$/, '') })
                  setContextMenu(null)
                }}
              >
                {t`Export to audio`}
              </ContextMenuItem>
            )}
            <ContextMenuItem
              onClick={() => {
                // the whole selection when the clicked song is part of it, otherwise just this song
                const paths = selectedPaths.size > 0 && selectedPaths.has(contextMenu.path) ? Array.from(selectedPaths) : [contextMenu.path]
                setTagPicker({ x: contextMenu.x, y: contextMenu.y, mode: 'song', paths })
                setContextMenu(null)
              }}
            >
              {t`Tag`}
            </ContextMenuItem>

            {/* ── Practising: the queue, practice mode, the Lesson arranger ── */}
            <ContextMenuDivider />
            <ContextMenuLabel>{t`Practice`}</ContextMenuLabel>
            {(() => {
              const paths = selectedPaths.size > 0 && selectedPaths.has(contextMenu.path) ? Array.from(selectedPaths) : [contextMenu.path]
              return (
                <ContextMenuItem onClick={() => { addToPracticeQueue(paths); setContextMenu(null) }}>
                  {paths.length > 1 ? t`Add ${paths.length} songs to practice queue` : t`Add to practice queue`}
                </ContextMenuItem>
              )
            })()}
            {/* opens the song in practice mode: a lesson as usual, any other song as it is */}
            {practiceOn && (
              <ContextMenuItem  onClick={() => { const path = contextMenu.path; setContextMenu(null); void trySongInPractice(path) }}>
                {t`Try it in practice mode`}
              </ContextMenuItem>
            )}
            {/* the Lesson arranger on this song: any song made a lesson, or a lesson opened on Ready (7. 12.) */}
            {(
              <ContextMenuItem onClick={() => { const path = contextMenu.path; setContextMenu(null); void openLessonArrangerFor(path, p => openSongByPath(p)) }}>
                {t`Lesson arranger…`}
              </ContextMenuItem>
            )}
            {canOrganize && realFolders.length > 0 && (
              <>
                <ContextMenuDivider />
                <MoveToFolder
                  key={contextMenu.seq}
                  folders={realFolders}
                  onMove={folder => {
                    const moveSet = Array.from(selectedPaths.size > 0 ? selectedPaths : [contextMenu.path])
                    setContextMenu(null)
                    moveFilesToFolder(moveSet, folder)
                  }}
                />
              </>
            )}
          </ContextMenu>
          )
        })()}

        {tagPicker && (
          <TagPicker
            x={tagPicker.x} y={tagPicker.y} mode={tagPicker.mode} paths={tagPicker.paths}
            onClose={closeTagPicker}
            onManage={() => useStore.getState().openSettingsWindow('midi-files-library')}          />
        )}

        {/* ── Folder right-click menu — Rename / Move selection here / Delete ── */}
        {folderContextMenu && (
          <ContextMenu ref={folderMenuRef} x={folderContextMenu.x} y={folderContextMenu.y} minWidth={180} className="library-actions" ariaLabel={t`Folder actions`}>
            <ContextMenuItem
              onClick={() => { const folder = folderContextMenu.folder; setFolderContextMenu(null); if (libraryFolder) window.electronAPI.openFolderInExplorer(`${libraryFolder}/${folder}`) }}
            >
              {t`Export folder…`}
            </ContextMenuItem>
            {!isProtectedFolder(folderContextMenu.folder) && (<>
              {folderOps.map(op => (
                <ContextMenuItem key={op} danger={op === 'Delete folder'} onClick={() => {
                  setRequest({ op, folder: folderContextMenu.folder.replaceAll('\\', '/') })
                  setFolderContextMenu(null)
                }}>{op}…</ContextMenuItem>
              ))}
              <ContextMenuItem
                onClick={() => { const folder = folderContextMenu.folder; setFolderContextMenu(null); moveFilesToFolder(Array.from(selectedPaths), folder) }}
                disabled={selectedPaths.size === 0}
              >
                {t`Move selected files here (${selectedPaths.size})`}
              </ContextMenuItem>
            </>)}
          </ContextMenu>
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
            <RowTooltip title={t`Right-click for options`} wrapperStyle={{ position: 'sticky', top: 0, zIndex: 5 }}>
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
                {chordTranscriptionEnabled ? (
                  <TranscriptIcon filePath={loadedFile.path} noteNaming={noteNaming} accidentals={accidentals} addTranscriptEntry={addTranscriptEntry} onHoverChange={suppress} isLoaded />
                ) : (
                  <RowIcon size={11} strokeWidth={1.5} style={{ color: 'var(--text-amber)', flexShrink: 0 }} />
                )}
                <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'baseline', gap: 6 }}>
                  <LibrarySongName path={loadedFile.path} name={libraryDisplayName(loadedFile.name, librarySongFirst)} spanStyle={FILENAME_SPAN_ACTIVE} />
                </div>
                {lastFolderOf.has(loadedFile.path) && (
                  <RowIconButton
                    tooltip={t`Move back: ${lastFolderOf.get(loadedFile.path) ?? t`library root`}`}
                    onClick={e => { e.stopPropagation(); handleUndoMove(loadedFile!.path) }}
                    onHoverChange={suppress}
                    style={{ padding: '2px 3px' }}
                  >
                    <Undo2 size={11} />
                  </RowIconButton>
                )}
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
          (deferredSearch || filter === 'starred' || !folders.some(g => g.files.length > 0)) && (
          <div style={{ padding: '16px 14px', fontSize: 'var(--text-xs)', color: 'var(--text-muted)', textAlign: 'center' }}>
            {deferredSearch
              ? t`No files matching "${deferredSearch}".`
              : filter === 'starred' ? t`No starred files yet.
Star a file with ★`
              : t`No MIDI files found.`}
          </div>
        )}

        {/* ── Standalone demo section shown when no library folder is set ─────── */}
        {!libraryFolder && !hideDemoFolder && demoFiles.length > 0 && (
          <div>
            <div style={{
              display: 'flex', alignItems: 'center', gap: 6,
              padding: '6px 10px', background: 'var(--bg-row)',
              borderBottom: '1px solid var(--bg-tile)',
            }}>
              <FolderOpen size={12} style={{ color: 'var(--accent-amber-icon-dim)', flexShrink: 0 }} />
              <span style={{ flex: 1, fontSize: 'var(--text-sm)', color: 'var(--text-tile-subtext)', fontWeight: 600 }}>Demo</span>
              <span style={{ fontSize: 9, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{demoFiles.length}</span>
            </div>
            {(librarySongFirst ? sortBySong(demoFiles) : demoFiles).filter((f: { name: string; path: string }) => showHiddenLibraryFiles || !hiddenPaths.has(f.path)).map(file => {
              const isLoaded = !!loadedFilePath &&
                file.path.replace(/\\/g, '/') === loadedFilePath.replace(/\\/g, '/')
              const isHidden = hiddenPaths.has(file.path)
              const fmt = detectForeignFormat(file.path)
              const RowIcon = fmt === 'musicxml' ? FileCode2 : fmt === 'guitarpro' ? Guitar : FileMusic
              return (
                <RowTooltip key={file.path} title={t`Right-click for options`}>
                {suppress => (
                <div
                  style={{
                    display: 'flex', alignItems: 'center', gap: 6,
                    padding: '8px 10px 8px 26px', borderBottom: '1px solid var(--border-row)',
                    cursor: 'pointer', transition: 'background 0.08s',
                    background: isLoaded ? 'var(--accent-amber-medium)' : 'transparent',
                  }}
                  onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = isLoaded ? 'var(--accent-amber-medium)' : 'var(--bg-tile)'}
                  onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = isLoaded ? 'var(--accent-amber-medium)' : 'transparent'}
                  onClick={() => handleLoadFile(file.path)}
                  onContextMenu={e => handleContextMenu(e, file.path)}
                  data-tour="library-song"
                >
                  {/* ── Icon doubles as transcript trigger when transcription is on; otherwise shows format-specific icon ── */}
                  {chordTranscriptionEnabled ? (
                    <TranscriptIcon filePath={file.path} noteNaming={noteNaming} accidentals={accidentals} addTranscriptEntry={addTranscriptEntry} onHoverChange={suppress} isLoaded={isLoaded} />
                  ) : (
                    <RowIcon size={11} strokeWidth={1.5} style={{ color: isHidden ? 'var(--text-amber-dimmest)' : isLoaded ? 'var(--text-amber)' : 'var(--text-muted)', flexShrink: 0 }} />
                  )}
                  <LibrarySongName path={file.path} name={libraryDisplayName(file.name, librarySongFirst)} spanStyle={isHidden ? FILENAME_SPAN_HIDDEN : isLoaded ? FILENAME_SPAN_ACTIVE : FILENAME_SPAN_DEFAULT} />
                </div>
                )}
                </RowTooltip>
              )
            })}
          </div>
        )}

        <WindowedSongRows files={listFiles} enabled={!hidden} pinnedHeader={!!loadedFile}
          renderRow={(file, index) => songRow(file, listPaths, index)} />

        {/* ── Library-root drop zone — moves dragged files back to root ─────── */}
        {draggingPaths && (
          <div
            onDragOver={e => { e.preventDefault(); e.stopPropagation(); setDragOverFolder('__root__') }}
            onDragLeave={() => setDragOverFolder(null)}
            onDrop={e => handleFolderDrop(e, null)}
            style={{
              padding: '10px', margin: '6px 10px', borderRadius: 4, textAlign: 'center',
              fontSize: 9, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)',
              border: `1px dashed ${dragOverFolder === '__root__' ? 'var(--accent-amber-strong)' : 'var(--border2)'}`,
              background: dragOverFolder === '__root__' ? 'var(--accent-amber-subtle)' : 'transparent',
            }}
          >
            {t`Drop here to move to library root`}
          </div>
        )}
      </div>

      {openGroup && !hidden && (() => {
        const protectedFolder = isProtectedFolder(openGroup.folder)
        return (
          <LibraryFolderBox
            key={openGroup.folder} folder={openGroup.folder} count={openGroupPaths.length} closing={folderClosing}
            dropTarget={!protectedFolder && dragOverFolder === openGroup.folder}
            onClose={closeFolder} onScroll={() => setContextMenu(null)}
            // songs dragged from the list can be dropped into the open box as well
            onDragOver={protectedFolder || !draggingPaths ? undefined : e => { e.preventDefault(); e.stopPropagation(); setDragOverFolder(openGroup.folder) }}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOverFolder(null) }}
            onDrop={protectedFolder || !draggingPaths ? undefined : e => { void handleFolderDrop(e, openGroup.folder) }}
          >
            <WindowedSongRows files={openGroup.files} renderRow={(file, index) => songRow(file, openGroupPaths, index, closeFolder)} />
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
            setLibraryFiles(useStore.getState().libraryFiles.map(f => f.path === oldPath ? { path: newPath, name: newName } : f))
            remapLibraryPaths([{ oldPath, newPath }])
            setFileInfoTarget({ path: newPath, name: newName })
          }}
        />
      )}
    </div>
  )
})

// ─── Settings Panel ──────────────────────────────────────────────────────────



function SettingsPanel() {
  const settingsPanelOpen = useStore((s) => s.settingsPanelOpen)
  const setSettingsPanelOpen = useStore((s) => s.setSettingsPanelOpen)
  const libraryWidth = useStore((s) => s.libraryWidth)
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth)
  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const panelWidth = libraryPanelWidth(libraryWidth, windowWidth)
  const maxWidth = libraryPanelWidth(LIBRARY_MAX_WIDTH, windowWidth)
  const resize = (width: number) => useStore.getState().setLibraryWidth(Math.min(width, maxWidth))
  const drag = useRef<{ x: number; width: number } | null>(null)
  const libraryButton = useRef<HTMLButtonElement>(null)

  return (
    <div className="player-drawer" style={{ width: settingsPanelOpen ? panelWidth : undefined }}>
      <div className="player-drawer-body">
        <div className="settings-drawer-tabs" data-tour={settingsPanelOpen ? 'drawer-tabs' : undefined}
          data-collapsed={!settingsPanelOpen} role="group" aria-label={t`Player panel`}>
          <button ref={libraryButton} data-tour={settingsPanelOpen ? 'tab-library' : undefined}
            aria-label={settingsPanelOpen ? t`Library` : t`Open Library`}
            data-hint={settingsPanelOpen ? t`Library` : t`Open Library`}
            aria-expanded={settingsPanelOpen} onClick={() => setSettingsPanelOpen(true)}>
            <Library size={18} />
            {settingsPanelOpen && <span>{t`Library`}</span>}
          </button>
          {settingsPanelOpen && (
            <button className="drawer-close" aria-label={t`Close panel`} data-hint={t`Close panel`}
              onClick={() => {
                setSettingsPanelOpen(false)
                libraryButton.current?.focus({preventScroll:true})
              }}>
              <ChevronLeft size={18} />
            </button>
          )}
        </div>
        {settingsPanelOpen && <>
          {/* Panel content */}
          <div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <LibraryPanel hidden={false} />
          </div>

          <div className="library-optional-actions">
            <DevModeBadge />
            <RateButton />
          </div>

        </>}
      </div>
      {settingsPanelOpen && maxWidth > LIBRARY_MIN_WIDTH && (
        <div className="drawer-resize app-no-drag" role="separator" tabIndex={0}
          aria-label={t`Panel width`} aria-orientation="vertical"
          aria-valuemin={LIBRARY_MIN_WIDTH} aria-valuemax={maxWidth} aria-valuenow={panelWidth}
          data-hint={t`Drag or use the arrow keys to resize. Double-click to reset.`}
          onPointerDown={e => {
            if (e.button !== 0 || !e.isPrimary) return
            e.preventDefault()
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { x: e.clientX, width: panelWidth }
          }}
          onPointerMove={e => {
            if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
            resize(drag.current.width + e.clientX - drag.current.x)
          }}
          onLostPointerCapture={() => { drag.current = null }}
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
