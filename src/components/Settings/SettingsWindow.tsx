import { isAndroidApp } from '../../platform/android/runtime'
import { useId, useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { BookOpen, Search, X } from 'lucide-react'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import Tooltip from '../Tooltip'
import PraxianoMark from '../PraxianoMark'
import { DragGrip, ResizeGrip } from '../DragGrip'
import LicensesLink from '../LicensesLink'
import { GROUPS, SETTINGS, type GroupInfo, type SettingId } from './catalog'
import { searchSettings, MIN_CARD_WIDTH, CARD_GAP } from './search'
import { SettingCard, settingAvailable } from './SettingCard'
import { UpdateButton, RateButton, DevModeBadge } from './controls'
import { GROUP_ICONS } from './groupIcons'
import { TAB_ASIDES } from './defs/midi'
import { simAvailable } from '../../utils/midiSimulator'
import { fitFrame, defaultFrame, resizeFrame, frameZoom, type Frame, type Edge } from '../../utils/settingsFrame'

// ── Settings window — every setting, by group, with full descriptions.
// Opened from navigation or Ctrl + ,.
// Same size for every group; only the content area scrolls. ─────────────

// Dev Tools is listed (and searched) only in dev mode
const SHOWN_GROUPS = GROUPS.filter(g => (g.id !== 'devtools' || simAvailable) && (!isAndroidApp || (g.id !== 'editing' && g.id !== 'reset')))


const displayVersion = (v: string) => v.replace(/\.0$/, '')

// Every group, tab and search result: full-width cards, one under another,
// in the order the catalog gives (a `stack` reads column by column)
function CardStack({ ids }: { ids: SettingId[] }) {
  // Search can match an inactive engine's controls. Keep the picker reachable.
  const scoped = ids.includes('vstInstrument') || ids.includes('soundFonts')
  const cards: SettingId[] = scoped ? ['soundEngine', ...ids.filter(id => id !== 'soundEngine')] : ids
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: CARD_GAP }}>
      {cards.filter(settingAvailable).map(id => <SettingCard key={id} id={id} />)}
    </div>
  )
}
const inOrder = (ids: SettingId[], stack?: SettingId[][]) => {
  if (!stack) return ids
  const flat = stack.flat()
  return [...flat.filter(id => ids.includes(id)), ...ids.filter(id => !flat.includes(id))]
}
// An untabbed group: cards side by side when they fit, stacked when narrow;
// the group's `wide` cards sit under them at full width.
function GroupCards({ g }: { g: GroupInfo }) {
  const ids = SETTINGS.filter(s => s.group === g.id && settingAvailable(s.id)).map(s => s.id)
  if (!g.wide?.length) return <CardStack ids={inOrder(ids, g.stack)} />
  const wide = new Set(g.wide)
  const rest = inOrder(ids.filter(id => !wide.has(id)), g.stack)
  return (
    <div style={{ display: 'grid', gap: CARD_GAP }}>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${MIN_CARD_WIDTH}px), 1fr))`, gap: CARD_GAP, alignItems: 'stretch' }}>
        {rest.map(id => <SettingCard key={id} id={id} />)}
      </div>
      {g.wide.filter(id => ids.includes(id)).map(id => <SettingCard key={id} id={id} />)}
    </div>
  )
}

export default function SettingsWindow() {
  const open = useStore(s => s.settingsWindowOpen)
  const group = useStore(s => s.settingsWindowGroup)
  const tabId = useId()
  const searchRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  // Tab within a tabbed group — back to the first tab whenever the group changes
  const [tab, setTab] = useState(0)
  const wantTab = useStore(s => s.settingsWindowTab)
  useEffect(() => {
    const tabs = (SHOWN_GROUPS.find(x => x.id === group) ?? SHOWN_GROUPS[0]).tabs ?? []
    setTab(Math.max(0, tabs.findIndex(tb => tb.key && tb.key === wantTab)))
  }, [group, open, wantTab])
  const contentRef = useRef<HTMLDivElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const dialog = dialogRef.current
    if (!open || !dialog) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const root = document.getElementById('root')
    const wasInert = root?.inert ?? false
    if (root) root.inert = true
    const focusInitial = () => {
      const search = dialog.querySelector<HTMLInputElement>('[data-settings-search]')
      if (search && !isAndroidApp) search.focus()
      else dialog.focus()
    }
    focusInitial()
    const containTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || document.querySelector('[aria-modal="true"]:not([data-android-settings])')) return
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex]'))
        .filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length > 0)
      const first = focusable[0]
      const last = focusable.at(-1)
      if (!first || !last) { event.preventDefault(); dialog.focus(); return }
      const focused = document.activeElement
      if (event.shiftKey && (focused === first || focused === dialog || !dialog.contains(focused))) {
        event.preventDefault(); last.focus()
      } else if (!event.shiftKey && (focused === last || !dialog.contains(focused))) {
        event.preventDefault(); first.focus()
      }
    }
    document.addEventListener('keydown', containTab)
    return () => {
      document.removeEventListener('keydown', containTab)
      if (root) root.inert = wasInert
      if (previous?.isConnected) previous.focus({ preventScroll: true })
    }
  }, [open])
  // ── Where the window sits and how big it is (utils/settingsFrame.ts). Moved
  // by the header, resized by any edge or corner; the content scales with it.
  // Remembered between openings, and kept inside the app window. ──────────
  const view = () => ({ w: window.innerWidth, h: window.innerHeight })
  const [frame, setFrame] = useState<Frame>(() => fitFrame(useStore.getState().settingsWindowFrame ?? defaultFrame(view()), view()))
  const frameRef = useRef(frame)
  frameRef.current = frame
  useEffect(() => { if (open) setFrame(fitFrame(useStore.getState().settingsWindowFrame ?? defaultFrame(view()), view())) }, [open])
  useEffect(() => {
    if (!open) return
    const onResize = () => setFrame(f => fitFrame(f, view()))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [open])
  // one drag at a time: follows the mouse, saved when let go
  const follow = (e: React.MouseEvent, cursor: string, next: (dx: number, dy: number) => Frame) => {
    e.preventDefault(); e.stopPropagation()
    const sx = e.clientX, sy = e.clientY
    const body = document.body.style, prev = { cursor: body.cursor, select: body.userSelect }
    body.cursor = cursor; body.userSelect = 'none'
    const onMove = (ev: MouseEvent) => setFrame(next(ev.clientX - sx, ev.clientY - sy))
    const onUp = () => {
      window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp)
      body.cursor = prev.cursor; body.userSelect = prev.select
      useStore.getState().setSettingsWindowFrame(frameRef.current)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }
  const startDrag = (e: React.MouseEvent) => {
    if (isAndroidApp) return
    if ((e.target as HTMLElement).closest('input, button, label, select, .settings-search')) return
    const start = frameRef.current
    follow(e, 'grabbing', (dx, dy) => fitFrame({ ...start, x: start.x + dx, y: start.y + dy }, view()))
  }
  const startResize = (edge: Edge) => (e: React.MouseEvent) => {
    const start = frameRef.current
    follow(e, RESIZE_CURSOR[edge], (dx, dy) => resizeFrame(start, edge, dx, dy, view()))
  }
  // double-click an edge or corner: back to the size it first opened at
  const resetFrame = () => { setFrame(defaultFrame(view())); useStore.getState().setSettingsWindowFrame(null) }
  const zoom = frameZoom(frame)

  useEffect(() => { setQuery('') }, [open, group])
  // Esc: clears an active search first, otherwise closes
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
        return
      }
      if (e.key !== 'Escape') return
      if (query) { setQuery(''); return }
      useStore.getState().closeSettingsWindow()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, query])
  useEffect(() => { contentRef.current?.scrollTo({ top: 0 }) }, [group, query, tab])

  if (!open) return null
  const close = () => useStore.getState().closeSettingsWindow()
  const g = SHOWN_GROUPS.find(x => x.id === group) ?? SHOWN_GROUPS[0]
  const results = query.trim() ? searchSettings(query).filter(r => SHOWN_GROUPS.includes(r.group)).map(r => ({ ...r, settings: r.settings.filter(s => settingAvailable(s.id)) })).filter(r => r.settings.length) : null

  const tabs = g.tabs ?? []
  const selected = Math.min(tab, tabs.length - 1)
  const current = tabs[selected]
  const Aside = TAB_ASIDES[current?.aside ?? '']
  return createPortal(
    <div className="app-no-drag" onMouseDown={e => { if (e.target === e.currentTarget) close() }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 10500 }}>
      {/* the frame, in screen pixels; the window inside is laid out at its
          designed size and scaled to fill it */}
      <div data-android-settings-frame style={{ position: 'absolute', left: frame.x, top: frame.y, width: frame.w, height: frame.h }}>
      <div ref={dialogRef} data-android-settings tabIndex={-1} role="dialog" aria-modal="true" aria-label={t`Settings`} className="praxiano-modal-glow"
        style={{ width: frame.w / zoom, height: frame.h / zoom, zoom,
          background: 'var(--bg-modal)', border: '1px solid var(--border2)', borderRadius: 'var(--radius-lg)',
          display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr)', overflow: 'hidden',
          '--_modal-shadow': 'var(--elevation-modal)' } as CSSProperties}>
        <div data-settings-header onMouseDown={startDrag}>
          <div className="settings-brand">
            {!isAndroidApp && <DragGrip />}
            <PraxianoMark height={18} />
            <strong>{t`Settings`}</strong>
          </div>
          <select className="settings-category" aria-label={t`Category`} value={results ? '' : g.id}
            onChange={event => {
              setQuery('')
              useStore.getState().openSettingsWindow(event.target.value as GroupInfo['id'])
            }}>
            {results && <option disabled value="">{t`Search results`}</option>}
            {SHOWN_GROUPS.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
          </select>
          <div className="settings-search">
            <Search size={16} />
            <input ref={searchRef} data-settings-search aria-label={t`Search settings`} value={query} onChange={e => setQuery(e.target.value)} placeholder={t`Search settings…`} />
            {query && <button onClick={() => {setQuery('');searchRef.current?.focus()}} aria-label={t`Clear search`}><X size={16} /></button>}
          </div>
          <div className="settings-close">
            <Tooltip title={t`Close (Esc)`} oneLine placement="bottom">
              <button onClick={close} aria-label={t`Close`}><X size={18} /></button>
            </Tooltip>
          </div>
        </div>
        <div data-android-settings-body style={{ display: 'grid', gridTemplateColumns: '210px minmax(0, 1fr)', minHeight: 0 }}>
          <nav data-settings-sidebar style={{ borderRight: '1px solid var(--border2)', display: 'grid', gridTemplateRows: 'minmax(0, 1fr) auto', minHeight: 0 }}>
            <div style={{ overflowY: 'auto', padding: '6px 0' }}>
            {SHOWN_GROUPS.map(x => {
              const Icon = GROUP_ICONS[x.id]
              const active = !results && x.id === g.id
              return (
                <button key={x.id} className="settings-destination" aria-current={active ? 'page' : undefined}
                  onClick={() => { setQuery(''); useStore.getState().openSettingsWindow(x.id) }}>
                  <Icon size={17} strokeWidth={1.6} />{x.name}
                </button>
              )
            })}
            </div>
            {/* ── PRAXIANO + version (opens GitHub) | update check ── */}
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'center', padding: '8px 10px 8px 14px', borderTop: '1px solid var(--border-row)' }}>
              <Tooltip title={t`Open Praxiano on GitHub`} oneLine placement="top">
                <button onClick={() => window.electronAPI.openExternal('https://github.com/MJCopper/Praxiano')}
                  style={{ display: 'flex', alignItems: 'baseline', gap: 7, background: 'none', border: 'none', cursor: 'pointer', padding: 0, minWidth: 0 }}>
                  <span style={{ color: 'var(--text-amber)', fontSize: 'var(--text-sm)', fontWeight: 700, letterSpacing: '0.12em', fontFamily: 'var(--font-ui)' }}>PRAXIANO</span>
                  <span style={{ color: 'var(--text-inactive)', fontSize: 10, fontFamily: 'var(--font-mono)', whiteSpace: 'nowrap' }}>v{displayVersion(__APP_VERSION__)}</span>
                </button>
              </Tooltip>
              {!isAndroidApp && <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}><DevModeBadge /><RateButton placement="top" /><UpdateButton placement="top" showStatus={false} /></div>}
            </div>
          </nav>
          <div ref={contentRef} data-settings-content>
            <div className="settings-cards">
              {results === null ? (
                <>
                  <p className="settings-intro">{g.intro}</p>
                  {tabs.length > 1 && (
                    <div className="settings-tabs">
                      <div role="tablist" aria-label={g.name}>
                        {tabs.map((tb, i) => (
                          <button key={tb.name} id={tabId + i} role="tab" aria-selected={i === selected}
                            aria-controls={tabId + 'panel'} tabIndex={i === selected ? 0 : -1}
                            onClick={() => setTab(i)}
                            onKeyDown={event => {
                              const next = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key]
                              if (next === undefined) return
                              event.preventDefault()
                              event.stopPropagation()
                              setTab(next)
                              document.getElementById(tabId + next)?.focus()
                            }}>{tb.name}</button>
                        ))}
                      </div>
                      {Aside && <Aside />}
                    </div>
                  )}
                  {current ? (
                    <div id={tabId+'panel'} role={tabs.length>1?'tabpanel':undefined}
                      aria-labelledby={tabs.length>1?tabId+selected:undefined}>
                      <CardStack ids={[...inOrder(current.ids, current.stack), ...(current.wide ?? [])]} />
                    </div>
                  ) : <GroupCards g={g} />}
                </>
              ) : results.length === 0 ? (
                <p role="status" style={{ color: 'var(--text-muted)', fontSize: 'var(--text-sm)', fontFamily: 'var(--font-ui)' }}>{t`No settings match “${query.trim()}”.`}</p>
              ) : results.map(r => (
                <section key={r.group.id} style={{ marginBottom: 18 }}>
                  <h3 className="settings-result-title">{r.group.name}</h3>
                  <CardStack ids={r.settings.map(s => s.id)} />
                </section>
              ))}
            </div>
            {results === null && (
              <div className="settings-footer">
                <div><LicensesLink /></div>
                {g.id !== 'devtools' && <button onClick={() => window.electronAPI.openExternal(g.manualUrl)}
                  style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 'var(--text-xs)', fontFamily: 'var(--font-ui)' }}
                  onMouseEnter={e => e.currentTarget.style.color = 'var(--text-amber)'}
                  onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}>
                  {t`Open in user manual`} <BookOpen size={13} strokeWidth={1.5} style={{ color: 'var(--text-amber)' }} />
                </button>}
              </div>
            )}
          </div>
        </div>
      </div>
      {/* edges and corners to resize by, and a small grip as a hint */}
      {!isAndroidApp && <ResizeGrip />}
      {!isAndroidApp && RESIZE_EDGES.map(edge => (
        <div key={edge} onMouseDown={startResize(edge)} onDoubleClick={resetFrame} aria-hidden
          style={{ position: 'absolute', cursor: RESIZE_CURSOR[edge], ...RESIZE_HANDLE[edge] }} />
      ))}
      </div>
    </div>,
    document.body,
  )
}

// ── Resize handles: thin strips along the edges, squares at the corners, half
// inside and half outside the window's border ───────────────────────────────
const EDGE = 8, CORNER = 16
const RESIZE_EDGES: Edge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']
const RESIZE_CURSOR: Record<Edge, string> = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' }
const RESIZE_HANDLE: Record<Edge, CSSProperties> = {
  n: { top: -EDGE / 2, left: CORNER / 2, right: CORNER / 2, height: EDGE },
  s: { bottom: -EDGE / 2, left: CORNER / 2, right: CORNER / 2, height: EDGE },
  e: { right: -EDGE / 2, top: CORNER / 2, bottom: CORNER / 2, width: EDGE },
  w: { left: -EDGE / 2, top: CORNER / 2, bottom: CORNER / 2, width: EDGE },
  ne: { top: -CORNER / 2, right: -CORNER / 2, width: CORNER, height: CORNER },
  nw: { top: -CORNER / 2, left: -CORNER / 2, width: CORNER, height: CORNER },
  se: { bottom: -CORNER / 2, right: -CORNER / 2, width: CORNER, height: CORNER },
  sw: { bottom: -CORNER / 2, left: -CORNER / 2, width: CORNER, height: CORNER },
}
