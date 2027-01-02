import { PlaylistViews, PlaylistSearch, usePlaylistSearch } from './PlaylistControls'
import './playlist.css'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { ListOrdered, ChevronUp, ChevronDown, X, Settings2, Sparkles, GraduationCap } from 'lucide-react'
import { useDragAnywhere } from '../Practice/practiceBar'
import { DragGrip } from '../DragGrip'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import { stepInView, nextInView, inView } from '../../utils/queueView'
import { useQueueView, useShownQueue, queueSongKind } from '../../practice/queueViewState'
import { usePracticing } from '../../piano/usePianoTransport'
import { queueStep, openQueueAt } from '../../utils/queueControl'
import { getLibraryDragPaths, setLibraryDragPaths } from '../../utils/libraryDrag'
import { libraryDisplayName } from '../../utils/libraryNames'
import { LibrarySongName } from '../SettingsPanel/LibrarySongName'
import Tooltip, { useTooltipWindow } from '../Tooltip'
import { holdWindowDrag } from '../ContextMenu'
import { useReadyScan, scanForPracticeReady, stopReadyScan, readyToAdd, rescanForLessons, checkOffered } from '../../practice/scanReady'
import { useHandPrescan, prescanLibrary } from '../../practice/handPrescan'

// ── Scan for practice-ready songs (practice/scanReady.ts): the last row of the
// playlist's Lessons view, in playback and in practice mode. The button has a
// row of its own (Clear on its right); what it found goes underneath.
// Dev mode only until 2.0.
const FOOT_H = 26
/** A plain button at the foot of the playlist: white words, a border */
function FootButton({ label, onClick, disabled = false, ...rest }: { label: string; onClick: () => void; disabled?: boolean } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'disabled'>) {
  return (
    <button {...rest} onClick={onClick} disabled={disabled}
      style={{ height: FOOT_H, boxSizing: 'border-box', padding: '0 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-popover)', background: 'none', whiteSpace: 'nowrap',
        color: 'var(--text-bright)', opacity: disabled ? 0.45 : 1, cursor: disabled ? 'default' : 'pointer', fontSize: 'var(--text-xs)', fontFamily: 'var(--font-ui)', fontWeight: 600 }}>
      {label}
    </button>
  )
}

function ScanReadyRow({ onClear, clearTitle, clearTip, compact }: { compact?: boolean; onClear?: (() => void) | null; clearTitle: string; clearTip: string }) {
  const { running, rescanning, done, total, added, versions } = useReadyScan()
  // the background reading has looked at the whole Library: the answer is known, adding is instant
  const bgDone = useHandPrescan(s => !s.running && s.finished !== null)
  const reading = useHandPrescan(s => s.running)
  const readDone = useHandPrescan(s => s.done)
  const readTotal = useHandPrescan(s => s.total)
  const library = useStore(s => s.libraryFiles)
  const busy = rescanning || reading
  const kinds = useHandPrescan(s => s.kinds)
  const queued = useStore(s => s.queue.paths)
  // how many of them aren't in the queue yet
  const bg = useMemo(() => {
    if (!bgDone) return null
    return readyToAdd(queued).add.length
  }, [bgDone, queued, added, kinds, library])
  // "1 song added." belongs to the last press, not to the next time the list opens
  useEffect(() => () => { if (!useReadyScan.getState().running) useReadyScan.setState({ added: null, versions: 0 }) }, [])
  // ... and none whose file was deleted: asked when the list opens or changes,
  // and on coming back to Praxiano from the folder
  useEffect(() => {
    if (!bgDone) return
    const ask = () => void checkOffered()
    ask()
    window.addEventListener('focus', ask)
    return () => window.removeEventListener('focus', ask)
  }, [bgDone, queued, library])
  const row: React.CSSProperties = {
    width: '100%', padding: '8px 10px', borderTop: '1px solid var(--bg-tile)', textAlign: 'left',
    display: 'flex', alignItems: 'center', gap: 6, fontSize: 10, fontFamily: 'var(--font-ui)', boxSizing: 'border-box',
  }
  if (running) {
    return (
      <div style={{ ...row, color: 'var(--text-muted)' }}>
        <Sparkles size={11} style={{ color: 'var(--text-amber)', flexShrink: 0 }} />
        <span style={{ flex: 1 }}>{t`Looking for songs ready to practise… ${done} of ${total}`}</span>
        <button onClick={stopReadyScan} style={{ padding: 0, border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-amber)', fontSize: 10, fontFamily: 'var(--font-ui)', textDecoration: 'underline', textUnderlineOffset: 2 }}>
          {t`Stop`}
        </button>
      </div>
    )
  }
  return (
    <div style={{ ...row, flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
      <div className="queue-scan-actions" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto auto', alignItems: 'center', gap: 6 }}>
        <Tooltip title={bg !== null ? t`Add practice-ready songs` : t`Scan for practice-ready songs`}
          description={bg !== null
            ? t`Adds the songs ready to practise to the end of the playlist. Praxiano found them while reading your Library in the background.`
            : t`Reads every song in your Library and adds the ones ready to practise to the end of the playlist.`}>
          <button onClick={() => void scanForPracticeReady()} disabled={bg === 0}
            style={{
              justifySelf: 'start', maxWidth: '100%', overflow: 'hidden', display: 'inline-flex', alignItems: 'center', gap: 6, height: FOOT_H, boxSizing: 'border-box', padding: '0 10px', borderRadius: 'var(--radius-sm)', cursor: bg === 0 ? 'default' : 'pointer',
              border: '1px solid var(--accent-amber-strong)', background: 'var(--accent-amber-subtle)', color: 'var(--text-amber)', opacity: bg === 0 ? 0.55 : 1,
              fontSize: 'var(--text-xs)', fontFamily: 'var(--font-ui)', fontWeight: 600, whiteSpace: 'nowrap',
            }}>
            <Sparkles size={12} /> {compact
              ? bg === null ? t`Find lessons` : bg === 0 ? t`Up to date` : bg === 1 ? t`Add 1 lesson` : t`Add ${bg} lessons`
              : bg === null ? t`Scan for practice-ready songs` : bg === 0 ? t`No new practice-ready songs` : bg === 1 ? t`Add 1 practice-ready song` : t`Add ${bg} practice-ready songs`}
          </button>
        </Tooltip>
        {/* the Library folder read again from disk; how far it is goes underneath */}
        <Tooltip title={t`Rescan the Library`} description={t`Looks through your Library folder again for lessons: songs added, changed or deleted since.`}>
          <FootButton label={t`Rescan`} onClick={() => void rescanForLessons()} disabled={busy} />
        </Tooltip>
        <Tooltip title={clearTitle} description={clearTip}>
          <FootButton label={t`Clear`} onClick={() => { useReadyScan.setState({ added: null, versions: 0 }); onClear?.() }} disabled={!onClear} />
        </Tooltip>
      </div>
      {busy && (
        <span style={{ color: 'var(--text-dim)', fontSize: 10, lineHeight: 1.4 }}>
          {readTotal > 0 ? t`Looking through the Library… ${readDone} of ${readTotal}` : t`Looking through the Library…`}
        </span>
      )}
      {added !== null && !busy && (
        <span style={{ color: 'var(--text-dim)', fontSize: 10, lineHeight: 1.4 }}>
          {added === 0 ? t`No new songs found.` : added === 1 ? t`1 song added.` : t`${added} songs added.`}
          {versions > 0 && (versions === 1 ? t` 1 other version of a song was left out.` : t` ${versions} other versions of songs were left out.`)}
        </span>
      )}
    </div>
  )
}

// ── The filter at the top of the playlist (utils/queueView.ts): All | Lessons
// in playback mode, Lessons | To prepare in practice mode, each with its count.
// ── Practice queue in the top bar (Queue), after the key ──
// A button showing how many songs are queued; a click drops down the queue:
// previous / next song, the list (click a song to open it, drag to reorder, × to
// take it out) and Clear queue. Songs come in from the Library with right-click ›
// Add to queue, or by dragging them onto the button or into the open list. The
// Library's folders are never replaced by it.
// While the open song is the queue's current one, hovering the button shows a
// small card instead of the plain tooltip: which song of how many, what happens
// when it ends, and a Queue settings link (a card, since a tooltip can't be clicked).

const ROW_HEIGHT = 40
const VISIBLE_ROWS = 8
const PANEL_W = 430


const SONG: CSSProperties = { fontSize: 'var(--text-sm)', color: 'var(--text-bright)', fontFamily: 'var(--font-ui)' }
const SONG_CURRENT: CSSProperties = { ...SONG, fontWeight: 700 }
const FILE: CSSProperties = { ...SONG, color: 'var(--text-muted)' }
const FILE_CURRENT: CSSProperties = { ...FILE, color: 'var(--text-amber)', fontWeight: 500 }

const norm = (p: string | undefined) => (p ?? '').replace(/\\/g, '/').toLowerCase()

// `practice`: practice mode's header look (icon + PLAYLIST), same list
export function QueueButton({ beforeOpenSong }: { beforeOpenSong?: () => void } = {}) {
  const practice = usePracticing()
  // practice mode: the songs its tab shows; in the top bar the whole playlist,
  // so a song added to the other tab still counts
  const shownCount = useShownQueue(useQueueView()).length
  const allCount = useStore(s => s.queue.paths.length)
  const count = practice ? shownCount : allCount
  // the open song is the queue's current one (opened from the queue, or Alt + ↓ / ↑)
  const currentPath = useStore(s => s.queue.paths[s.queue.index])
  const songPath = useStore(s => s.midi?._filePath)
  const queued = useMemo(() => !!currentPath && norm(currentPath) === norm(songPath), [currentPath, songPath])
  const [open, setOpen] = useState<{ x: number; y: number } | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [card, setCard] = useState(false)
  const showQueuedHint = useTooltipWindow(card && queued && !open)
  const hideCard = useRef<ReturnType<typeof setTimeout> | null>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const showCard = () => { if (hideCard.current) clearTimeout(hideCard.current); setCard(true) }
  const leaveCard = () => { if (hideCard.current) clearTimeout(hideCard.current); hideCard.current = setTimeout(() => setCard(false), 180) }
  useEffect(() => () => { if (hideCard.current) clearTimeout(hideCard.current) }, [])
  useEffect(() => { if (open) setCard(false) }, [open])

  const place = () => {
    const r = btnRef.current?.getBoundingClientRect()
    if (!r) return null
    return { x: Math.max(8, Math.min(r.left, window.innerWidth - PANEL_W - 8)), y: r.bottom + 8 }
  }

  // Closes on a click outside (not a press: dragging a song in from the Library
  // keeps it open) or Esc
  useEffect(() => {
    if (!open) return
    const letGo = holdWindowDrag()   // a click in the header reaches the page while it's open
    const onClick = (e: MouseEvent) => {
      const n = e.target as Node
      if (!panelRef.current?.contains(n) && !btnRef.current?.contains(n)) setOpen(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (e.target instanceof HTMLInputElement && panelRef.current?.contains(e.target) && e.target.value) return
      e.preventDefault()
      e.stopPropagation()
      setOpen(null)
      btnRef.current?.focus()
    }
    const onResize = () => setOpen(place())
    window.addEventListener('click', onClick, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', onResize)
    return () => {
      letGo()
      window.removeEventListener('click', onClick, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', onResize)
    }
  }, [open])

  const takeLibraryDrop = () => {
    const paths = getLibraryDragPaths()
    if (paths?.length) useStore.getState().queueAdd(paths)
    setLibraryDragPaths(null)
  }

  const active = !!open || dragOver
  return (
    <>
      <Tooltip title={practice ? t`Playlist` : t`Practice queue`} description={practice ? t`Click to open your practice queue.` : t`Create your practice playlist.
Click to edit.`} placement="bottom" disabled={!!open || queued}>
        <button ref={btnRef} className="app-no-drag" aria-label={t`Practice queue: ${count} songs`} aria-expanded={!!open}
          onMouseEnter={() => { if (queued) showCard() }}
          onMouseLeave={leaveCard}
          onClick={() => { setCard(false); setOpen(o => o ? null : place()) }}
          onDragOver={e => { if (getLibraryDragPaths()) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDragOver(true) } }}
          onDragLeave={() => setDragOver(false)}
          onDrop={e => { e.preventDefault(); setDragOver(false); takeLibraryDrop() }}
          style={dragOver ? { background: 'var(--accent-amber-subtle)', border: '1px dashed var(--text-amber)' } : undefined}>
          <ListOrdered size={19} />
          {t`Playlist`}
          <small style={{ marginLeft: 'auto', color: active || count ? 'var(--text-amber)' : 'var(--text-muted)' }}>{count}</small>
        </button>
      </Tooltip>
      {showQueuedHint && btnRef.current && createPortal(
        <QueuedSongCard anchor={btnRef.current.getBoundingClientRect()} onEnter={showCard} onLeave={leaveCard} onDone={() => { setCard(false); setOpen(place()) }} practice={practice} />,
        btnRef.current?.closest('dialog') ?? document.body)}
      {open && createPortal(<QueuePanel beforeOpenSong={beforeOpenSong} panelRef={panelRef} x={open.x} y={open.y} onClose={() => setOpen(null)} />, btnRef.current?.closest('dialog') ?? document.body)}
    </>
  )
}

// ── The card for a song opened from the queue ────────────────────────────────
function QueuedSongCard({ anchor, onEnter, onLeave, onDone, practice = false }: { anchor: DOMRect; onEnter: () => void; onLeave: () => void; onDone: () => void; practice?: boolean }) {
  const queue = useStore(s => s.queue)
  const action = useStore(s => s.queueEndAction)
  const shown = useShownQueue(useQueueView())
  const last = nextInView(queue, shown, 1) === null
  const at = shown.indexOf(queue.index)
  const ends: Record<typeof action, string> = {
    ask: t`a small card asks whether to play it again, go to the next song or stop the queue.`,
    next: last ? t`the queue is done: this is its last song.` : t`the next song starts after a 3-second countdown.`,
    repeat: t`it plays again, until you move on.`,
    stop: t`nothing happens: move on when you're ready.`,
  }
  const W = 260
  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - W - 8))
  return (
    <div className="app-no-drag praxiano-modal-glow" onMouseEnter={onEnter} onMouseLeave={onLeave}
      style={{
        position: 'fixed', top: anchor.bottom + 6, left, width: W, zIndex: 99999,
        background: 'var(--bg-tooltip)', border: '1px solid var(--accent-amber-strong)', borderRadius: 6, padding: '6px 10px',
        display: 'flex', flexDirection: 'column', gap: 5,
        '--_modal-shadow': 'var(--elevation-strip)',
      } as CSSProperties}>
      <div style={{ fontSize: 9, fontFamily: 'var(--font-ui)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-amber)', whiteSpace: 'nowrap' }}>
        {t`Practice queue`}
        <span style={{ textTransform: 'none', letterSpacing: '0.02em' }}>{at === -1 ? t`: ${shown.length} songs` : t`: song ${at + 1} of ${shown.length}`}</span>
      </div>
      <div style={{ fontSize: 10, fontFamily: 'var(--font-ui)', lineHeight: 1.4, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span>{t`Press Play when you're ready. When this song ends, ${ends[action]}`}</span>
        {!practice && <span>{t`Alt + ↓ and Alt + ↑ open the next and previous song, going round at either end.`}</span>}
      </div>
      <button onClick={onDone}
        style={{ alignSelf: 'flex-start', display: 'flex', alignItems: 'center', gap: 4, padding: 0, border: 'none', background: 'none', cursor: 'pointer',
          fontSize: 10, fontFamily: 'var(--font-ui)', color: 'var(--text-amber)', textDecoration: 'underline', textUnderlineOffset: 2 }}>
        <Settings2 size={10} />
        {t`Open queue`}
      </button>
    </div>
  )
}

function QueueEndChoice() {
  const action = useStore(s => s.queueEndAction)
  return <label className="queue-end-choice">
    {t`When a song ends`}
    <select value={action} onChange={e => useStore.getState().setQueueEndAction(e.target.value as typeof action)}>
      <option value="ask">{t`Ask`}</option>
      <option value="next">{t`Play next`}</option>
      <option value="repeat">{t`Repeat`}</option>
      <option value="stop">{t`Stop`}</option>
    </select>
  </label>
}

export function QueuePanel({ panelRef, x, y, onClose, beforeOpenSong, embedded }: { embedded?: boolean; beforeOpenSong?: () => void; panelRef: React.RefObject<HTMLDivElement | null>; x: number; y: number; onClose: () => void }) {
  const practice = usePracticing()
  const queue = useStore(s => s.queue)
  const openPath = useStore(s => (s.midi as any)?._filePath as string | undefined)
  const songFirst = useStore(s => s.librarySongFirst)
  const { off, dragProps } = useDragAnywhere('playlist')
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const [libraryOver, setLibraryOver] = useState(false)
  // which of the playlist's songs show (utils/queueView.ts), and a word when
  // songs dropped in went to another view
  const view = useQueueView()
  const [note, setNote] = useState<string | null>(null)
  const search = usePlaylistSearch(view)
  const { shown, term, results } = search
  const currentVisible = results.includes(queue.index)
  const list = useRef<HTMLDivElement>(null)
  const selected = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = list.current
    if (!node) return
    if (selected.current) selected.current.scrollIntoView({block:'nearest'})
    else node.scrollTop=0
  }, [view, term, queue.index, currentVisible, x, y])
  function step(direction: 1 | -1) {
    if (!term) return queueStep(direction)
    const index = stepInView(queue, results, direction)
    if (index !== null) void openQueueAt(index, useStore.getState().playbackState === 'playing')
  }
  const hasPrev = stepInView(queue, results, -1) !== null
  const hasNext = stepInView(queue, results, 1) !== null
  // opening the playlist looks at the Library again: a song approved or
  // changed since shows where it belongs at once
  useEffect(() => { void prescanLibrary() }, [])
  const clearShown = () => {
    const s = useStore.getState()
    if (view === 'all') s.queueClear()
    else s.queueRemoveMany(shown.map(i => s.queue.paths[i]))
  }
  const clearTitle = view === 'lessons' ? t`Clear lessons` : view === 'all' ? t`Clear queue` : t`Clear these songs`
  const clearTip = view === 'all' ? t`Takes every song out of the playlist. The files stay where they are.` : t`Takes the songs in this tab out of the playlist. The other tab keeps its songs, and the files stay where they are.`
  const tellIfElsewhere = (paths: string[]) => {
    if (view === 'all' || !paths.length) return
    const away = paths.filter(p => !inView(view, queueSongKind(p)))
    if (!away.length) { setNote(null); return }
    const where = practice ? (view === 'lessons' ? t`To prepare` : t`Lessons`) : (view === 'lessons' ? t`Songs` : t`Lessons`)
    setNote(away.length === 1 ? t`1 song added; it shows under ${where}.` : t`${away.length} songs added; they show under ${where}.`)
  }

  const accepts = () => dragFrom !== null || !!getLibraryDragPaths()
  const finishDrag = () => { setDragFrom(null); setDropAt(null); setLibraryOver(false) }
  const dropOn = (index: number) => {
    const fromLibrary = getLibraryDragPaths()
    if (dragFrom !== null) useStore.getState().queueMove(dragFrom, dragFrom < index ? index - 1 : index)
    else if (fromLibrary?.length) {
      // dropped in the middle: the new songs go where they were dropped
      const before = useStore.getState().queue.paths.length
      useStore.getState().queueAdd(fromLibrary)
      const added = useStore.getState().queue.paths.length - before
      for (let k = 0; k < added; k++) useStore.getState().queueMove(before + k, index + k)
      tellIfElsewhere(useStore.getState().queue.paths.slice(index, index + added))
      setLibraryDragPaths(null)
    }
    finishDrag()
  }

  const prepareOpen = () => {
    if (!embedded) onClose()
    beforeOpenSong?.()
  }
  return (
    <div ref={panelRef} className={embedded ? 'playlist-panel queue-drawer app-no-drag' : 'playlist-panel app-no-drag praxiano-modal-glow'} role={embedded ? 'region' : 'dialog'} aria-label={t`Practice queue`}
      onDragOver={e => { if (accepts()) { e.preventDefault(); if (dragFrom === null) setLibraryOver(true) } }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) { setLibraryOver(false); setDropAt(null) } }}
      onDrop={e => { e.preventDefault(); dropOn(queue.paths.length) }}
      style={embedded ? undefined : {
        position: 'fixed', '--playlist-x': (x+off.x)+'px', '--playlist-y': (y+off.y)+'px', '--playlist-width':PANEL_W+'px', zIndex: 1000,
        background: 'var(--bg-modal)', border: `1px solid ${libraryOver ? 'var(--text-amber)' : 'var(--accent-amber-strong)'}`,
        borderRadius: 'var(--radius-md)', overflow: 'hidden',
        '--_modal-shadow': 'var(--elevation-popover)',
      } as React.CSSProperties}>
      <div className={embedded ? 'playlist-tools library-group' : 'playlist-tools'}>
        <div {...(embedded ? {} : dragProps)} className="playlist-header">
          {!embedded && <DragGrip />}
          <PlaylistSearch search={search} beforeOpen={prepareOpen} compact={embedded} />
          <button aria-label={t`Previous song`} data-hint={t`Previous song`} disabled={!hasPrev} onClick={() => step(-1)}><ChevronUp size={18} /></button>
          <button aria-label={t`Next song`} data-hint={t`Next song`} disabled={!hasNext} onClick={() => step(1)}><ChevronDown size={18} /></button>
          {!embedded && <button data-close-playlist aria-label={t`Close playlist`} onClick={onClose}><X size={18}/></button>}
        </div>
        <PlaylistViews view={view} />
        <QueueEndChoice />
      </div>

      <div className={embedded ? 'queue-results library-group' : 'queue-results'}>
        <div ref={list} className="amber-scroll playlist-list" style={{ maxHeight: embedded ? undefined : ROW_HEIGHT * VISIBLE_ROWS, overflowY: 'auto' }}>
          {results.length === 0 ? (
            embedded ? <div className="queue-empty">
              {term ? t`No matching songs in this tab.` : <>
                <span>{view === 'lessons' ? t`No lessons queued.` : view === 'prepare' ? t`Nothing to prepare.` : t`No songs queued.`}</span>
                <button onClick={onClose}>{t`Browse files`}</button>
              </>}
            </div> : <div style={{ minHeight: ROW_HEIGHT * 2, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '8px 16px', boxSizing: 'border-box', textAlign: 'center',
              fontSize: 13, lineHeight: 1.45, color: libraryOver ? 'var(--text-amber)' : 'var(--text-muted)', fontFamily: 'var(--font-ui)' }}>
              {term ? t`No matching songs in this tab.` : libraryOver ? t`Drop here to add to the queue`
                : view === 'lessons' && !practice ? t`No lessons in the playlist yet. Add the ones ready to practise below, or make a song a lesson in the Lesson arranger.`
                : view === 'lessons' ? t`No lessons in the playlist yet. Add the songs ready to practise below, or pick a song in To prepare and approve its hands.`
                : view === 'prepare' ? t`Nothing to prepare: every song here is a lesson. Add songs from the Library with right-click › Add to practice queue, or drag them here.`
                : t`Right-click songs in the Library › Add to practice queue, or drag them here`}
            </div>
          ) : results.map((i, at) => {
            const path = queue.paths[i]
            const current = i === queue.index
            const lesson = view === 'lessons' || (view === 'all' && queueSongKind(path) === 'lesson')
            const isOpen = current && norm(path) === norm(openPath)
            return (
              <div key={path} ref={current ? selected : undefined} className="playlist-entry"
                onClick={() => { prepareOpen(); void openQueueAt(i, false) }}
                draggable
                onDragStart={e => { setDragFrom(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', path) }}
                onDragEnd={finishDrag}
                onDragOver={e => { if (accepts()) { e.preventDefault(); e.stopPropagation(); setDropAt(i) } }}
                onDrop={e => { e.preventDefault(); e.stopPropagation(); dropOn(i) }}
                data-open={isOpen || undefined}
                style={{ gridTemplateColumns: `18px ${lesson ? '14px ' : ''}minmax(0, 1fr) auto`,
                  boxShadow: dropAt === i ? 'inset 0 2px var(--text-amber)' : undefined,
                  opacity: dragFrom === i ? 0.5 : 1 }}>
                <span style={{ fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', textAlign: 'right' }}>{at + 1}</span>
                {/* the lesson hat stays put in front while a long name scrolls */}
                {lesson && (
                  <Tooltip title={t`Lesson`} description={t`Ready to practise.`} oneLine>
                    <span style={{ display: 'flex' }}><GraduationCap size={14} aria-label={t`Lesson`} style={{ color: 'var(--text-amber)' }} /></span>
                  </Tooltip>
                )}
                <button className="playlist-song" data-hint={path} aria-current={isOpen?'true':undefined}>
                  <LibrarySongName path={path} name={libraryDisplayName(path.split(/[\\/]/).pop() ?? path, songFirst)} spanStyle={embedded ? (isOpen ? FILE_CURRENT : FILE) : (isOpen ? SONG_CURRENT : SONG)} />
                </button>
                <Tooltip title={t`Remove from queue`} oneLine>
                  <button aria-label={t`Remove from queue`} data-hint={path} onClick={e => { e.stopPropagation(); useStore.getState().queueRemove(path) }}
                    style={{ display: 'flex', padding: 2, border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
                    onMouseEnter={e => { e.currentTarget.style.color = 'var(--text-amber)' }}
                    onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-muted)' }}>
                    <X size={16} />
                  </button>
                </Tooltip>
              </div>
            )
          })}
        </div>
        {term ? <div className="playlist-count" role="status">{t`${results.length} of ${shown.length} songs`}</div> : <div className="playlist-footer">
        {note && (
          <div role="status" style={{ padding: '6px 10px', borderTop: '1px solid var(--bg-tile)', fontSize: 10, lineHeight: 1.4, color: 'var(--text-dim)', fontFamily: 'var(--font-ui)' }}>{note}</div>
        )}
        {/* Clear: only what this tab shows. In Lessons it's at the end of the Add row */}
        {view === 'lessons'
          ? <ScanReadyRow compact={embedded} clearTitle={clearTitle} clearTip={clearTip} onClear={shown.length > 0 ? clearShown : null} />
          : shown.length > 0 && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '8px 10px', borderTop: '1px solid var(--bg-tile)' }}>
              <Tooltip title={clearTitle} description={clearTip}><FootButton label={t`Clear`} onClick={clearShown} /></Tooltip>
            </div>
          )}
        </div>}
      </div>
    </div>
  )
}
