import { isAndroidApp } from '../../platform/android/runtime'
import { memo, useMemo, useLayoutEffect, useId, useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { BookOpen, ChevronRight, Search, X } from 'lucide-react'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import Tooltip from '../Tooltip'
import PraxianoMark from '../PraxianoMark'
import { DragGrip, ResizeGrip } from '../DragGrip'
import LicensesLink from '../LicensesLink'
import { GROUPS, SETTINGS, type GroupInfo, type SettingId } from './catalog'
import { searchSettings, MIN_CARD_WIDTH, CARD_GAP } from './search'
import { CompactSettings, ExpandedSettings, SettingsSection } from './SettingsSection'
import { richText, SettingCard, settingAvailable } from './SettingCard'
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

// A section collects only cards already present on the active page.
const sections: { title: string; ids: SettingId[] }[] = [
  { title: t`Practice guidance`, ids: ['practicePlaybar', 'toPlayShows', 'handsApart', 'octaveIn'] },
  { title: t`Waterfall and grid`, ids: ['rollZoom', 'barNumbers'] },
  { title: t`Musical information`, ids: ['musicalInfo'] },
  { title: t`Playback display`, ids: ['focusMode', 'mutedOnRoll', 'preciseScrubTime', 'explorerPause'] },
  { title: t`Tempo options`, ids: ['tempoDisplay', 'tapTempo', 'tempoWarnings'] },
  { title: t`Chord recognition and names`, ids: ['chordTracking', 'chordReading', 'chordNaming'] },
  { title: t`Translation status`, ids: ['translations', 'translationUpdates'] },
  { title: t`MIDI recovery tools`, ids: ['midiTools'] },
]
function CardStack({ ids }: { ids: SettingId[] }) {
  const available = ids.filter(settingAvailable)
  return (
    <div className="settings-stack" style={{ gap: CARD_GAP }}>
      {available.map(id => {
        const section = sections.find(item => item.ids.includes(id))
        if (!section) return <SettingCard key={id} id={id} />
        const members = available.filter(key => section.ids.includes(key))
        if (members[0] !== id) return null
        return <SettingsSection key={id} title={section.title}>
          <div className="settings-stack" style={{ gap: CARD_GAP }}>
            {members.map(key => <SettingCard key={key} id={key} />)}
          </div>
        </SettingsSection>
      })}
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

function SettingsWindow() {
  const open = useStore(s => s.settingsWindowOpen)
  return open ? <OpenSettings /> : null
}

function settingsLayout(width: number, height: number) {
  if (height <= 480 && width >= 540) return 'short'
  return width <= 740 || height <= 480 ? 'compact' : 'wide'
}

function OpenSettings() {
  const group = useStore(s => s.settingsWindowGroup)
  const tabId = useId()
  const searchRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const searchButton = useRef<HTMLButtonElement>(null)
  const savedScroll = useRef(0)
  const [titles, setTitles] = useState(() => new Set<string>())
  const expanded = useMemo(() => ({
    titles,
    toggle(title: string) {
      setTitles(previous => {
        const next = new Set(previous)
        if (!next.delete(title)) next.add(title)
        return next
      })
    },
  }), [titles])
  const [destination, setDestination] = useState<SettingId | null>(null)
  const view = () => ({ w: window.innerWidth, h: window.innerHeight })
  const [frame, setFrame] = useState<Frame>(() => fitFrame(useStore.getState().settingsWindowFrame ?? defaultFrame(view()), view()))
  const [layout, setLayout] = useState(() => settingsLayout(frame.w, frame.h))
  const compact = layout !== 'wide'
  function startSearch() {
    setSearching(true)
    searchRef.current?.select()
  }
  function cancelSearch() {
    setQuery('')
    setSearching(false)
    requestAnimationFrame(() => searchButton.current?.focus())
  }
  useLayoutEffect(() => {
    if (searching) searchRef.current?.focus()
  }, [searching])
  // Tab within a tabbed group — back to the first tab whenever the group changes
  const [tab, setTab] = useState(0)
  const wantTab = useStore(s => s.settingsWindowTab)
  useLayoutEffect(() => {
    const tabs = (SHOWN_GROUPS.find(x => x.id === group) ?? SHOWN_GROUPS[0]).tabs ?? []
    setTab(Math.max(0, tabs.findIndex(tb => tb.key && tb.key === wantTab)))
  }, [group, wantTab])
  const contentRef = useRef<HTMLDivElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const dialog = dialogRef.current!
    const update = () => {
      const { offsetWidth: width, offsetHeight: height } = dialog
      setLayout(settingsLayout(width, height))
    }
    const observer = new ResizeObserver(update)
    observer.observe(dialog)
    update()
    const viewport = window.visualViewport
    const fitKeyboard = () => {
      if (!viewport || !isAndroidApp) return
      const frame = dialog.parentElement!
      frame.style.setProperty('--visible-height', viewport.height + 'px')
      frame.style.setProperty('--visible-top', viewport.offsetTop + 'px')
      if (dialog.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement)
        document.activeElement.scrollIntoView({ block: 'nearest' })
    }
    fitKeyboard()
    viewport?.addEventListener('resize', fitKeyboard)
    viewport?.addEventListener('scroll', fitKeyboard)
    return () => {
      observer.disconnect()
      viewport?.removeEventListener('resize', fitKeyboard)
      viewport?.removeEventListener('scroll', fitKeyboard)
    }
  }, [])
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const root = document.getElementById('root')
    const wasInert = root?.inert ?? false
    if (root) root.inert = true
    const focusInitial = () => {
      const search = dialog.querySelector<HTMLInputElement>('[data-settings-search]')
      if (search?.offsetWidth && !isAndroidApp) search.focus()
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
  }, [])
  // ── Where the window sits and how big it is (utils/settingsFrame.ts). Moved
  // by the header, resized by any edge or corner; the content scales with it.
  // Remembered between openings, and kept inside the app window. ──────────
  const frameRef = useRef(frame)
  frameRef.current = frame
  useEffect(() => {
    const onResize = () => setFrame(f => fitFrame(f, view()))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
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

  useLayoutEffect(() => { savedScroll.current = 0; setQuery(''); setSearching(false) }, [group, wantTab])
  // Escape and Android system Back dismiss search before leaving Settings.
  useEffect(() => {
    const dialog = dialogRef.current!
    const dismissSearch = (event: Event) => {
      if (!query && !(compact && searching)) return
      event.preventDefault()
      cancelSearch()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        startSearch()
        return
      }
      if (e.key !== 'Escape') return
      dismissSearch(e)
      if (!e.defaultPrevented) useStore.getState().closeSettingsWindow()
    }
    window.addEventListener('keydown', onKey)
    dialog.addEventListener('cancel', dismissSearch)
    return () => {
      window.removeEventListener('keydown', onKey)
      dialog.removeEventListener('cancel', dismissSearch)
    }
  }, [query, searching, compact])
  useLayoutEffect(() => { savedScroll.current = 0 }, [tab])
  useLayoutEffect(() => {
    contentRef.current?.scrollTo({ top: query ? 0 : savedScroll.current })
  }, [group, query, tab])

  const close = () => useStore.getState().closeSettingsWindow()
  const g = SHOWN_GROUPS.find(x => x.id === group) ?? SHOWN_GROUPS[0]
  const results = useMemo(() => query.trim() ? searchSettings(query)
    .filter(r => SHOWN_GROUPS.includes(r.group))
    .map(r => ({ ...r, settings: r.settings.filter(s => settingAvailable(s.id)) }))
    .filter(r => r.settings.length) : null, [query])

  const tabs = g.tabs ?? []
  const selected = Math.min(tab, tabs.length - 1)
  const current = tabs[selected]
  const Aside = TAB_ASIDES[current?.aside ?? '']
  function openResult(group: GroupInfo, id: SettingId) {
    const tabIndex = group.tabs?.findIndex(item => item.ids.includes(id) || item.wide?.includes(id)) ?? -1
    const sectionTitle = id === 'visualEffects' ? t`Glow and colour` : sections.find(item => item.ids.includes(id))?.title
    if (sectionTitle && !titles.has(sectionTitle)) expanded.toggle(sectionTitle)
    setQuery('')
    setSearching(false)
    setDestination(id)
    setTab(Math.max(0, tabIndex))
    useStore.getState().openSettingsWindow(group.id, group.tabs?.[tabIndex]?.key)
  }
  useLayoutEffect(() => {
    if (!destination) return
    // Engine-specific and notation controls can be unavailable until their parent is enabled.
    const fallback = destination === 'accidentals' ? 'displaySystem'
      : destination === 'soundFonts' || destination === 'vstInstrument' ? 'soundEngine' : null
    const card = (id: SettingId) => contentRef.current?.querySelector<HTMLElement>(`[data-setting-card="${id}"]`)
    const target = card(destination) ?? (fallback && card(fallback))
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'start' })
    setDestination(null)
  }, [destination])
  const section = compact && tabs.length > 1 && (
    <select className="settings-section" aria-label={t`Section`} value={selected}
      onChange={e => setTab(Number(e.target.value))}>
      {tabs.map((item, i) => <option key={i} value={i}>{item.name}</option>)}
    </select>
  )
  return createPortal(
    <div className="app-no-drag" onMouseDown={e => { if (e.target === e.currentTarget) close() }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 10500 }}>
      {/* the frame, in screen pixels; the window inside is laid out at its
          designed size and scaled to fill it */}
      <div data-android-settings-frame style={{ position: 'absolute', left: frame.x, top: frame.y, width: frame.w, height: frame.h }}>
      <div ref={dialogRef} data-android-settings data-compact={compact || undefined} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t`Settings`} className="praxiano-modal-glow"
        style={{ width: frame.w / zoom, height: frame.h / zoom, zoom,
          background: 'var(--bg-modal)', border: '1px solid var(--border2)', borderRadius: 'var(--radius-lg)',
          display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr)', overflow: 'hidden',
          '--_modal-shadow': 'var(--elevation-modal)' } as CSSProperties}>
        <div data-settings-header data-searching={searching || !!query || undefined} onMouseDown={startDrag}>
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
          {layout === 'short' && section}
          {compact && <button className="settings-find" ref={searchButton} aria-label={t`Search settings`} onClick={startSearch}><Search size={18} /></button>}
          <div className="settings-search">
            <Search size={16} />
            <input ref={searchRef} data-settings-search aria-label={t`Search settings`} value={query}
              enterKeyHint="go" onKeyDown={e => {
                if (e.nativeEvent.isComposing || !results?.length) return
                if (e.key === 'Enter' || e.key === 'ArrowDown') {
                  e.preventDefault()
                  const first = contentRef.current?.querySelector<HTMLButtonElement>('[data-settings-result]')
                  if (e.key === 'Enter') first?.click()
                  else first?.focus()
                }
              }} onChange={e => {
              if (!query) savedScroll.current = contentRef.current?.scrollTop ?? 0
              setQuery(e.target.value)
            }} placeholder={t`Search settings…`} />
            {query && <button onClick={() => {setQuery('');searchRef.current?.focus()}} aria-label={t`Clear search`}><X size={16} /></button>}
          </div>
          {compact && (searching || query) && <button className="settings-cancel" onClick={cancelSearch}>{t`Cancel`}</button>}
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
            <ExpandedSettings.Provider value={expanded}>
            <CompactSettings.Provider value={compact}>
            <div className="settings-cards" hidden={!!results}>
              <p className="settings-intro">{g.intro}</p>
              {tabs.length > 1 && (layout !== 'short' || Aside) && (
                <div className="settings-tabs">
                  {compact ? (layout !== 'short' && section) : <div role="tablist" aria-label={g.name}>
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
                  </div>}
                  {Aside && <Aside />}
                </div>
              )}
              {current ? (
                <div id={tabId+'panel'} role={tabs.length>1 && !compact?'tabpanel':undefined}
                  aria-labelledby={tabs.length>1 && !compact?tabId+selected:undefined}>
                  <CardStack ids={[...inOrder(current.ids, current.stack), ...(current.wide ?? [])]} />
                </div>
              ) : <GroupCards g={g} />}
            </div>
            {results && <div className="settings-cards settings-results" onKeyDown={e => {
              if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
              const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[data-settings-result]')]
              const index = buttons.indexOf(e.target as HTMLButtonElement)
              if (index < 0) return
              e.preventDefault()
              if (index === 0 && e.key === 'ArrowUp') searchRef.current?.focus()
              else buttons[index + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
            }}>
              {results.length === 0 ? (
                <p role="status">{t`No settings match “${query.trim()}”.`}</p>
              ) : results.map(r => (
                <section key={r.group.id}>
                  <h3 className="settings-result-title">{r.group.name}</h3>
                  {r.settings.map(item => (
                    <button key={item.id} data-settings-result={item.id}
                      onClick={() => openResult(r.group, item.id)}>
                      <span><strong>{item.name}</strong><small>{richText(item.summary)}</small></span>
                      <ChevronRight aria-hidden="true" size={18} />
                    </button>
                  ))}
                </section>
              ))}
            </div>}
            </CompactSettings.Provider>
            </ExpandedSettings.Provider>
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

export default memo(SettingsWindow)
