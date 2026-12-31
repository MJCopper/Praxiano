import { useSongScrub } from '../../piano/useSongScrub'
import { usePianoTransport } from '../../piano/usePianoTransport'
import { PianoEngine } from '../../piano/PianoEngine'
import { ToolbarLabel } from './ToolbarLabel'
import { useCallback, useRef, useEffect, useLayoutEffect, useState } from 'react'
import {
  Play, Pause, SkipBack, SkipForward, Repeat,
  FolderOpen, RotateCcw, Check,
  Rewind, FastForward, ListMusic,
} from 'lucide-react'
import { useStore } from '../../store'
import { usePlayback } from '../../hooks/usePlayback'
import { useMidiFile } from '../../hooks/useMidiFile'
import { formatTime } from '../../utils/midiParser'
import { buildDebugTimestamp, buildFullSongTable, formatTimeMs } from '../../utils/debugTimestamp'
import PraxianoLogo from '../PraxianoLogo'
import LoopRegionStrip from '../LoopRegionStrip'
import Tooltip from '../Tooltip'
import { LanguageSwitcher } from './LanguageSwitcher'
import { useCurrentTempoTrust } from '../../hooks/useTempoTrustScan'
import { ContextMenu, ContextMenuItem, ContextMenuDivider, useMenuDismiss } from '../ContextMenu'
import { t } from '../../utils/i18n'
import { closePlayerSong, FreePlayButton } from '../Workspace/FreePlayButton'
import { SaveBadge } from './SaveBadge'

// NOTE: no more `C` shorthand object — every color below is a literal
// `var(--token-name)` string written directly at its point of use, so the
// token being referenced is visible right here in the JSX without having to
// cross-reference a lookup table elsewhere in the file.
const SKIP_SECS = 5

// ── Windows caption-button overlay inset — the real reserved width for the
// native –/□/× buttons, read live from the Window Controls Overlay API
// (Electron's titleBarOverlay in electron/main.ts turns this on) instead of
// a fixed guess. If the group's right padding equals this exactly, its
// content's right edge lands precisely where the buttons start — zero
// horizontal overlap into their hit-region, regardless of vertical position,
// so the group can stay vertically centered like its siblings instead of
// needing to duck below the buttons' 40px zone. DPI/monitor changes fire
// `geometrychange`, so this tracks the real safe zone live. Falls back to a
// conservative constant if the API isn't present yet (first paint, or a
// non-Windows build).
const OVERLAY_INSET_FALLBACK = 174

export function useTitlebarOverlayInset(): number {
  const [inset, setInset] = useState(OVERLAY_INSET_FALLBACK)

  useEffect(() => {
    const overlay = (navigator as any).windowControlsOverlay
    if (!overlay) return

    const update = () => {
      const rect = overlay.getTitlebarAreaRect()
      if (rect.width > 0) setInset(Math.round(window.innerWidth - rect.width - rect.x))
    }
    update()
    overlay.addEventListener('geometrychange', update)
    return () => overlay.removeEventListener('geometrychange', update)
  }, [])

  return inset
}

// Kept at the foot of the top bar however tall the bar is (the loop row makes it
// taller and moves the logo down): measured, and moved whenever the bar changes.
const LOGO_TOOLS_FOOT = 9   // px between the labels and the bar's bottom edge
function LogoTools() {
  const visible = useStore(s => s.showLanguageSwitcher)
  const rowRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const row = rowRef.current
    const bar = row?.closest('.topbar-scroll')?.parentElement
    if (!row || !bar) return
    const scroll = row.closest('.topbar-scroll') as HTMLElement
    let top = 28
    const place = () => {
      const btn = row.querySelector('button')
      if (!btn) return
      // the scrolling row keeps room below itself for the labels (and the
      // tempo-warning dot): down to the bar's bottom edge, however tall the bar
      const pad = parseFloat(scroll.style.paddingBottom) || 0
      const room = Math.max(38, Math.floor(bar.getBoundingClientRect().bottom - (scroll.getBoundingClientRect().bottom - pad)))
      if (room !== pad) { scroll.style.paddingBottom = `${room}px`; scroll.style.marginBottom = `${-room}px` }
      const delta = bar.getBoundingClientRect().bottom - LOGO_TOOLS_FOOT - btn.getBoundingClientRect().bottom
      if (Math.abs(delta) < 0.5) return
      top += delta
      // the row still takes no height: what goes on top comes off below
      row.style.marginTop = `${top}px`
      row.style.marginBottom = `${-top - 1}px`
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(bar)
    if (row.parentElement) ro.observe(row.parentElement)
    return () => ro.disconnect()
  }, [visible])
  return (
    // at the foot of the top bar, a clear gap under the version (6. 12., the user)
    <div ref={rowRef} style={{ height: 0, width: 0, marginTop: 28, marginBottom: -29, display: 'flex', alignItems: 'center', gap: 14, whiteSpace: 'nowrap', overflow: 'visible' }}>
      <LanguageSwitcher />
    </div>
  )
}

// Keep the playback clock local to the scrubber. Tempo, signature and
// bar controls subscribe only to changes in their displayed values.
function PlaybackScrubber({ handleScrubContextMenu }: { handleScrubContextMenu: (e: React.MouseEvent) => void }) {
  const { midi, time: currentTime, range } = useSongScrub()
  const duration = midi?.duration ?? 0
  const showPreciseScrubTime = useStore(s => s.showPreciseScrubTime)
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }} onContextMenu={handleScrubContextMenu}>
      <span style={{ position: 'relative', display: 'inline-block', minWidth: 34, flexShrink: 0 }}>
        <span aria-hidden style={{ visibility: 'hidden', fontFamily: 'var(--font-mono)', fontSize: 10 }}>
          {formatTime(currentTime)}
        </span>
        <span style={{
          position: 'absolute', right: 0, top: '50%', transform: 'translateY(-50%)',
          whiteSpace: 'nowrap',
          color: showPreciseScrubTime ? 'var(--text-amber)' : 'var(--text-muted)',
          fontFamily: 'var(--font-mono)', fontSize: 10,
        }}>
          {showPreciseScrubTime ? formatTimeMs(currentTime) : formatTime(currentTime)}
        </span>
      </span>
      <Tooltip title={t`Scrub position`} description={t`Drag to jump to any point in the song.`} wrapperStyle={{ flex: 1, maxWidth: 320 }}>
        <input
          {...range}
          className="scrub-slider" style={{ flex: 1, maxWidth: 320 }}
        />
      </Tooltip>
      <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', fontSize: 10, minWidth: 34, flexShrink: 0 }}>
        {formatTime(duration)}
      </span>
    </div>
  )
}

export function PlaybackFiles() {
  useCurrentTempoTrust()
  const { openFile } = useMidiFile()
  return (
      <div className="app-no-drag" style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0, paddingRight: 'var(--space-3)' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 1 }}>
          <Tooltip title={t`Reset`} description={t`Closes the file and resets tempo,
transpose, and playback to defaults.`} placement="bottom">
            <span onClick={closePlayerSong} className="app-no-drag" style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
              <PraxianoLogo />
              <span style={{ color: 'var(--text-inactive)', fontSize: 10, fontFamily: 'var(--font-mono)', whiteSpace: 'nowrap' }}>
                v{__APP_VERSION__}
                {/* npm run dev only: the version these changes are heading for */}
                {import.meta.env.DEV && <span style={{ color: 'var(--text-amber)' }}> → v{__NEXT_VERSION__}</span>}
              </span>
            </span>
          </Tooltip>
          <LogoTools />
        </div>
        <FreePlayButton />
        <Tooltip title={t`Open a file (Ctrl+O)`} description={t`Loads a supported file from
disk to start a new session.`} placement="bottom">
          <button
            onClick={openFile}
            data-tour="open-file"
            className="app-no-drag"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 'var(--button-height)', height: 'var(--button-height)', borderRadius: 'var(--radius-md)', background: 'transparent', border: 'none', color: 'var(--text-default)', cursor: 'pointer', flexShrink: 0, transition: 'color 0.12s' }}
            onMouseEnter={e => e.currentTarget.style.color = 'var(--text-amber)'}
            onMouseLeave={e => e.currentTarget.style.color = 'var(--text-default)'}
          >
            <FolderOpen size={16} strokeWidth={1.5} />
          </button>
        </Tooltip>
      </div>
  )
}

export function PlaybackTimeline() {
  const midi = useStore(s => s.midi)
  const duration = midi?.duration ?? 0
  const loopStart = useStore(s => s.loopStart)
  const loopEnd = useStore(s => s.loopEnd)
  const loopRegionEnabled = useStore(s => s.loopRegionEnabled)
  const barStarts = useStore(s => s.barStarts)
  const chordSequence = useStore(s => s.chordSequence)
  const [scrubMenu, setScrubMenu] = useState<{ x: number; y: number } | null>(null)
  const handleScrubContextMenu = useCallback((e: React.MouseEvent) => {
    if (!midi) return
    e.preventDefault()
    setScrubMenu({ x: e.clientX, y: e.clientY })
  }, [midi])
  const scrubMenuIsRange = loopStart !== null && loopEnd !== null && loopEnd > loopStart
  return <>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5, width: 'min(100%, 400px)', position: 'relative' }}>
          <PlaybackScrubber handleScrubContextMenu={handleScrubContextMenu} />
          {/* Loop Region Strip — visible only when enabled in Settings */}
          {loopRegionEnabled && <LoopRegionStrip />}
          {/* SAVE — unsaved changes to the song, right of the song's length.
              With the loop strip on, it sits there after the bar-range icon. */}
          {!loopRegionEnabled && (
            <div style={{ position: 'absolute', left: 'calc(100% + 8px)', top: 0, height: 24, display: 'flex', alignItems: 'center' }}>
              <SaveBadge />
            </div>
          )}
        </div>
      {scrubMenu && (
        <ScrubDebugMenu
          x={scrubMenu.x}
          y={scrubMenu.y}
          isRange={scrubMenuIsRange}
          buildText={() => buildDebugTimestamp({
            currentTime: useStore.getState().currentTime, loopStart, loopEnd, barStarts, chordSequence,
          })}
          buildTableText={() => buildFullSongTable({ duration, barStarts, chordSequence })}
          onClose={() => setScrubMenu(null)}
        />
      )}
  </>
}

export function BarCounter() {
  const midi = useStore(s => s.midi)
  const barStarts = useStore(s => s.barStarts)
  // ── Bar counter — uses same precomputed barStarts as PianoRoll ───────────
  const totalBars = barStarts.length
  // Binary search: find last index where barStarts[i] <= currentTime (= current bar index, 0-based)
  const currentBar = useStore(s => {
    if (!midi || !barStarts.length) return 0
    let lo = 0, hi = barStarts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (barStarts[mid] <= s.currentTime) lo = mid
      else hi = mid - 1
    }
    return lo + 1
  })
  return !midi ? null : (
            <Tooltip title={t`Bar ${currentBar} of ${totalBars}`} description={t`Position in the song,
counted in bars.`} placement="bottom">
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '0 var(--space-3)' }}>
                <div style={{
                  background: 'var(--bg-tile)', borderRadius: 4, padding: '2px 6px',
                  display: 'flex', alignItems: 'baseline', gap: 0,
                }}>
                  <span style={{ color: 'var(--topbar-bar-number)', fontFamily: 'var(--font-mono)', fontSize: 'var(--text-sm)', fontWeight: 700, lineHeight: 1, minWidth: '3ch', textAlign: 'right', display: 'inline-block' }}>
                    {currentBar}
                  </span>
                  <span style={{ color: 'var(--topbar-bar-total)', fontFamily: 'var(--font-mono)', fontSize: 'var(--text-sm)', lineHeight: 1 }}>
                    |{totalBars}
                  </span>
                </div>
                <span style={{ color: 'var(--topbar-bar-label)', fontSize: 9, fontFamily: 'var(--font-ui)', textTransform: 'uppercase', letterSpacing: '0.1em', lineHeight: 1, marginTop: 6 }}>
                  {t`BAR`}
                </span>
              </div>
            </Tooltip>
  )
}

export const METRO_MENU_WIDTH = 150

// ── Tempo right-click: show the tempo in BPM or as a speed in percent (the
// same choice as Settings › Playback › Tempo display, remembered). ─────────
export function TempoDisplayMenu({ x, y, onClose }: { x: number; y: number; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const display = useStore((s) => s.tempoDisplay)
  useMenuDismiss(true, ref, onClose)
  const item = (v: 'bpm' | 'percent', label: string) => (
    <ContextMenuItem onClick={() => { useStore.getState().setTempoDisplay(v); onClose() }}>
      <Check size={11} style={{ visibility: display === v ? 'visible' : 'hidden', flexShrink: 0 }} />
      {label}
    </ContextMenuItem>
  )
  return (
    <ContextMenu ref={ref} x={x} y={y} minWidth={110} ariaLabel={t`Tempo display`} className="app-no-drag">
      {item('bpm', t`BPM`)}
      {item('percent', t`Speed %`)}
    </ContextMenu>
  )
}

export function ToolbarReset({ shown, title, onClick }: { shown: boolean; title: string; onClick: () => void }) {
  return (
    <Tooltip title={title} placement="bottom" wrapperStyle={{ flexShrink: 0, visibility: shown ? 'visible' : 'hidden' }}>
      <button type="button" className="toolbar-reset app-no-drag" onClick={onClick} disabled={!shown} aria-label={title}>
        <RotateCcw size={10} aria-hidden="true" />
      </button>
    </Tooltip>
  )
}

export function ToolbarTimeSignature({ signature }: { signature?: { num: number; den: number } }) {
  return (
    <Tooltip title={signature ? t`Time signature: ${signature.num}/${signature.den}` : t`No file loaded`}
      description={t`Number of beats in each bar,
and which note value counts as one beat.`} placement="bottom">
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 5, minWidth: 40, color: 'var(--text-muted)' }}>
        {signature ? (
          <span style={{ display: 'grid', justifyItems: 'center', lineHeight: 1, color: 'var(--text-active)', font: '700 var(--text-base)/1 var(--font-mono)' }}>
            {signature.num}
            <span style={{ width: 14, height: 1, background: 'var(--topbar-timesig-divider)', margin: '2px 0' }} />
            {signature.den}
          </span>
        ) : <span style={{ font: '700 20px/1 var(--font-mono)' }}>—</span>}
        <ToolbarLabel>{t`TIME`}</ToolbarLabel>
      </div>
    </Tooltip>
  )
}

export function ToolbarMetronome({ unavailable }: { unavailable?: string }) {
  const enabled = useStore(s => s.metronomeEnabled)
  const countIn = useStore(s => s.countInEnabled)
  const bars = useStore(s => s.countInBars)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const on = enabled && !unavailable
  return (
    <>
      <Tooltip title={on ? t`Metronome on` : t`Metronome off`} description={unavailable
        ?? t`Click to toggle metronome ON/OFF. Right-click for volume and count-in.`} placement="bottom" disabled={!!menu}>
        <button type="button" className="toolbar-icon-action app-no-drag" data-tour="metronome"
          aria-label={t`Metronome`} aria-pressed={!!on} aria-disabled={!!unavailable}
          onClick={() => { if (!unavailable) useStore.getState().setMetronomeEnabled(!enabled) }}
          onContextMenu={e => {
            e.preventDefault()
            const rect = e.currentTarget.getBoundingClientRect()
            setMenu({ x: Math.max(8, rect.right - METRO_MENU_WIDTH), y: rect.bottom + 6 })
          }}
          style={{
            position: 'relative', opacity: unavailable ? 0.4 : 1, cursor: unavailable ? 'default' : undefined,
            color: on ? 'var(--topbar-metronome-on)' : 'var(--topbar-metronome-off)',
          }}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 11.4V9.1" />
            <path d="m12 17 6.59-6.59" />
            <path d="m15.05 5.7-.218-.691a3 3 0 0 0-5.663 0L4.418 19.695A1 1 0 0 0 5.37 21h13.253a1 1 0 0 0 .951-1.31L18.45 16.2" />
            <circle cx="20" cy="9" r="2" />
          </svg>
          <ToolbarLabel>{t`Metronome`}</ToolbarLabel>
          {countIn && <span aria-label={t`Count-in bars: ${bars}`} style={{
            position: 'absolute', top: 0, right: 1, minWidth: 12, borderRadius: 6, padding: '0 3px',
            background: 'var(--text-amber)', color: 'var(--bg-tooltip)', font: '700 8px/12px var(--font-mono)', textAlign: 'center',
          }}>{bars}</span>}
        </button>
      </Tooltip>
      {menu && <MetronomeMenu {...menu} onClose={() => setMenu(null)} />}
    </>
  )
}

// ── Metronome right-click — click volume (0–150%) and count-in (on/off +
// 1–4 bars), both remembered between sessions. ───────────────────────────
export function MetronomeMenu({ x, y, onClose }: { x: number; y: number; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const volume = useStore((s) => s.metronomeVolume)
  const setVolume = useStore((s) => s.setMetronomeVolume)
  const countInEnabled = useStore((s) => s.countInEnabled)
  const setCountInEnabled = useStore((s) => s.setCountInEnabled)
  const countInBars = useStore((s) => s.countInBars)
  const setCountInBars = useStore((s) => s.setCountInBars)
  useMenuDismiss(true, ref, onClose)
  const head: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 9, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em' }
  const pill = (on: boolean): React.CSSProperties => ({
    flex: 1, padding: '2px 0', fontSize: 10, fontFamily: 'var(--font-mono)', cursor: 'pointer', borderRadius: 'var(--radius-sm)',
    background: on ? 'var(--accent-amber-subtle)' : 'none', color: on ? 'var(--text-amber)' : 'var(--text-default)',
    border: `1px solid ${on ? 'var(--accent-amber-strong)' : 'var(--border)'}`,
  })
  return (
    <ContextMenu ref={ref} x={x} y={y} minWidth={METRO_MENU_WIDTH} ariaLabel={t`Metronome options`} className="app-no-drag">
      <div style={{ width: METRO_MENU_WIDTH, boxSizing: 'border-box', padding: '4px 10px 6px', display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={head}>
          <span>{t`Volume`}</span>
          <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-amber)' }}>{Math.round(volume * 100)}%</span>
        </div>
        <input
          type="range" min={0} max={150} step={5} value={Math.round(volume * 100)}
          onChange={(e) => setVolume(Number(e.target.value) / 100)}
          aria-label={t`Metronome volume`}
          style={{ width: '100%', accentColor: 'var(--text-amber)' }}
        />
      </div>
      <ContextMenuItem onClick={() => setVolume(1)} disabled={volume === 1}>{t`Reset to 100%`}</ContextMenuItem>
      <ContextMenuDivider />
      <div style={{ width: METRO_MENU_WIDTH, boxSizing: 'border-box', padding: '4px 10px 8px', display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={head}>
          <span>{t`Count-in`}</span>
          <button
            role="switch" aria-checked={countInEnabled} aria-label={t`Count-in`}
            onClick={() => setCountInEnabled(!countInEnabled)}
            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.08em', color: countInEnabled ? 'var(--text-amber)' : 'var(--text-muted)' }}
          >{countInEnabled ? t`ON` : t`OFF`}</button>
        </div>
        {countInEnabled && (
          <>
            <div style={{ display: 'flex', gap: 4 }}>
              {[1, 2, 3, 4].map(n => (
                <button key={n} onClick={() => setCountInBars(n)} aria-label={t`Bars: ${n}`} style={pill(countInBars === n)}>{n}</button>
              ))}
            </div>
            <span style={{ fontSize: 9, color: 'var(--text-faint)', lineHeight: 1.3 }}>{t`Bars of clicks before Play`}</span>
          </>
        )}
      </div>
    </ContextMenu>
  )
}

// ── Scrub-bar right-click menu (see handleScrubContextMenu). Copies a
// `time · bar · chord` string to the clipboard for chord-detection bug
// reports. Ships in packaged builds too (undocumented) — see the comment
// at handleScrubContextMenu.
//
// Uses execCommand('copy') on a throwaway textarea, NOT navigator.clipboard:
// the async Clipboard API rejects under Electron with "Document is not focused"
// after a context-menu interaction, so nothing lands on the OS clipboard.
// execCommand is deprecated but still the reliable path inside Electron's
// Chromium.
function writeClipboard(text: string): boolean {
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0'
    document.body.appendChild(ta)
    ta.focus({ preventScroll: true })
    ta.select()
    ta.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}

function ScrubDebugMenu({ x, y, isRange, buildText, buildTableText, onClose }: {
  x: number; y: number; isRange: boolean
  buildText: () => string; buildTableText: () => string
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  // Set up outside-click / Escape dismissal ONCE. onClose is reached through a
  // ref so a new onClose identity each parent render (TopBar re-renders every
  // frame during playback) doesn't tear down and rebuild the listeners.
  useEffect(() => {
    const close = () => onCloseRef.current()
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) close() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    const id = setTimeout(() => {
      window.addEventListener('mousedown', onDown, true)
      window.addEventListener('keydown', onKey, true)
    }, 0)
    return () => {
      clearTimeout(id)
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [])

  return (
    // app-no-drag: this menu is rendered inside TopBar's app-drag-region
    // (Electron -webkit-app-region: drag, for native window dragging).
    // Without the override, Electron's OS-level drag handling swallows the
    // mousedown/click before React's onClick ever fires — the menu item
    // looked clickable but silently did nothing. Passed as className (not a
    // wrapping div) since ContextMenu is position:fixed/out-of-flow; a
    // wrapping block div would re-enter TopBar's grid flow and disrupt its
    // column layout.
    <ContextMenu ref={ref} x={x} y={y} minWidth={220} ariaLabel="Debug timestamp" className="app-no-drag">
      <DebugCopyItem
        idleLabel={isRange ? 'Copy timestamp range' : 'Copy timestamp'}
        logTag="timestamp"
        buildText={buildText}
        onDone={() => onCloseRef.current()}
      />
      <DebugCopyItem
        idleLabel="Copy full chord table"
        logTag="chord table"
        buildText={buildTableText}
        onDone={() => onCloseRef.current()}
      />
    </ContextMenu>
  )
}

// One self-contained copy action inside the debug menu — owns its own
// idle/ok/fail label so copying the table doesn't clobber the point/range
// item's state (and vice versa) when both live in the same menu.
function DebugCopyItem({ idleLabel, logTag, buildText, onDone }: {
  idleLabel: string; logTag: string; buildText: () => string; onDone: () => void
}) {
  const [result, setResult] = useState<'idle' | 'ok' | 'fail'>('idle')

  const copy = () => {
    const text = buildText()
    const ok = writeClipboard(text)
    // Always echo to the console — a fallback copy source if the clipboard is
    // blocked, and a running log of what was reported.
    console.info(`[${logTag}] ${text}${ok ? '' : '  (clipboard write failed)'}`)
    setResult(ok ? 'ok' : 'fail')
    setTimeout(onDone, 900)
  }

  const label = result === 'ok' ? 'Copied ✓'
    : result === 'fail' ? 'Clipboard blocked — see console'
    : idleLabel

  return <ContextMenuItem onClick={copy}>{label}</ContextMenuItem>
}

// ── The tempo number: double-click to type one, Enter or clicking away sets
// it, Escape keeps the old one. Same size as the number, so nothing shifts. ──
// The number always takes three digits' room (monospace, right-aligned), so
// 99 → 100, or BPM ↔ %, never moves anything beside it. Typing opens a box over
// the same spot and size (a longer entry scrolls inside it), so nothing moves then either.
export function BpmValue({ shown, changed, disabled, onType, label, editOnClick = false }: {
  shown: string; changed: boolean; disabled: boolean; onType: (text: string) => void; label: string; editOnClick?: boolean
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const style: React.CSSProperties = {
    color: changed ? 'var(--text-amber)' : 'var(--text-active)', fontFamily: 'var(--font-mono)',
    fontSize: 20, fontWeight: 700, textAlign: 'right', lineHeight: 1, fontVariantNumeric: 'tabular-nums',
  }
  const slot: React.CSSProperties = { position: 'relative', display: 'inline-block', width: '3ch', height: 20, flexShrink: 0, fontFamily: 'var(--font-mono)', fontSize: 20, fontWeight: 700, lineHeight: 1 }
  if (draft === null) {
    return (
      <span style={slot}>
        <span role={disabled ? undefined : 'button'} tabIndex={disabled ? undefined : 0} aria-label={label}
          onDoubleClick={disabled || editOnClick ? undefined : () => setDraft(shown)}
          onClick={editOnClick && !disabled ? () => setDraft(shown) : undefined}
          onKeyDown={e => {
            if (disabled || (e.key !== 'Enter' && e.key !== ' ')) return
            e.preventDefault()
            e.stopPropagation()
            setDraft(shown)
          }} style={{ ...style, position: 'absolute', right: 0, top: 0, whiteSpace: 'nowrap' }}>{shown}</span>
      </span>
    )
  }
  const finish = (save: boolean) => {
    if (save) onType(draft)
    setDraft(null)
  }
  return (
    <span style={slot}>
    <input
      autoFocus
      aria-label={label}
      inputMode="decimal"
      maxLength={5}
      value={draft}
      onFocus={e => e.currentTarget.select()}
      onChange={e => setDraft(e.currentTarget.value)}
      onBlur={() => finish(true)}
      onKeyDown={e => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(true)
        else if (e.key === 'Escape') finish(false)
      }}
      style={{ ...style, position: 'absolute', right: 0, top: 0, width: '3ch', height: 20, padding: 0, border: 'none', outline: 'none', background: 'var(--bg-input, var(--bg-deep))', boxShadow: '0 1px 0 var(--text-amber)', zIndex: 1 }}
    />
    </span>
  )
}

const arrowStyle = (disabled?: boolean): React.CSSProperties => ({
  width: 16, height: 13, background: 'var(--bg-tile)', padding: 0,
  color: disabled ? 'var(--text-dim-control)' : 'var(--text-amber)',
  border: 'none', borderRadius: 'var(--radius-sm)', cursor: disabled ? 'default' : 'pointer',
  opacity: disabled ? 0.25 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', userSelect: 'none',
})

export function LongPressArrow({ children, onStep, disabled, title, description }: {
  children: React.ReactNode; onStep: () => void; disabled?: boolean; title?: string; description?: string
}) {
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef({ onStep, disabled })
  latest.current = { onStep, disabled }

  const stop = useCallback(() => {
    if (timeout.current !== null) clearTimeout(timeout.current)
    timeout.current = null
  }, [])
  useEffect(() => {
    window.addEventListener('mouseup', stop)
    window.addEventListener('blur', stop)
    return () => {
      stop()
      window.removeEventListener('mouseup', stop)
      window.removeEventListener('blur', stop)
    }
  }, [stop])
  useEffect(() => { if (disabled) stop() }, [disabled, stop])

  const start = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || !event.isPrimary || latest.current.disabled) return
    event.currentTarget.setPointerCapture(event.pointerId)
    stop()
    const repeat = (steps: number) => {
      if (latest.current.disabled) { stop(); return }
      latest.current.onStep()
      timeout.current = setTimeout(() => repeat(steps + 1), Math.max(40, 120 - steps * 4))
    }
    latest.current.onStep()
    timeout.current = setTimeout(() => repeat(0), 400)
  }
  const button = (
    <button type="button" className="toolbar-step" aria-label={title} disabled={disabled}
      onPointerDown={start} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop} onClick={e => { if (e.detail === 0) onStep() }}
      style={arrowStyle(disabled)}>
      {children}
    </button>
  )
  return title ? <Tooltip title={title} description={description} placement="bottom">{button}</Tooltip> : button
}

export function ArrowBtn({ children, onClick, disabled, title, description }: {
  children: React.ReactNode; onClick?: () => void; disabled?: boolean; title?: string; description?: string
}) {
  const button = (
    <button type="button" className="toolbar-step" aria-label={title} onClick={onClick} disabled={disabled} style={arrowStyle(disabled)}>
      {children}
    </button>
  )
  return title ? <Tooltip title={title} description={description} placement="bottom">{button}</Tooltip> : button
}

// ── The loop button: the same in the main header and in practice mode's (the
// user, 26. 11.: "exactly as in normal playback"). Blinks with "click to loop"
// once a loop is drawn and not playing yet; switching it on goes to the loop's
// start; with no loop drawn it loops the whole song. ─────────────────────────
/** `hintBelow`: "click to loop" under the button (practice mode, where the time sits right beside it) */
export function LoopButton({ hintBelow = false }: { hintBelow?: boolean }) {
  const midi = useStore(s => s.midi)
  const loopRegionActive = useStore(s => s.loopRegionActive)
  const loopStart = useStore(s => s.loopStart)
  const loopEnd = useStore(s => s.loopEnd)
  const barStarts = useStore(s => s.barStarts)
  const { toggleLoop } = usePlayback()
  // ── Nudge: region selected but loop not yet activated (regardless of strip visibility) ──
  const nudgeLoop = !!midi && loopStart !== null && loopEnd !== null && !loopRegionActive

  // ── Loop button tooltip — context-aware based on region state ─────────────
  const loopStartBar = loopStart !== null ? (() => {
    let bar = 1
    for (let i = 0; i < barStarts.length; i++) { if (barStarts[i] <= loopStart) bar = i + 1 }
    return bar
  })() : null
  const loopEndBar = (loopEnd !== null && loopStartBar !== null) ? (() => {
    let rawBar = 1
    for (let i = 0; i < barStarts.length; i++) { if (barStarts[i] <= loopEnd) rawBar = i + 1 }
    const pastLastBarStart = barStarts.length === 0 || loopEnd > barStarts[barStarts.length - 1] + 0.001
    return Math.max(loopStartBar, pastLastBarStart ? rawBar : rawBar - 1)
  })() : null
  const loopTooltipTitle = loopStart !== null
    ? (loopRegionActive ? t`Looping bars ${loopStartBar}–${loopEndBar}` : t`Loop bars ${loopStartBar}–${loopEndBar}`)
    : t`Loop song or section`
  const loopTooltipDesc = loopStart !== null
    ? (loopRegionActive ? t`Click to disable looping.` : t`Click to enable looping.`)
    : t`Click to loop the entire song, or Alt+Click & drag mouse on the piano roll to select a specific region.`

  return (
    <>
      {/* position:relative wrapper so the "click to loop" label can be
          position:absolute — it used to sit in normal flex flow as the
          row's last child, so its appearing/disappearing changed the
          row's total width, which shifted every button's position
          (the row is horizontally centered as a block, so a width
          change moves its center point). Absolute positioning removes
          it from flow entirely — buttons never move regardless of
          whether the label is showing. ── */}
      <div data-tour="loop" style={{ position: 'relative', display: 'flex' }}>
        <TBtn label={t`Loop`}
          onClick={toggleLoop}
          disabled={!midi} active={loopRegionActive} pressed={loopRegionActive} blink={nudgeLoop} title={loopTooltipTitle} description={loopTooltipDesc}
        ><Repeat size={15} strokeWidth={1.5} /></TBtn>
        {nudgeLoop && (
          <span style={{
            position: 'absolute',
            ...(hintBelow
              ? { left: '50%', top: '100%', transform: 'translateX(-50%)', marginTop: 1 }
              : { left: '100%', top: '50%', transform: 'translateY(-50%)', marginLeft: 4 }),
            color: 'var(--text-amber)', fontSize: 9, fontFamily: 'var(--font-ui)',
            whiteSpace: 'nowrap', letterSpacing: '0.04em',
            opacity: 0.85, pointerEvents: 'none', userSelect: 'none',
          }}>
            {t`click to loop`}
          </span>
        )}
      </div>
    </>
  )
}

export function TBtn({ children, onClick, disabled, accent, active, blink, title, description, large, oneLine, label, tour, pressed }: {
  children: React.ReactNode; onClick?: () => void; disabled?: boolean
  accent?: boolean; active?: boolean; blink?: boolean; title?: string; description?: string; large?: boolean; oneLine?: boolean; label?: string; tour?: string; pressed?: boolean
}) {
  const sz = large ? 46 : 32
  const isAmber = active || accent || blink
  const button = (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={title ?? label} aria-pressed={pressed} data-tour={tour}
      className={`app-no-drag${label ? ' toolbar-icon-action' : ''}${blink ? ' loop-nudge-blink' : ''}`}
      style={{
        width: !label || large ? sz : undefined, height: label ? undefined : sz,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        borderRadius: 6, border: 'none', background: 'transparent',
        color: isAmber ? 'var(--text-amber)' : 'var(--text-default)',
        opacity: disabled ? 0.2 : 1,
        cursor: disabled ? 'default' : 'pointer',
        transition: blink ? undefined : 'color 0.1s',
      }}
      onMouseEnter={e => { if (!disabled) e.currentTarget.style.color = 'var(--text-amber)' }}
      onMouseLeave={e => { e.currentTarget.style.color = isAmber ? 'var(--text-amber)' : 'var(--text-default)' }}
    >
      {children}
      {label && <ToolbarLabel>{label}</ToolbarLabel>}
    </button>
  )
  return title ? <Tooltip title={title} description={description} placement="bottom" oneLine={oneLine}>{button}</Tooltip> : button
}


export function TransportGroup({ openTracks, practiceBefore, practiceAfter }: {
  openTracks?: () => void
  practiceBefore: React.ReactNode
  practiceAfter: React.ReactNode
}) {
  const { restart, seekFromControl, nudgePlayback } = usePlayback()
  const { midi, practice, usable, running, canToggle } = usePianoTransport()
  const mobile = !!openTracks
  const loop = useStore(s => s.loopRegionActive && s.loopStart !== null && s.loopEnd !== null && s.loopEnd > s.loopStart)
  return (
    <div data-tour={practice ? 'practice-transport' : 'transport'} className="practice-toolbar-playback"
      style={{ gridTemplateColumns: mobile ? 'auto auto' : 'minmax(max-content,1fr) auto minmax(max-content,1fr)', gap: 2 }}>
      <div className="practice-transport-group">
        <TBtn label={t`Start`} onClick={restart} disabled={!usable}
          title={loop ? t`Back to the loop's start` : t`Go to start`} oneLine>
          <SkipBack size={16} strokeWidth={1.5} />
        </TBtn>
        {practice ? practiceBefore : !mobile && (
          <TBtn label={t`−${SKIP_SECS}s`} onClick={() => nudgePlayback(-SKIP_SECS)} disabled={!usable} title={t`Rewind ${SKIP_SECS}s`} oneLine>
            <Rewind size={15} strokeWidth={1.5} />
          </TBtn>
        )}
      </div>
      {!mobile && (
        <TBtn label={running ? t`Pause` : t`Play`} onClick={PianoEngine.togglePlayback} disabled={!canToggle}
          accent title={t`Play / Pause (Space)`} large oneLine>
          {running ? <Pause size={24} fill="currentColor" strokeWidth={0} /> : <Play size={24} fill="currentColor" strokeWidth={0} />}
        </TBtn>
      )}
      <div className="practice-transport-group">
        {practice ? practiceAfter : <>
          {!mobile && <>
            <TBtn label={t`+${SKIP_SECS}s`} onClick={() => nudgePlayback(SKIP_SECS)} disabled={!usable} title={t`Forward ${SKIP_SECS}s`} oneLine>
              <FastForward size={15} strokeWidth={1.5} />
            </TBtn>
            <TBtn label={t`End`} onClick={() => midi && seekFromControl(midi.duration, false)} disabled={!usable} title={t`Go to end`} oneLine>
              <SkipForward size={16} strokeWidth={1.5} />
            </TBtn>
          </>}
          <LoopButton hintBelow={mobile} />
          {openTracks && <TBtn label={t`Tracks`} disabled={!usable} onClick={openTracks}><ListMusic size={18} /></TBtn>}
        </>}
      </div>
    </div>
  )
}
