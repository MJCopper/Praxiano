import type { RollSurface } from '../../piano/workspace'
import { currentMode } from '../../piano/configuration'
import type { ParsedNote } from '../../types'
import { accompanimentRevision, onAccompanimentChange, soundingAccompaniment } from '../../practice/leftAccompaniment'
import { guideAudio, tempoRatio } from '../../piano/mode'
import { WaterfallBars } from './WaterfallBars'
import { onKeyboardMove } from '../Keyboard/keyboardGeometry'
import { useLiveKeys } from '../../store/liveKeys'
import { GpuWaterfall, type KeyLightInstance } from './GpuWaterfall'
import { RollLabels } from './RollLabels'
import { BarSprites } from './BarSprites'
import { GraphicsBudget } from '../../utils/graphicsQuality'
import { FrameMeter } from './FrameMeter'
import { heldHalo, barRadius, barWidth } from './waterfallColor'
import { StrikeLight } from './StrikeLight'
import { pianoClock } from '../../piano/pianoClock'
import { isPracticeStepMove } from '../../practice/stepMotion'
import { octaveLane, useRangeCue } from '../../practice/rangePlan'
import { useWaiting } from '../../practice/listen'
import {currentLayout,usePianoLayout} from '../Workspace/pianoLayout'
import {computerPianoLabel} from '../../hooks/useComputerPiano'
import { recordFrame, sampleRender } from '../../utils/frameDiagnostics'
import { usePlayback } from '../../hooks/usePlayback'
import { computerPianoRange, useComputerPiano } from '../../store/computerPiano'
import { isAndroidApp } from '../../platform/android/runtime'
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { handColouredTracks } from '../../utils/handColouredTracks'
import { useSurface, type Surface } from './sharedSurface'
import { liveTimeline } from './liveTimeline'
import { lightRGB } from '../Keyboard/KeyLights'
import { Application, Container, Graphics, Sprite, Texture } from 'pixi.js'
import type { Track } from '@tonejs/midi'
import { useStore, playbarOn } from '../../store'
import { isBlackKey } from '../../utils/midiParser'
import { buildKeyLayoutViewPx, type KeyLayout, type KeyView } from '../../utils/keyLayout'
import { startKeyView, displayFoldRange, foldIntoRange } from '../../utils/keyView'
import { rollView } from '../../utils/keyLayout'
import { NES } from '../../utils/noteEditorState'
import {
  cmdAddNote, cmdRemoveNotes, cmdSetRangeVelocity, midiToEditableCopy, copyHandTagsOntoEditBuffer,
  type ToneNote,
} from '../../utils/noteEditorCommands'
import { cmdJoinNotes } from '../../utils/joinNotes'
import { noteLabelText, resolveSa } from '../../utils/noteNames'
import { PENCIL_CURSOR } from '../../utils/cursors'
import type { Hand } from '../../types'
import { displayHand, handCss } from '../../utils/handColors'
import { livePalette, notePalette, WHITE_KEY_BLUE, waterfallColor } from '../../piano/noteVisuals'
import { StrikeContacts } from './strikeContacts'
import { HitEffectsRenderer } from './HitEffects'
import { drainHitEffects, onHitEffect } from '../../utils/hitEffectQueue'
import { isOnRoll } from '../../utils/trackShown'
import { automaticLeftOn, usePractice, onPerformanceChange, practisedHand as practisedHandOf } from '../../practice/practiceMode'
import { useFingerHints } from '../../practice/fingerHints'
import { useReview } from '../../practice/reviewState'
import { visitReviewMarks, REVIEW_COLORS } from '../../practice/review'
import { t } from '../../utils/i18n'
import { playheadRatio, hitLineY, rollGeometry, yAtTime, timeAtY, shownTimes, soundsUntil, firstSounding } from '../../utils/rollGeometry'
import { placeMenuIn } from '../ContextMenu'
import { barOf } from '../../utils/debugTimestamp'
import { CueWindow } from './cueWindow'
import { eventCursor } from '../../audio/eventCursor'
import { getPianoRollAreaRect, getKeyboardHeaderTop } from '../../utils/modalAnchors'

const NOTE_RADIUS      = 3
const MIN_NOTE_H       = 4
const RESIZE_ZONE_PX   = 6
const DRAG_THRESHOLD   = 4
// ── Velocity lane (edit mode, toggled on demand) — one thin bar per note of
// whichever track is currently soloed for edit, aligned to the same X/pitch
// position as the falling notes and keyboard (one continuous vertical line
// through keyboard key → note → velocity bar). Height is computed live each
// frame as the piano-roll canvas height minus the playhead Y — it covers the
// whole area below the playhead, not a fixed strip; that's the area that's
// visually "spent" once a note has fallen through anyway, and playback is
// paused while editing regardless. Bars only reflect whatever's in the same
// live time-window the falling view already computes — no independent pan/
// zoom to browse the rest of a soloed track's notes while paused; a real
// secondary time-axis mini-editor (closer to Signal/Ableton/Logic's lane)
// is the flagged upgrade if that's ever wanted. ───────────────────────────
const VELOCITY_BAR_W   = 5
const VELOCITY_LANE_HEIGHT_BOOST = 60   // extra px on top of the playhead-derived height

// ── Canvas/PixiJS colors + fonts resolved from CSS custom properties ─────────
// PixiJS Graphics.fill({color}) needs a numeric 0xRRGGBB and Canvas2D ctx.fillStyle
// needs a literal color string — neither can resolve a var() string directly, so
// these are resolved once from index.css tokens via getComputedStyle (see
// resolvePianoRollColorsFromCSS, called on mount) — index.css stays the single
// source of truth; these are just its canvas-usable cache. Defaults here only
// cover the sliver of first render before the mount effect runs. Same pattern as
// ChannelStrip.tsx / MasterStrip.tsx. FONT_UI_STR/FONT_MONO_STR exist for the
// same reason — ctx.font can't resolve var(--font-ui)/var(--font-mono) either.
let HAND_LH_COLOR       = 0xf17a35   // --hand-lh
let HAND_RH_COLOR       = 0x579fe4   // --hand-rh
let SEL_NOTE_COLOR       = 0xffffff   // --note-select-outline — selected/dragged/edited/new notes
let SEL_MARQUEE_COLOR    = 0x7788aa   // --note-marquee-blue — drag-select rectangle
let OCTAVE_DIVIDER_COLOR = 0x232933   // --pianoroll-octave-divider
let PLAYHEAD_COLOR       = 0xc6c8c8   // --text-default
let NOTE_HIGHLIGHT_COLOR = 0xffffff   // --text-white (near-match snap) — note top-edge highlight strip
let CANVAS_BG_COLOR      = 0x000000   // --bg — dark piano roll floor
let CANVAS_BG_WARM_COLOR = 0x12100e   // --bg-warm — warm-theme PixiJS floor

let FONT_UI_STR                = "'Inter', sans-serif"           // --font-ui
let FONT_MONO_STR              = "'IBM Plex Mono', monospace"   // --font-mono
let HAND_AMBER_HEX_STR         = '#b09aff'   // --text-amber (string form, for Canvas2D fillStyle)
let BARLINE_COLOR             = '#1e1e38'   // --pianoroll-barline
let BAR_PILL_BG_COLOR         = '#0d0d18'   // --bg-row (near-match snap)
let BAR_PILL_TEXT_DARK_COLOR  = '#0f0f12'   // --bg-modal-header (near-match snap)
let NOTE_LABEL_COLOR          = 'rgba(255,255,255,0.85)'   // --text-canvas-label
let VELOCITY_BAR_HEX_STR      = '#8080cc'   // --merge-badge-text (same blue as MidiEditor's Undo-merge icon)

function hexVarToNumber(raw: string, fallback: number): number {
  const h = raw.trim().replace('#', '')
  if (h.length !== 6 && h.length !== 3) return fallback
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h
  const n = parseInt(full, 16)
  return Number.isNaN(n) ? fallback : n
}

function resolvePianoRollColorsFromCSS() {
  const cs = getComputedStyle(document.documentElement)
  const readNum = (name: string, fallback: number) => {
    const raw = cs.getPropertyValue(name).trim()
    return raw ? hexVarToNumber(raw, fallback) : fallback
  }
  const readStr = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback

  HAND_LH_COLOR        = readNum('--hand-lh', HAND_LH_COLOR)
  HAND_RH_COLOR        = readNum('--hand-rh', HAND_RH_COLOR)
  SEL_NOTE_COLOR       = readNum('--note-select-outline', SEL_NOTE_COLOR)
  SEL_MARQUEE_COLOR    = readNum('--note-marquee-blue', SEL_MARQUEE_COLOR)
  OCTAVE_DIVIDER_COLOR = readNum('--pianoroll-octave-divider', OCTAVE_DIVIDER_COLOR)
  PLAYHEAD_COLOR       = readNum('--text-default', PLAYHEAD_COLOR)
  NOTE_HIGHLIGHT_COLOR = readNum('--text-white', NOTE_HIGHLIGHT_COLOR)
  CANVAS_BG_COLOR      = readNum('--bg', CANVAS_BG_COLOR)
  CANVAS_BG_WARM_COLOR = readNum('--bg-warm', CANVAS_BG_WARM_COLOR)

  FONT_UI_STR              = readStr('--font-ui', FONT_UI_STR)
  FONT_MONO_STR            = readStr('--font-mono', FONT_MONO_STR)
  HAND_AMBER_HEX_STR       = readStr('--text-amber', HAND_AMBER_HEX_STR)
  BARLINE_COLOR            = readStr('--pianoroll-barline', BARLINE_COLOR)
  BAR_PILL_BG_COLOR        = readStr('--bg-row', BAR_PILL_BG_COLOR)
  BAR_PILL_TEXT_DARK_COLOR = readStr('--bg-modal-header', BAR_PILL_TEXT_DARK_COLOR)
  NOTE_LABEL_COLOR         = readStr('--text-canvas-label', NOTE_LABEL_COLOR)
  VELOCITY_BAR_HEX_STR     = readStr('--merge-badge-text', VELOCITY_BAR_HEX_STR)
}

// ── FlatNote — used for the main render O(log N) binary search ────────────────
// noteRef — only populated during edit mode's rebuild (see below), so the
// base fill loop can check editNewNotes.has(ef.noteRef) and skip filling a
// brand-new, not-yet-saved note (outline-only, drawn by the edit overlay).
interface FlatNote { midi: number; time: number; duration: number; trackIndex: number; hand?: Hand; noteRef?: ToneNote; src?: ParsedNote }

type IndexedEditNote = FlatNote & { noteRef: ToneNote }
interface EditTrackWindow { track: Track; trackIndex: number; notes: IndexedEditNote[]; until: number[] }

// ── EditFlatNote — actual @tonejs/midi Note references for edit hit-testing ───
interface EditFlatNote {
  note:       ToneNote
  track:      Track
  key:        KeyLayout
  topY:       number   // screen Y of the note's visual top (= note END time)
  botY:       number   // screen Y of the note's visual bottom (= note START time)
  noteH:      number   // clamped height
  trackIndex: number
  color:      number   // track color as hex int
}

// ── EditDragState ─────────────────────────────────────────────────────────────
interface EditDragState {
  mode:              'note-move' | 'note-resize-end' | 'note-resize-start' | 'selection-move'
  note:              ToneNote
  track:             Track
  trackIndex:        number   // parsedTrack.index — for per-channel audio preview
  origTime:          number
  origDuration:      number
  origTicks:         number
  origDurationTicks: number
  origMidi:          number
  origNoteX:         number
  startClientX:      number
  startClientY:      number
  axis:              'time' | 'pitch' | null
  selectionSnapshot?: Array<{ note: ToneNote; origTime: number; origTicks: number; origMidi: number }>
  // Set true only once real drag distance is exceeded (see the jitter gate
  // in onEditMove). A note whose raw tick isn't already grid-aligned (any
  // realistic, humanized performance) would otherwise get silently
  // re-snapped by onEditUp's snapTick(note.time) even on an untouched
  // click — snapping is only meaningful once something was actually dragged.
  moved?:            boolean
  previewIndices?:   Map<Track, number[]>
}

interface EditMarqueeState {
  startX: number; startY: number; endX: number; endY: number; additive: boolean
}

// ── Lasso — paint-select: a note is added the instant the drag path
// crosses it, not only if fully enclosed (unlike marquee). Points kept only
// for the visible trail; hit-testing happens per-segment as the pointer moves. ──
interface EditLassoState {
  points: { x: number; y: number }[]
  additive: boolean
}

interface EditPanState {
  startClientX: number
  startClientY: number
  startTime:    number
}

export interface ContextMenuOption {
  label: string
  onClick: () => void
  destructive?: boolean
  disabled?: boolean
  swatchColor?: string   // small colored square before the label — LH/RH assign entries
}

export interface ContextMenuState {
  x: number
  y: number
  options: ContextMenuOption[]
}

// ── The note menu opens whole, over the roll: upwards when there's no room
// below the click, and in a very low roll it scrolls. Placed before it's drawn.
function placeNoteMenu(el: HTMLDivElement | null): void {
  const roll = el && getPianoRollAreaRect()
  if (!el || !roll) return
  const area = { left: roll.left, top: roll.top, right: roll.right, bottom: Math.min(roll.bottom, getKeyboardHeaderTop()) }
  el.style.maxHeight = `${Math.max(80, area.bottom - area.top - 12)}px`
  el.style.boxSizing = 'border-box'
  el.style.overflowY = 'auto'
  const at = placeMenuIn(parseFloat(el.style.left), parseFloat(el.style.top), el.offsetWidth, el.offsetHeight, area)
  el.style.left = `${at.left}px`
  el.style.top = `${at.top}px`
}

// ── xToMidi — screen X → MIDI pitch via key layout ───────────────────────────
function xToMidi(x: number, layout: KeyLayout[], midiMin: number, midiMax: number): number {
  for (let m = midiMax; m >= midiMin; m--) {
    if (!isBlackKey(m)) continue
    const k = layout[m - midiMin]
    if (k && x >= k.x && x < k.x + k.width) return m
  }
  for (let m = midiMin; m <= midiMax; m++) {
    if (isBlackKey(m)) continue
    const k = layout[m - midiMin]
    if (k && x >= k.x && x < k.x + k.width) return m
  }
  return midiMin
}

// ── LoopOverlay — amber band + draggable boundary lines over the waterfall ────
type LoopPainter = (time: number, py: number, pps: number, height: number) => void
function LoopOverlay({ painter, invalidate }: {
  painter: React.RefObject<LoopPainter | null>; invalidate: () => void
}) {
  const loopStart          = useStore(s => s.loopStart)
  const loopEnd            = useStore(s => s.loopEnd)
  const loopRegionActive   = useStore(s => s.loopRegionActive)
  const noteEditorActive   = useStore(s => s.noteEditorActive)
  const midi               = useStore(s => s.midi)
  const checkingHands      = useStore(s => s.handCheck !== null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const fill = useRef<HTMLDivElement>(null)
  const startHandle = useRef<HTMLDivElement>(null)
  const endHandle = useRef<HTMLDivElement>(null)
  const hasSelection = loopStart !== null && loopEnd !== null && (!noteEditorActive || checkingHands)

  // Keep React responsible for input and mounting. The roll clock positions
  // all three elements together, even when Wait is ahead of the display.
  useLayoutEffect(() => {
    if (!hasSelection || !fill.current || !startHandle.current || !endHandle.current) return
    const band = fill.current.style, start = startHandle.current.style, end = endHandle.current.style
    let lastTop = NaN, lastBottom = NaN
    painter.current = (time, py, pps, height) => {
      const top = Math.max(0, Math.min(height, py + (time - loopEnd) * pps))
      const bottom = Math.max(0, Math.min(height, py + (time - loopStart) * pps))
      if (top === lastTop && bottom === lastBottom) return
      lastTop = top
      lastBottom = bottom
      const visible = bottom > top
      band.visibility = start.visibility = end.visibility = visible ? 'visible' : 'hidden'
      if (!visible) return
      band.transform = `translateY(${top}px) scaleY(${bottom - top})`
      start.transform = `translateY(${bottom - 6}px)`
      end.transform = `translateY(${top - 6}px)`
    }
    invalidate()
    return () => { painter.current = null }
  }, [hasSelection, loopStart, loopEnd, painter, invalidate, noteEditorActive])

  const loopGeometry = (rect: DOMRect) => {
    const s = useStore.getState()
    const H = rect.height || 1
    return rollGeometry(H, s.zoomLevel, hitLineY(H, rect.top, playbarOn(s), s.keyboardTopY, s.playbarDistance))
  }
  const draggingRef = useRef<'start' | 'end' | null>(null)
  const newDragRef  = useRef<{ anchorTime: number } | null>(null)
  const [mousePos,  setMousePos]  = useState<{ x: number; y: number } | null>(null)

  // ── Global mouse handlers — drag logic + cursor tooltip tracking ──────────
  useEffect(() => {
    const yToTime = (clientY: number): number => {
      const el = overlayRef.current
      if (!el) return 0
      const rect = el.getBoundingClientRect()
      const y = Math.max(0, Math.min(rect.height, clientY - rect.top))
      return timeAtY(loopGeometry(rect), pianoClock.display(useStore.getState().currentTime), y)
    }
    const onMove = (e: MouseEvent) => {
      const st  = useStore.getState()
      const dur = st.midi?.duration ?? Infinity
      const which = draggingRef.current
      if (which) {
        const t  = Math.max(0, Math.min(dur, yToTime(e.clientY)))
        const ls = st.loopStart ?? 0
        const le = st.loopEnd   ?? 0
        if (which === 'end') st.setLoopRegion(ls, Math.max(t, ls + 0.01))
        else                 st.setLoopRegion(Math.min(t, le - 0.01), le)
        return
      }
      const nd = newDragRef.current
      if (nd) {
        const t     = Math.max(0, Math.min(dur, yToTime(e.clientY)))
        const start = Math.min(nd.anchorTime, t)
        const end   = Math.max(nd.anchorTime, t)
        if (end - start > 0.01) st.setLoopRegion(start, end)
        return
      }
      // Track position for cursor tooltip: only when the roll itself is under
      // the mouse, not a window or strip lying over it (17. 12.: the hint
      // showed all over the Lesson arranger)
      const el = overlayRef.current
      if (el && st.loopStart !== null && st.tooltipsEnabled && !st.noteEditorActive) {
        if (e.target instanceof Node && el.contains(e.target)) {
          setMousePos({ x: e.clientX, y: e.clientY })
        } else {
          setMousePos(null)
        }
      }
    }
    const onUp = () => { draggingRef.current = null; newDragRef.current = null }
    // Right-click anywhere over the overlay clears the loop region
    const onContextMenu = (e: MouseEvent) => {
      const el = overlayRef.current
      // in the Note Editor, right-click belongs to the notes (Assign to Left Hand…)
      if (!el || useStore.getState().noteEditorActive) return
      // the roll itself, not a window over it (a right-click there kept clearing the loop)
      if (e.target instanceof Node && el.contains(e.target)) {
        e.preventDefault()
        useStore.getState().clearLoopRegion()
      }
    }
    window.addEventListener('mousemove',   onMove)
    window.addEventListener('mouseup',     onUp)
    window.addEventListener('contextmenu', onContextMenu)
    return () => {
      window.removeEventListener('mousemove',   onMove)
      window.removeEventListener('mouseup',     onUp)
      window.removeEventListener('contextmenu', onContextMenu)
    }
  }, [])

  const handleOverlayMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!e.altKey) return   // plain click/drag is reserved for other roll interactions
    e.preventDefault()
    const el = overlayRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top))
    newDragRef.current = { anchorTime: timeAtY(loopGeometry(rect), pianoClock.display(useStore.getState().currentTime), y) }
  }

  const handleWrap: React.CSSProperties = {
    position: 'absolute', left: 0, right: 0, top: 0, height: 12, visibility: 'hidden',
    cursor: 'ns-resize', pointerEvents: 'auto', display: 'flex', alignItems: 'center',
  }
  const amber     = loopRegionActive ? 'var(--accent-amber-loop-border)' : 'var(--accent-amber-loop-border-dim)'
  const amberFill = loopRegionActive ? 'var(--accent-amber-active-bg)'   : 'var(--accent-amber-loop-fill-dim)'

  // Tooltip visibility: only while a region is actively selected — showing
  // it on every hover over the roll (even with nothing selected yet) read
  // as a permanent, naggy tooltip.
  // (a hint, so it follows Settings › Appearance › Tooltips; this redraws on every mouse move anyway)
  const showTooltip = !!midi && !noteEditorActive && hasSelection && mousePos !== null && useStore.getState().tooltipsEnabled

  const edge = (which: 'start' | 'end') => (
    <div ref={which === 'start' ? startHandle : endHandle}
      data-loop-end={which === 'end' ? '' : undefined}
      onMouseDown={e => { e.preventDefault(); e.stopPropagation(); draggingRef.current = which }}
      onDoubleClick={noteEditorActive ? undefined : e => { e.stopPropagation(); useStore.getState().clearLoopRegion() }}
      style={handleWrap}>
      <div style={{ width: '100%', height: 2, background: amber }} />
    </div>
  )
  return (
    <div ref={overlayRef}
      onMouseDown={noteEditorActive ? undefined : handleOverlayMouseDown}
      onDoubleClick={noteEditorActive ? undefined : () => useStore.getState().clearLoopRegion()}
      style={{ position: 'absolute', inset: 0, overflow: 'hidden',
        pointerEvents: noteEditorActive ? 'none' : 'auto', cursor: 'crosshair' }}>
      {hasSelection && (<>
        <div ref={fill} style={{ position: 'absolute', left: 0, right: 0, top: 0,
          height: 1, visibility: 'hidden', transformOrigin: 'top', background: amberFill, pointerEvents: 'none' }} />
        {edge('end')}
        {edge('start')}
      </>)}

      {/* ── Cursor tooltip — hints drag and right-click ── */}
      {showTooltip && mousePos && (
        <div style={{
          position: 'fixed',
          left: mousePos.x + 14,
          top:  mousePos.y + 14,
          pointerEvents: 'none',
          zIndex: 99999,
          background: 'var(--bg-tooltip)',
          border: '1px solid var(--accent-amber-strong)',
          borderRadius: 4,
          padding: '4px 8px',
          display: 'flex', flexDirection: 'column', gap: 2,
          whiteSpace: 'nowrap',
        }}>
          <span style={{
            fontFamily: 'var(--font-ui)', fontSize: 9, fontWeight: 700,
            textTransform: 'uppercase', letterSpacing: '0.08em',
            color: 'var(--accent-amber-tooltip-text)',
          }}>
            {t`Loop region set`}
          </span>
          <span style={{ fontFamily: 'var(--font-ui)', fontSize: 10, color: 'var(--text-tooltip-secondary)' }}>
            {t`Drag to reorder, right-click to clear`}
          </span>
        </div>
      )}
    </div>
  )
}

export default function PianoRoll({ surface, marker }: {
  surface: RollSurface
  marker: React.RefObject<HTMLDivElement | null>
}) {
  const [timeline] = useState(liveTimeline)
  const effectsOnly = surface !== 'song'
  const liveView = useRef(false)
  const trailsDirty = useRef(false)
  const loopPainter = useRef<LoopPainter | null>(null)
  const scroll = pianoClock.cue
  const effectsOnlyRef = useRef(effectsOnly)
  const playbarDistance = useStore(s => s.playbarDistance)
  const dimBelowPlaybar = useStore(s => s.dimBelowPlaybar && playbarOn(s))
  const containerRef      = useRef<HTMLDivElement>(null)
  const appRef            = useRef<Application | null>(null)
  const gridRef           = useRef<Graphics | null>(null)
  const playheadRef       = useRef<Graphics | null>(null)
  const overlayCanvasRef  = useRef<HTMLCanvasElement | null>(null)
  const overlayCtxRef     = useRef<CanvasRenderingContext2D | null>(null)
  const velocityCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const velocityCtxRef    = useRef<CanvasRenderingContext2D | null>(null)
  const keyLayoutRef      = useRef<KeyLayout[]>([])

  // Bind a held practice key to its matched attack, never the next cue of the same pitch.
  const contacts = useRef(new StrikeContacts()).current
  const matchedAttacks = useRef(new Map<number, number>())
  const hitEffectsRef     = useRef<HitEffectsRenderer | GpuWaterfall | null>(null)
  const storeRef          = useRef(useStore.getState())
  const dirtyRef = useRef(true)
  const requestFrameRef = useRef<(() => void) | null>(null)
  const hitDirty = useRef(false)
  const requestHit = useCallback(() => {
    hitDirty.current = true
    requestFrameRef.current?.()
  }, [])
  const invalidateRoll = useCallback(() => {
    dirtyRef.current = true
    requestFrameRef.current?.()
  }, [])
  // the key view the grid was last drawn for ("v0/vw/lo/hi"): it glides
  // between keyboard sizes (utils/keyView.ts), and the grid follows it
  const lastKeySizeRef    = useRef<string>('')
  const lastMidiRef       = useRef<any>(null)
  const flatNotesRef      = useRef<FlatNote[]>([])
  const soundsUntilRef    = useRef<number[]>([])   // goes with flatNotesRef (rollGeometry.ts › soundsUntil)
  useEffect(() => () => scroll.reset(), [scroll])
  useLayoutEffect(() => {
    effectsOnlyRef.current = surface !== 'song'
    if (effectsOnlyRef.current) scroll.reset()
    liveView.current = surface === 'live'
    if (liveView.current) timeline.start(marker, useLiveKeys.getState().midiHeldKeys)
    invalidateRoll()
    return () => {
      liveView.current = false
      trailsDirty.current = false
      timeline.reset()
    }
  }, [surface, marker, timeline, invalidateRoll, scroll])
  // ── Tracks whose notes are ALL the same hand — i.e. a genuine "split into
  // two tracks" output (Piano LH / Piano RH). These always render in the
  // fixed hand colors regardless of the Left/Right Hand setting; a single
  // mixed-hand track only does that when the setting is on. ─────────────────
  const homogeneousHandTracksRef = useRef<Set<number>>(new Set())
  const barStartsRef      = useRef<number[]>([])
  // ── Shared between wheel-handler effect and PixiJS-closure drag handlers ──────
  const editDragActiveRef = useRef(false)

  // ── Note-name tooltip for notes too small to show inline text ────────────────
  const [editTooltip, setEditTooltip] = useState<{ x: number; y: number; label: string } | null>(null)

  // ── Unified right-click context menu — replaces instant-delete. Options
  // depend on tool/selection at click time (see onEditContext). ────────────
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const contextMenuRef = useRef<ContextMenuState | null>(null)
  useEffect(() => { contextMenuRef.current = contextMenu }, [contextMenu])
  useEffect(() => {
    if (!contextMenu) return
    const close = () => setContextMenu(null)
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [contextMenu])

  useEffect(() => useLiveKeys.subscribe((s, prev) => {
    if (s.midiHeldKeys === prev.midiHeldKeys) return
    if (timeline.sync(s.midiHeldKeys)) {
      trailsDirty.current = true
      requestFrameRef.current?.()
    }
    if (matchedAttacks.current.size) {
      for (const pitch of matchedAttacks.current.keys()) {
        if (!s.midiHeldKeys.has(pitch)) {
          matchedAttacks.current.delete(pitch)
          requestHit()
        }
      }
    }
  }), [requestHit, timeline])

  useEffect(() => useStore.subscribe((s) => {
    const prev = storeRef.current
    storeRef.current = s
    if (s.midi !== prev.midi || s.playbackState !== 'paused' || s.noteEditorActive || effectsOnlyRef.current) {
      if (scroll.moving) scroll.reset()
    } else if (s.currentTime !== prev.currentTime) {
      // Only completed Wait steps glide. Initial positioning, loop wraps and
      // manual seeks must remain immediate, including seeks while paused.
      if (isPracticeStepMove() && useWaiting.getState().holding) {
        scroll.advance(prev.currentTime, s.currentTime, performance.now(), tempoRatio(s.bpm, s.originalBpm))
        requestFrameRef.current?.()
      } else scroll.reset()
    } else if (scroll.moving && (s.bpm !== prev.bpm || s.originalBpm !== prev.originalBpm)) {
      scroll.setRate(performance.now(), tempoRatio(s.bpm, s.originalBpm))
    }
    if (s.midi !== prev.midi || s.hitEffectPattern !== prev.hitEffectPattern || (prev.hitEffectsEnabled && !s.hitEffectsEnabled)) {
      contacts.clear()
      matchedAttacks.current.clear()
      hitEffectsRef.current?.clear()
      drainHitEffects()
    }
    // Hand colours (Settings › Appearance): refresh the canvas cache, redraw
    if (s.handColorLH !== prev.handColorLH || s.handColorRH !== prev.handColorRH) {
      HAND_LH_COLOR = hexVarToNumber(s.handColorLH, HAND_LH_COLOR)
      HAND_RH_COLOR = hexVarToNumber(s.handColorRH, HAND_RH_COLOR)
      invalidateRoll()
    }
    // Pausing, resuming and short forward seeks change the active cues.
    // The batch time bounds already reject rewinds and longer jumps.
    if (s.playbackState !== prev.playbackState ||
        (s.currentTime !== prev.currentTime && !scroll.moving && s.playbackState !== 'playing')) requestHit()
    if (
      s.midi !== prev.midi ||
      s.practiceAutoLeftHand !== prev.practiceAutoLeftHand ||
      s.fingerHints !== prev.fingerHints || s.noteNaming !== prev.noteNaming ||
      s.accidentals !== prev.accidentals || s.sargam !== prev.sargam ||
      s.tracks !== prev.tracks ||
      s.mutedOnRoll !== prev.mutedOnRoll ||
      s.detectedKey !== prev.detectedKey ||
      s.zoomLevel !== prev.zoomLevel ||
      s.appTheme !== prev.appTheme ||
      s.keyboardSize !== prev.keyboardSize ||
      s.keyboardMode !== prev.keyboardMode ||
      s.keyboardOctave !== prev.keyboardOctave ||
      s.rangeMode !== prev.rangeMode ||
      s.keyView !== prev.keyView ||
      s.keyViewLo !== prev.keyViewLo ||
      s.keyViewHi !== prev.keyViewHi ||
      s.showBarNumbers !== prev.showBarNumbers ||
      s.barStarts !== prev.barStarts ||
      s.noteEditorActive !== prev.noteEditorActive ||
      s.playbarDistance !== prev.playbarDistance ||
      playbarOn(s) !== playbarOn(prev) ||
      s.keyboardTopY !== prev.keyboardTopY ||
      s.hitEffectsEnabled !== prev.hitEffectsEnabled ||
      s.graphicsQuality !== prev.graphicsQuality || s.showFrameStats !== prev.showFrameStats ||
      s.hitEffectPattern !== prev.hitEffectPattern ||
      s.hitEffectBloomThreshold !== prev.hitEffectBloomThreshold ||
      s.hitEffectBloomIntensity !== prev.hitEffectBloomIntensity ||
      s.hitEffectBloomSpread !== prev.hitEffectBloomSpread ||
      s.hitEffectColor !== prev.hitEffectColor
    ) invalidateRoll()
  }), [invalidateRoll, requestHit])
  useEffect(() => usePianoLayout.subscribe(invalidateRoll), [invalidateRoll])
  useEffect(() => useRangeCue.subscribe((s, prev) => {
    if (s.cue?.lanes !== prev.cue?.lanes) invalidateRoll()
  }), [invalidateRoll])
  useEffect(() => onAccompanimentChange(requestHit), [requestHit])
  useEffect(() => useComputerPiano.subscribe(invalidateRoll), [invalidateRoll])
  useEffect(() => useFingerHints.subscribe(invalidateRoll), [invalidateRoll])
  useEffect(() => useReview.subscribe(invalidateRoll), [invalidateRoll])
  useEffect(() => useWaiting.subscribe((state, previous) => {
    if (state.holding !== previous.holding) requestHit()
  }), [requestHit])
  const { nudgePlayback } = usePlayback()
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      if (editDragActiveRef.current || event.deltaY === 0) return
      const step = event.shiftKey ? 0.03 : 2
      nudgePlayback(event.deltaY > 0 ? -step : step)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [nudgePlayback])

  // ── PixiJS canvas init ───────────────────────────────────────────────────────
  useEffect(() => {
    resolvePianoRollColorsFromCSS()
    if (!containerRef.current) return
    const el = containerRef.current
    const app = new Application()
    let roInstance: ResizeObserver
    let dprQuery: MediaQueryList | null = null
    let onDprChangeHandler: (() => void) | null = null
    // Set by the cleanup. app.init is async: in development React runs this
    // effect, its cleanup, and the effect again — the first init finishing
    // after its cleanup used to build a second, invisible piano roll that
    // drew into the same velocity lane and handled every key a second time
    let disposed = false
    let offEditKey: (() => void) | null = null
    let offHitEffect: (() => void) | null = null
    let offEffectMode: (() => void) | null = null
    let frameId: number | null = null

    const budget = new GraphicsBudget(storeRef.current.graphicsQuality)
    const surfaceScale = (width: number, height: number, dpr: number) =>
      budget.resolution(width, height, dpr, isAndroidApp)
    let gpu: GpuWaterfall | null = null
    let fallbackLight: StrikeLight | undefined
    let fallbackBars: BarSprites | undefined
    let visibleNotes = 0
    let overlayPainted = false
    const stamps = new RollLabels()
    let releaseSurface: (() => void) | undefined
    let offMove: (() => void) | undefined
    let offVisibility: (() => void) | undefined

    app.init({
      background: CANVAS_BG_COLOR,
      backgroundAlpha: 0,
      width:  el.clientWidth  || 800,
      height: el.clientHeight || 600,
      antialias:   budget.mode === 'Ultra' || (!isAndroidApp && budget.mode !== 'Performance'),
      resolution:  surfaceScale(el.clientWidth, el.clientHeight, window.devicePixelRatio || 1),
      autoDensity: true,
      autoStart: false,
    }).then(() => {
      if (disposed || !containerRef.current) { app.destroy(false); return }
      appRef.current = app

      // ── Canvas2D overlay for editor note names ────────────────────────────
      const overlay = document.createElement('canvas')
      overlay.style.cssText = 'position:absolute;top:0;left:0;pointer-events:none'
      overlay.dataset.rollLabels = ''
      overlay.dataset.labelRenderer = 'atlas'
      overlay.width = overlay.height = 1
      el.appendChild(overlay)
      overlayCanvasRef.current = overlay
      overlayCtxRef.current    = overlay.getContext('2d')

      // ── Canvas2D velocity lane — edit-mode only, hidden otherwise ─────────
      const velCanvas = document.createElement('canvas')
      velCanvas.style.cssText = 'position:absolute;left:0;bottom:0;display:none'
      velCanvas.width  = el.clientWidth || 800
      velCanvas.height = VELOCITY_LANE_HEIGHT_BOOST
      el.appendChild(velCanvas)
      velocityCanvasRef.current = velCanvas
      velocityCtxRef.current    = velCanvas.getContext('2d')

      const grid     = new Graphics()
      // Reposition the same one-pixel dividers instead of tessellating
      // new rectangles every time the transport advances.
      const barLines = new Container()
      const dividers: Sprite[] = []
      let usedDividers = 0
      const finishDividers = (used: number) => {
        for (let i = used; i < usedDividers; i++) dividers[i].visible = false
        usedDividers = used
      }
      // Keep the time index intact. Separate layers give accidentals priority
      // across tracks and start times without sorting the visible notes.
      const whiteNotes = new Graphics()
      const blackNotes = new Graphics()
      const markColors = Object.fromEntries(Object.entries(REVIEW_COLORS).map(([k, hex]) =>
        [k, parseInt(hex.slice(1), 16)]))
      const reviewG  = new Graphics()   // practice review marks — above the notes
      const playhead = new Graphics()
      const editG    = new Graphics()   // edit overlay — must be last (on top)
      const scene = new Container()
      app.stage.addChild(scene)
      const clip = new Graphics()
      scene.addChild(grid)
      scene.addChild(barLines)
      // Finish the initial draws and clear the backing buffer before
      // placing the canvas underneath the label and editor overlays.
      gpu = GpuWaterfall.create(app.renderer)
      el.insertBefore(app.canvas, overlay)
      app.canvas.dataset.waterfall = gpu ? 'webgl2' : 'cached'
      if (gpu) scene.addChild(gpu.line)
      const strikeLight = gpu ?? (fallbackLight = new StrikeLight(scene, scene.children.length, true))
      const bars = gpu ?? (fallbackBars = new BarSprites())
      const waterfall = new WaterfallBars(bars)
      scene.addChild(bars.whiteGlow, bars.blackGlow, bars.white, whiteNotes, bars.black, blackNotes)
      scene.addChild(reviewG)
      scene.addChild(playhead)
      if (gpu) scene.addChild(gpu.effects)
      const hitEffects = gpu ?? new HitEffectsRenderer(scene)   // above playhead, below edit overlay
      hitEffectsRef.current = hitEffects
      scene.addChild(editG, stamps.layer)
      if (gpu) { clip.visible = false; app.stage.addChild(clip, gpu.keys) }
      else clip.destroy()
      let screenH = 0, screenW = 0, rollTop = 0
      let keyboard: HTMLElement | null = null
      const lights: KeyLightInstance[] = []
      const lightPool: typeof lights = []
      let keyTop = 0, keyLeft = 0, keyWidth = 0, keyHeight = 0
      let keyDirty = false, layoutDirty = true, rising = false
      gridRef.current     = grid
      playheadRef.current = playhead

      // ── Edit mode state — lives in closure, shared by drawFrame + pointer handlers ──
      let editFlatNotes:        EditFlatNote[]  = []
      let editTracks: EditTrackWindow[] = []
      let editSelectedNotes:    Set<ToneNote>   = new Set()
      let editNewNotes:         Set<ToneNote>   = NES.newNotes   // reference to singleton set
      let editDrag:             EditDragState | null   = null
      let editMarquee:          EditMarqueeState | null = null
      let editLasso:            EditLassoState | null   = null
      let editPan:              EditPanState | null      = null
      let lastGlissandoMidi:    number | null   = null
      let prevNoteEditorActive: boolean         = false

      // ── Velocity lane state — bars rebuilt each draw from the current
      // selection; drag state tracks which note (if any) is being adjusted. ──
      let velBars: { note: ToneNote; x: number; w: number }[] = []
      let velDragNote:      ToneNote | null = null
      let velHoverNote:     ToneNote | null = null   // bar under the cursor (brighter + value label)
      let velDragStartY     = 0
      let velDragStartVel   = 0
      // ── Group velocity drag — dragging any bar that's part of a multi-note
      // selection shifts every selected note's velocity by the same delta,
      // instead of just the one bar under the pointer. Preserves whatever
      // relative shape the selection already has (a crescendo stays a
      // crescendo, just moved up/down as a block) rather than flattening it
      // to one value — for that, see the "Flatten Velocity" context-menu
      // action below, which uses cmdSetRangeVelocity instead. null outside
      // a group drag (plain single-note drag, unchanged from before). ──────
      let velDragGroup: Map<ToneNote, number> | null = null

      // ── snapTick — quantize a tick value to the grid ──────────────────────
      const snapTick = (tick: number): number => {
        if (!NES.snapRef.current) return Math.max(0, tick)
        const ppq  = (NES.editMidi as any)?.header?.ppq ?? 480
        const unit = ppq / (NES.quantizeDivisorRef.current ?? 8)
        return Math.max(0, Math.round(tick / unit) * unit)
      }

      // ── syncNoteTimes — update note.time and note.duration from ticks ─────
      // @tonejs/midi does NOT auto-sync these; we must update them explicitly.
      // Uses NES.editMidi.header (not ParsedMidi which has no header).
      const syncNoteTimes = (note: ToneNote) => {
        const header = (NES.editMidi as any)?.header
        if (!header) return
        note.time     = header.ticksToSeconds(note.ticks)
        note.duration = header.ticksToSeconds(note.ticks + note.durationTicks) - note.time
      }

      let rollTracks: typeof storeRef.current.tracks | undefined
      const rollTrackMap = new Map<number, { track: (typeof storeRef.current.tracks)[number]; color: number }>()
      let rollHasSolo = false
      const readRollTracks = (tracks: typeof storeRef.current.tracks) => {
        if (tracks === rollTracks) return
        rollTracks = tracks
        rollTrackMap.clear()
        rollHasSolo = false
        for (const track of tracks) {
          rollHasSolo ||= track.solo
          rollTrackMap.set(track.index, { track, color: parseInt((track.color ?? '#e8a027').replace('#', ''), 16) })
        }
      }

      // Keep hit order by track, then by note, so stacked notes are picked
      // the same way while scrubbing or editing.
      const buildEditFlatNotes = (
        py: number, pps: number, currentTime: number,
        midiMin: number, midiMax: number, transpose: number,
      ) => {
        editFlatNotes = []
        const blackHits: EditFlatNote[] = []
        const { tracks } = storeRef.current
        readRollTracks(tracks)
        const { from: visStart, to: visEnd } = shownTimes({ py, pps, ahead: 0 }, currentTime, lastSizeH)
        if (editDrag?.moved && !editDrag.previewIndices) {
          const preview = new Map<Track, number[]>()
          if (editDrag.selectionSnapshot) {
            const movedNotes = new Set(editDrag.selectionSnapshot.map(entry => entry.note))
            for (const { track, notes } of editTracks) {
              const indices: number[] = []
              notes.forEach((note, index) => { if (movedNotes.has(note.noteRef)) indices.push(index) })
              if (indices.length) preview.set(track, indices)
            }
          } else {
            const source = editTracks.find(entry => entry.track === editDrag?.track)
            const index = source?.notes.findIndex(note => note.noteRef === editDrag?.note) ?? -1
            if (index >= 0) preview.set(editDrag.track, [index])
          }
          editDrag.previewIndices = preview
        }
        for (const { track, trackIndex, notes, until } of editTracks) {
          const style = rollTrackMap.get(trackIndex)
          if (!style || !isOnRoll(style.track, rollHasSolo)) continue
          const first = firstSounding(until, visStart)
          const end = eventCursor(notes, visEnd, false)
          const preview = editDrag?.previewIndices?.get(track)
          const color = style.color
          const append = (index: number) => {
            const indexed = notes[index]
            const note = indexed.noteRef
            // Uncommitted attacks can enter or leave the viewport during a drag.
            const time = preview ? note.time : indexed.time
            if (time > visEnd) return
            const duration = preview ? note.duration : indexed.duration
            if (time + duration < visStart) return
            const midi = (preview ? note.midi : indexed.midi) + transpose
            if (midi < midiMin || midi > midiMax) return
            const key = keyLayoutRef.current[midi - midiMin]
            if (!key) return
            const topY = py - (time + duration - currentTime) * pps
            const botY = py - (time - currentTime) * pps
            const noteH = Math.max(botY - topY, MIN_NOTE_H)
            const layer = isBlackKey(midi) ? blackHits : editFlatNotes
            layer.push({ note, track, key, topY, botY, noteH, trackIndex, color })
          }
          if (preview) for (const i of preview) { if (i >= first) break; append(i) }
          for (let i = first; i < end; i++) append(i)
          if (preview) for (const i of preview) if (i >= Math.max(first, end)) append(i)
        }
        // Reverse hit testing must visit black keys first.
        for (const hit of blackHits) editFlatNotes.push(hit)
      }

      // ── editHitTest — find top-most note under pointer ────────────────────
      const editHitTest = (cx: number, cy: number): EditFlatNote | null => {
        for (let i = editFlatNotes.length - 1; i >= 0; i--) {
          const ef = editFlatNotes[i]
          const { key, topY, botY, noteH } = ef
          const actualBot = topY + noteH
          if (cx >= key.x - 2 && cx < key.x + key.width + 2 &&
              cy >= topY - 2 && cy < actualBot + 2) return ef
        }
        return null
      }

      // ── drawEditOverlay — selection highlights + new-note blink ──────────
      const drawEditOverlay = (
        py: number, pps: number, currentTime: number,
        midiMin: number, midiMax: number, transpose: number,
      ) => {
        editG.clear()
        if (!storeRef.current.noteEditorActive || !NES.editMidi) return

        // Apply the current viewport to the edit index and live drag preview.
        buildEditFlatNotes(py, pps, currentTime, midiMin, midiMax, transpose)

        // Pulsate selected-note border via sine wave — driven purely by wall-clock time,
        // no extra state needed since drawFrame already runs on rAF every frame.
        const pulse = 0.55 + 0.30 * Math.sin(Date.now() / 250)
        // Hard on/off square wave, not a smooth fade — new/unsaved notes need
        // to read as "unsaved" at a glance, distinct from the selection
        // pulse's smooth glow. Replaces the old dashed-border treatment,
        // which wasn't visible enough at small note sizes.
        const blinkOn = Math.floor(Date.now() / 400) % 2 === 0

        for (const ef of editFlatNotes) {
          const { note, key, topY, noteH } = ef
          const isSelected = editSelectedNotes.has(note)
          const isNew      = editNewNotes.has(note)
          const isEdited   = !isNew && NES.editedNotes.has(note)
          const isDragged  = note === editDrag?.note

          // Selected/dragged/edited all pulse the same white outline, with a
          // 3px gap from the note itself (was 1px, flush against the note —
          // hard to see at small note heights). New notes are drawn
          // outline-only here (the base fill loop skips them entirely) so
          // "unsaved" reads as a fully empty note, not just a colored one
          // with a border on top.
          if (isSelected || isDragged || isEdited) {
            editG.roundRect(key.x - 2, topY - 3, key.width + 4, noteH + 6, NOTE_RADIUS)
            editG.stroke({ color: SEL_NOTE_COLOR, width: 2, alpha: pulse })
          }
          if (isNew && blinkOn) {
            editG.roundRect(key.x + 1, topY, Math.max(key.width - 2, 1), noteH, NOTE_RADIUS)
            editG.stroke({ color: SEL_NOTE_COLOR, width: 2.5, alpha: 0.9 })
          }
        }

        // ── Marquee selection rectangle ──────────────────────────────────────
        if (editMarquee) {
          const mx = Math.min(editMarquee.startX, editMarquee.endX)
          const my = Math.min(editMarquee.startY, editMarquee.endY)
          const mw = Math.abs(editMarquee.endX - editMarquee.startX)
          const mh = Math.abs(editMarquee.endY - editMarquee.startY)
          editG.rect(mx, my, mw, mh)
          editG.fill({ color: SEL_MARQUEE_COLOR, alpha: 0.07 })
          editG.rect(mx, my, mw, mh)
          editG.stroke({ color: SEL_MARQUEE_COLOR, width: 1, alpha: 0.45 })
        }

        // ── Lasso paint-select trail ──────────────────────────────────────────
        if (editLasso && editLasso.points.length > 1) {
          editG.moveTo(editLasso.points[0].x, editLasso.points[0].y)
          for (let i = 1; i < editLasso.points.length; i++) {
            editG.lineTo(editLasso.points[i].x, editLasso.points[i].y)
          }
          editG.stroke({ color: SEL_MARQUEE_COLOR, width: 2, alpha: 0.6 })
        }
      }

      // ── Static grid: black key shading + octave dividers ──────────────────
      const updateLayout = (W: number, H: number, view: KeyView, midiMin: number, midiMax: number, drawGuides: boolean, floating: boolean) => {
        // Measure only on invalidation, never on the note attack path.
        const keys = floating ? document.querySelector('[data-keyboard-keys]')?.getBoundingClientRect() : null
        const span = keys?.width || W
        const offset = keys?.width ? keys.left - el.getBoundingClientRect().left : 0
        const key = `${span}/${offset}/${drawGuides}/${H}/${currentLayout().guides}/${view.v0}/${view.vw}/${midiMin}/${midiMax}/${OCTAVE_DIVIDER_COLOR}`
        if (key === lastKeySizeRef.current) return
        lastKeySizeRef.current = key
        grid.clear()
        keyLayoutRef.current = buildKeyLayoutViewPx(span, view, midiMin, midiMax, offset)
        // Leave the shared playfield visible between octave guides.
        if (!drawGuides || !currentLayout().guides) return
        const kl = keyLayoutRef.current
        for (let m = Math.ceil(midiMin / 12) * 12; m <= midiMax; m += 12) {
          const key = kl[m - midiMin]
          if (!key) continue
          grid.rect(Math.round(key.x), 0, 1, H)
          grid.fill({ color: OCTAVE_DIVIDER_COLOR, alpha: 1 })
        }
      }

      // ── Shared resize path — CSS size + device pixel ratio ─────────────────
      // Tracks the CSS width/height/DPR we last resized TO, not Pixi's own
      // app.screen.* — PixiJS's TextureSource.resize() rounds to a whole
      // device pixel and reports back width = roundedPixels / resolution,
      // which at a fractional DPR (Windows scaling at 125%/150%/175%)
      // essentially never matches the raw CSS size exactly. The old code
      // compared against app.screen.* directly, so it looked "resized" on
      // literally every tick and bailed out before ever drawing a note —
      // that's the piano-roll freeze this fixes. Comparing against what WE
      // last asked for instead is an exact match once nothing has actually
      // changed. Also keeps the bar-number overlay and velocity-lane 2D
      // canvases in step: their backing store is sized in real device
      // pixels (`Math.round(cssSize * dpr)`) while their CSS size stays the
      // same, with a matching ctx.setTransform so the existing drawing code
      // keeps working entirely in CSS px — otherwise both look soft at any
      // scaling above 100%. ───────────────────────────────────────────────
      let lastSizeW = -1, lastSizeH = -1, lastSizeDpr = 0

      // Only the edit overlay needs a screen-sized canvas.
      let overlayWidth = 0, overlayHeight = 0, overlayDpr = 0
      const sizeOverlay = (width: number) => {
        const height = width ? lastSizeH : 1
        if (width === overlayWidth && height === overlayHeight && lastSizeDpr === overlayDpr) return
        overlayWidth = width
        overlayHeight = height
        overlayDpr = lastSizeDpr
        overlay.width = Math.max(1, Math.round(width * overlayDpr))
        overlay.height = Math.max(1, Math.round(height * overlayDpr))
        overlay.style.width = width + 'px'
        overlay.style.height = height + 'px'
        overlayCtxRef.current?.setTransform(overlayDpr, 0, 0, overlayDpr, 0, 0)
        overlayPainted = false
      }

      const applyResize = (cw: number, ch: number, dpr: number) => {
        hitEffects.clear()
        layoutDirty = true
        if (!gpu) {
          screenH = ch
          app.renderer.resize(cw, ch, surfaceScale(cw, ch, dpr))
        }
        stamps.resize(dpr)
        lastSizeW = cw; lastSizeH = ch; lastSizeDpr = dpr

        invalidateRoll()
      }

      // ── Live Windows-scaling / DPR change ───────────────────────────────
      // `resolution` is fixed at app.init() time — without this, changing
      // Windows display scaling while Praxiano is already open would leave the
      // roll drawn at the old ratio until something else forces a resize
      // (previously: a restart). A matchMedia resolution query only ever
      // matches once for a given dppx value, so it's re-armed after every
      // fire rather than being a persistent listener. ────────────────────
      const armDprWatch = () => {
        dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
        onDprChangeHandler = onDprChange
        dprQuery.addEventListener('change', onDprChangeHandler, { once: true })
      }
      const onDprChange = () => {
        const cw = el.clientWidth, ch = el.clientHeight
        if (cw > 0 && ch > 0) applyResize(cw, ch, window.devicePixelRatio || 1)
        armDprWatch()
      }
      armDprWatch()

      const rollLayers = [grid, barLines, bars.whiteGlow, bars.blackGlow, bars.white, whiteNotes, bars.black, blackNotes, reviewG, playhead, editG, stamps.layer]
      let lastLine = { visible: false, y: -1, width: -1, height: -1, neon: false }
      let previousEffectsOnly: boolean | undefined
      let background: number | null | undefined
      // ── Main render loop ──────────────────────────────────────────────────
      let measureOrigin = 0, measureUntil = -Infinity
      const drawMeasures = (currentTime: number,
        py: number, pps: number, W: number, H: number, showBarNumbers: boolean, reuse = false) => {
        // ── Bar lines + bar number labels ─────────────────────────────────────
        // Lines stay behind notes. The label atlas is above them.
        // Until an edge enters/leaves the viewport or a bar becomes current,
        // move the two retained layers without touching individual sprites.
        if (reuse && currentTime >= measureOrigin && currentTime < measureUntil) {
          const shift = Math.round((currentTime - measureOrigin) * pps)
          barLines.y = shift
          stamps.moveBars(shift)
          return
        }
        measureOrigin = currentTime
        measureUntil = Infinity
        barLines.y = 0
        stamps.moveBars(0)
        const bStarts = barStartsRef.current
        if (!showBarNumbers || !bStarts.length) { finishDividers(0); stamps.finish(); return }
        let used = 0

        const currentBarIdx = (barOf(currentTime, bStarts) ?? 1) - 1
        measureUntil = bStarts[currentBarIdx + 1] ?? Infinity
        const firstBar = firstSounding(bStarts, currentTime + (py - H - 20) / pps)

        for (let bi = firstBar; bi < bStarts.length; bi++) {
          const barY = py - (bStarts[bi] - currentTime) * pps
          if (barY > H + 20) continue
          const y = Math.round(barY)
          const edge = y < 0 ? -.5 : y <= 1 ? 1.5 : y < H ? H - .5 : H + 17.5
          if (edge > barY) measureUntil = Math.min(measureUntil, currentTime + (edge - barY) / pps)
          if (barY < -20) break
          if (y >= 0 && y < H) {
            let line = dividers[used]
            if (!line) {
              line = new Sprite(Texture.WHITE)
              line.height = 1
              line.alpha = .5
              barLines.addChild(line)
              dividers.push(line)
            }
            line.visible = true
            line.width = W
            line.tint = BARLINE_COLOR
            line.y = y
            used++
          }
          if (y <= 1 || y >= H + 18) continue
          const isCurrent = bi === currentBarIdx
          stamps.draw(String(bi+1), 4, y-18, `bold 11px ${FONT_MONO_STR}`,
            isCurrent ? BAR_PILL_TEXT_DARK_COLOR : HAND_AMBER_HEX_STR,
            isCurrent ? HAND_AMBER_HEX_STR : BAR_PILL_BG_COLOR, isCurrent ? 1 : .8)
        }
        finishDividers(used)
        stamps.finish()
      }

      // Song meshes include a short lookahead. The vertex shader moves them
      // with the same clock as Free Play. Only attacks change instance data.
      type Cue = { pitch: number; time: number; end: number; offset: number; black: boolean
        x: number; width: number; lit: boolean; sounding: boolean; muted: boolean; contact: boolean
        backing?: ParsedNote; dimAlpha: number; playAlpha: number }
      let lastBackingRevision = -1
      const cues: Cue[] = []
      const spareCues: Cue[] = []
      const windowed = new CueWindow<Cue>()
      let cueCount = 0, cachedFrom = Infinity, cachedUntil = -Infinity, overlayTime = NaN
      type SongViewport = {
        py: number; pps: number; W: number; H: number; margin: number
        showBarNumbers: boolean; practiceOn: boolean
      }
      let retained: SongViewport | undefined
      const advanceSong = (view: SongViewport, currentTime: number, hits: ReturnType<typeof drainHitEffects>) => {
        const { py, pps, W, H, margin, practiceOn, showBarNumbers } = view
        waterfall.advance(currentTime)
        let changed = false
        if (storeRef.current.showFrameStats) {
          const { from, to } = shownTimes({ py: py + margin, pps, ahead: 0 }, currentTime, H + 2 * margin)
          visibleNotes = windowed.visible(cues, from, to)
        }
        windowed.advance(cues, currentTime)
        if (practiceOn) for (const hit of hits) {
          if (hit.matchedTime !== undefined) windowed.match(cues, hit.midi, hit.matchedTime)
        }
        // A Wait attack can precede the animated playhead. Activate only its
        // matching cached instance, without rebuilding the visible song.
        if (lastBackingRevision !== accompanimentRevision) {
          lastBackingRevision = accompanimentRevision
          for (const source of soundingAccompaniment) {
            for (let i = eventCursor(cues, source.time); i < cues.length && cues[i].time === source.time; i++) {
              if (cues[i].backing === source) windowed.active.add(cues[i])
            }
          }
        }
        const guide = practiceOn && guideAudio(usePractice.getState()) && storeRef.current.playbackState === 'playing'
        for (const cue of windowed.active) {
          const touching = cue.time <= currentTime && currentTime < cue.end
          const sounding = cue.backing
            ? soundingAccompaniment.has(cue.backing) || (guide && touching && !cue.muted)
            : cue.lit && (practiceOn
            ? matchedAttacks.current.get(cue.pitch) === cue.time
            : touching && !cue.muted && storeRef.current.playbackState === 'playing')
          if (cue.sounding !== sounding) {
            cue.sounding = sounding
            if (cue.backing) waterfall.setAccompaniment(cue.black, cue.offset, sounding, cue.dimAlpha, cue.playAlpha)
            else waterfall.setSounding(cue.black, cue.offset, sounding)
            changed = true
          }
          if (touching && cue.contact) contacts.touch(cue.pitch, cue.time, cue.x, py, cue.width)
        }
        if (changed) waterfall.end()
        if (overlayTime !== currentTime) {
          overlayTime = currentTime
          const shift = (currentTime - cachedFrom) * pps
          stamps.scroll(shift)
          if (scene.mask) reviewG.y = shift
          drawMeasures(currentTime, py, pps, W, H, showBarNumbers, true)
        }
      }
      const drawFrame = (now: number, rebuild: boolean, layoutMeasured: boolean) => {
        const feedbackOnly = effectsOnlyRef.current
        contacts.beginFrame()
        if (feedbackOnly !== previousEffectsOnly) {
          contacts.clear()
          previousEffectsOnly = feedbackOnly
          // Keep one Pixi renderer through song loads and score/roll swaps.
          // In score and empty views its transparent canvas is an overlay.
          if (feedbackOnly && gpu && scene.mask) {
            scene.mask = null
            clip.visible = false
          }
          for (const layer of rollLayers) layer.visible = !feedbackOnly
          if (feedbackOnly) sizeOverlay(0)
          overlay.style.visibility = feedbackOnly ? 'hidden' : 'visible'
          velCanvas.style.visibility = overlay.style.visibility
          hitEffects.clear()
        }

        const reverse = liveView.current
        const currentTime = reverse ? pianoClock.live(now) : pianoClock.display(storeRef.current.currentTime)
        const hits = drainHitEffects()
        // The viewport is valid for the same interval as the uploaded batch.
        // Hits still go through placement and matching before advancing cues.
        if (!rebuild && retained && !reverse && !feedbackOnly && !hits.length &&
            currentTime >= overlayTime && currentTime < cachedUntil) {
          loopPainter.current?.(currentTime, retained.py, retained.pps, retained.H)
          return advanceSong(retained, currentTime, hits)
        }
        const { midi, tracks, detectedKey, zoomLevel, appTheme, keyboardSize, keyboardOctave, keyboardMode, keyView: kv, keyViewLo: kvLo, keyViewHi: kvHi, showBarNumbers, barStarts: storeBars, noteEditorActive, keyboardTopY, hitEffectsEnabled, hitEffectPattern, hitEffectBloomThreshold, hitEffectBloomIntensity, hitEffectBloomSpread, hitEffectColor } = storeRef.current
        // Pixi's RGB setter also resets alpha. Clear the whole shared
        // surface to transparent black so the DOM keys below remain visible.
        const floor = feedbackOnly || keyboard ? null : appTheme === 'warm' ? CANVAS_BG_WARM_COLOR : CANVAS_BG_COLOR
        if (background !== floor) {
          app.renderer.background.color = floor ?? 0
          app.renderer.background.alpha = floor === null ? 0 : 1
          background = floor
        }
        const transpose   = (detectedKey as any)?.transpose ?? 0
        const playbarVisible = playbarOn(storeRef.current)   // practice mode may decide it for itself
        // Docked notes and keys share a view, including during range changes.
        const { view: keyView, lo: keyViewLo, hi: keyViewHi } = rollView(kv, kvLo, kvHi, noteEditorActive && !computerPianoRange() && keyboardMode === 'floating')
        const W = lastSizeW, H = lastSizeH
        if (rebuild && !playbarVisible && keyboardTopY !== null && !layoutMeasured) rollTop = el.getBoundingClientRect().top
        const { py, pps } = rollGeometry(H, zoomLevel, reverse ? H : hitLineY(H, rollTop, playbarVisible, keyboardTopY, storeRef.current.playbarDistance))
        loopPainter.current?.(currentTime, py, pps, H)
        const midiMin = keyViewLo, midiMax = keyViewHi
        const totalKeys   = midiMax - midiMin + 1
        // portable keyboards: notes past the edges move onto them by octaves,
        // fainter (never in the Note Editor, where a note must sit on its own key)
        const rangeCue = noteEditorActive ? null : useRangeCue.getState().cue
        const cueOffset = (rangeCue?.octave ?? 0) * 12
        const fold = noteEditorActive ? null : displayFoldRange({ keyboardSize, keyboardOctave })

        if (rebuild) updateLayout(W, H, keyView, midiMin, midiMax, !feedbackOnly, !noteEditorActive && keyboardMode === 'floating')

        // ── Note-hit visual effects (Phase 2) — spawn from the same trigger as
        // the key glow (drained queue, see utils/hitEffectQueue.ts), positioned
        // at the hit note's key X and the CURRENT hit line's Y (playbar or
        // keyboard-derived, per Phase 1 above) — so the effect always lands
        // exactly where the glow itself is. Skipped entirely when the setting
        // is off. Always drain so suppressed hits cannot replay later.
        const styled = hitEffectsEnabled && !noteEditorActive
        const neon = styled && (hitEffectPattern === 'neonGlow' || hitEffectPattern === 'neonMist')
        // The Free Play pass owns the same note meshes. Do not empty and
        // reattach them on every strike before the trails are submitted.
        const mode = currentMode()
        const practiceOn = mode.feedback === 'matched'
        const cacheable = !!gpu && !!midi && !feedbackOnly && !noteEditorActive
        const reuse = cacheable && !!retained && !rebuild && currentTime >= overlayTime && currentTime < cachedUntil
        const lookahead = cacheable ? Math.min(2, H / pps * .5) : 0
        visibleNotes = 0
        if (!reuse) {
          cachedFrom = overlayTime = currentTime
          cachedUntil = currentTime + lookahead
          cueCount = 0
          if (!reverse || rebuild) {
            waterfall.begin(W, screenH, app.renderer.resolution, currentTime, pps, py, neon, budget.profile.glow, reverse)
            if (reverse) timeline.configure({ h: H, speed: pps, layout: keyLayoutRef.current,
              lo: midiMin, keyView, fold, hitEffectsEnabled: styled })
          }
        }
        const margin = styled && budget.profile.glow !== 0 ? heldHalo[0].pad : 0
        const cinematic = budget.profile.bloom && neon && hitEffectPattern === 'neonMist' && hitEffectBloomIntensity >= 2 && hitEffectBloomSpread >= 6
        const mist = styled && (hitEffectPattern === 'mist' || hitEffectPattern === 'neonMist')
        if (rebuild && (neon || mist) && (!midi || (!feedbackOnly && playbarVisible))) {
          const tint = hitEffectColor ? parseInt(hitEffectColor.replace('#', ''), 16) : null
          strikeLight.show(W, midi ? py : H, waterfallColor(tint ?? (midi ? HAND_LH_COLOR : WHITE_KEY_BLUE)),
            waterfallColor(tint ?? (midi ? HAND_RH_COLOR : 0x9872ff)), neon, mist)
        } else if (rebuild) strikeLight.hide()
        if (rebuild && hitEffectsEnabled) {
          hitEffects.setBloomParams({ threshold: hitEffectBloomThreshold, intensity: hitEffectBloomIntensity, spread: hitEffectBloomSpread })
        }
        if (hitEffectsEnabled && hits.length) {
          // hitEffectColor overrides the particle color only — leaves the queued
          // per-track color (and the key glow, a separate render path) untouched.
          const overrideHex = hitEffectColor ? parseInt(hitEffectColor.replace('#', ''), 16) : null
          for (const hit of hits) {
            if (hit.matchedTime !== undefined && useLiveKeys.getState().midiHeldKeys.has(hit.midi))
              matchedAttacks.current.set(hit.midi, hit.matchedTime)
            const hm = fold && (hit.midi < fold.min || hit.midi > fold.max) ? foldIntoRange(hit.midi, fold.min, fold.max) : hit.midi
            const idx = hm - midiMin
            if (idx < 0 || idx >= totalKeys) continue
            const key = keyLayoutRef.current[idx]
            if (!key) continue
            const source = parseInt(hit.color.replace('#', ''), 16)
            const effectColor = overrideHex !== null ? waterfallColor(overrideHex)
              : reverse ? livePalette(hm, keyView).halo
              : notePalette(source, isBlackKey(hm))?.halo ?? waterfallColor(source)
            const live = useLiveKeys.getState().midiHeldKeys.has(hit.midi)
            if ((!midi || !feedbackOnly) && (live || (hit.matchedTime === undefined && storeRef.current.activeKeys.has(hit.midi)))) {
              contacts.start(hm, hit.midi, live, hit.matchedTime, effectColor, now, hit.velocity)
            }
            if (cinematic) hitEffects.spawn('particleBurst', key.x + key.width / 2, midi ? py : H, effectColor, now, key.width, false, hit.velocity)
            hitEffects.spawn(hitEffectPattern, key.x + key.width / 2, midi ? py : H, effectColor, now, key.width, false, hit.velocity)
          }
        }

        // A rising Free Play trail stays anchored to the keys until release.
        if (reverse && hitEffectsEnabled) {
          for (const pitch of useLiveKeys.getState().midiHeldKeys) {
            const shown = fold ? foldIntoRange(pitch, fold.min, fold.max) : pitch
            const key = keyLayoutRef.current[shown - midiMin]
            if (key) contacts.touch(shown, undefined, key.x + key.width / 2, H, key.width)
          }
        }
        if (reuse && retained) return advanceSong(retained, currentTime, hits)
        retained = cacheable ? { py, pps, W, H, margin, showBarNumbers, practiceOn } : undefined
        const { from: visStart, to: visEnd } = shownTimes({ py: py + margin, pps, ahead: 0 }, currentTime, H + 2 * margin)
        if (feedbackOnly) {
          if (fallbackBars && rebuild) {
            for (const layer of [fallbackBars.whiteGlow, fallbackBars.blackGlow, fallbackBars.white, fallbackBars.black])
              layer.visible = reverse
          }
          if (!reverse) waterfall.end()
          return
        }

        // ── Edit mode enter/exit — create or destroy NES.editMidi ────────────
        if (noteEditorActive && !prevNoteEditorActive) {
          const rawBuffer = (midi as any)?._unmovedRaw ?? (midi as any)?._raw   // never the practice-only moved notes (practice/handsApart.ts)
          if (rawBuffer && !NES.editMidi) {
            NES.editMidi = midiToEditableCopy(rawBuffer)
            copyHandTagsOntoEditBuffer(midi, NES.editMidi)
          }
          NES.needsFlatRebuild = true
          // Prime GM channel programs via a silent SMF player so notes preview
          // on the correct instrument before the user presses Play for the first time.
          ;(window as any).__praxianoWarmupEditChannels?.()
        }
        if (!noteEditorActive && prevNoteEditorActive) {
          NES.editMidi = null
          editTracks = []
          editFlatNotes = []
          velocityRange = null
          lastMidiRef.current = null   // force rebuild from ParsedMidi on exit
          app.canvas.style.cursor = 'default'
        }
        prevNoteEditorActive = noteEditorActive

        // ── After edit commands: rebuild flatNotesRef from NES.editMidi ──────
        if (noteEditorActive && NES.needsFlatRebuild) {
          NES.needsFlatRebuild = false
          if (editDrag) editDrag.previewIndices = undefined
          editTracks = []
          if (NES.editMidi) {
            const flat: FlatNote[] = []
            const homogeneous = new Set<number>()
            for (const track of NES.editMidi.tracks) {
              const trackIndex = (track as Track & { index?: number }).index
              if (trackIndex === undefined || !track.notes.length) continue
              const notes: IndexedEditNote[] = []
              let allSameHand: Hand | null | undefined
              for (const note of track.notes as (ToneNote & { hand?: Hand })[]) {
                const time = note.time
                const duration = NES.editMidi.header.ticksToSeconds(note.ticks + note.durationTicks) - time
                const indexed = { midi: note.midi, time, duration, trackIndex, hand: note.hand, noteRef: note }
                notes.push(indexed)
                flat.push(indexed)
                if (allSameHand === null) continue
                if (!note.hand) { allSameHand = null; continue }
                if (allSameHand === undefined) allSameHand = note.hand
                else if (allSameHand !== note.hand) allSameHand = null
              }
              if (allSameHand) homogeneous.add(trackIndex)
              editTracks.push({ track, trackIndex, notes, until: soundsUntil(notes) })
            }
            flat.sort((a, b) => a.time - b.time)
            flatNotesRef.current = flat
            soundsUntilRef.current = soundsUntil(flat)
            homogeneousHandTracksRef.current = homogeneous
          } else {
            lastMidiRef.current = null   // fallback: let the normal path rebuild
          }
        }

        if (playbarVisible !== lastLine.visible || py !== lastLine.y || W !== lastLine.width ||
            H !== lastLine.height || neon !== lastLine.neon) {
          lastLine = { visible: playbarVisible, y: py, width: W, height: H, neon }
          playhead.clear()
          if (playbarVisible) {
            playhead.rect(0, Math.min(py, H - 2), W + 1, 2)
            playhead.fill({ color: PLAYHEAD_COLOR, alpha: neon ? 0.46 : 0.72 })
          }
        }

        whiteNotes.clear()
        blackNotes.clear()
        reviewG.clear()
        reviewG.y = 0

        const labels = noteEditorActive ? 'none' : currentLayout().labels
        const showFingers = noteEditorActive ? NES.showFingersRef.current : labels !== 'none'
        stamps.begin(W, H, screenH > H)
        sizeOverlay(noteEditorActive && NES.showNoteNamesRef.current ? W : 0)
        const ctx = overlayCtxRef.current
        if (ctx && overlayPainted) ctx.clearRect(0, 0, overlayWidth, overlayHeight)
        overlayPainted = false

        if (!midi) { finishDividers(0); stamps.finish(); waterfall.end(); editG.clear(); return }

        // ── Rebuild flat note array once per MIDI file load (or after edit) ──
        // Skipped entirely while actively editing — the edit-mode rebuild
        // above already owns flatNotesRef then, built from NES.editMidi
        // (which carries in-progress edits the store's midi doesn't have
        // yet). Without this guard, a Save & Reload mid-session replaces
        // the store's midi object, which flips this condition true and
        // silently overwrites the correct just-edited colors with whatever
        // the freshly reloaded file's own tags say — even one frame of that
        // is visible as edits "reverting" right after save. lastMidiRef is
        // reset to null on edit-mode exit (see above), so this still
        // rebuilds fresh the moment editing actually ends. ────────────────
        if (midi !== lastMidiRef.current && !noteEditorActive) {
          lastMidiRef.current = midi
          const flat: FlatNote[] = []
          const homogeneous = new Set<number>()
          for (const track of midi.tracks) {
            let allSameHand: Hand | null | undefined = undefined
            for (const note of track.notes) {
              flat.push({ midi: note.midi, time: note.time, duration: note.duration, trackIndex: track.index, hand: note.hand, src: note })
              if (allSameHand === null) continue
              if (!note.hand) { allSameHand = null; continue }
              if (allSameHand === undefined) allSameHand = note.hand
              else if (allSameHand !== note.hand) allSameHand = null
            }
            if (track.notes.length > 0 && allSameHand) homogeneous.add(track.index)
          }
          flat.sort((a, b) => a.time - b.time)
          flatNotesRef.current = flat
          soundsUntilRef.current = soundsUntil(flat)
          homogeneousHandTracksRef.current = homogeneous
        }

        barStartsRef.current = storeBars

        readRollTracks(tracks)
        // the tracks whose notes show their hands (the piano you'd play)
        const handTracks = handColouredTracks(midi, tracks)

        const flat     = flatNotesRef.current
        const startIdx = firstSounding(soundsUntilRef.current, visStart)
        // practice mode, one hand: the other hand's track plays along, drawn faded
        const guide = practiceOn && guideAudio(usePractice.getState()) && storeRef.current.playbackState === 'playing'
        const autoLeft = practiceOn && automaticLeftOn()
        const practisedHand = practiceOn ? practisedHandOf() : 'B'
        const computer = useComputerPiano.getState()
        const {noteNaming, accidentals, sargam} = storeRef.current
        const names = labels === 'notes' ? { sa: resolveSa(sargam.sa, detectedKey), script: sargam.script } : null
        const hintsOn = useStore.getState().fingerHints
        for (let i = startIdx; i < flat.length; i++) {
          const note = flat[i]
          if (note.time > visEnd + lookahead) break
          if (note.time + note.duration < visStart) continue

          const style = rollTrackMap.get(note.trackIndex)
          const ts = style?.track
          // a band keyboard shown for its harmony (practice mode's band panel): faded, its own colour
          const bandKeys = practiceOn && !!ts?.practiceOnRoll && !ts.practicePart
          if (ts && !bandKeys && !isOnRoll(ts, rollHasSolo)) continue   // what's on the roll: eye, mute and solo — mute kept on with Muted tracks stay on the roll (trackShown.ts)

          const written = note.midi + transpose
          const leftBacking = autoLeft && ts?.practicePart && ts.practiceHand === 'L'
          const project = rangeCue && (rangeCue.lanes || rangeCue.mode === 'accompany' || leftBacking)
          let shownMidi = project && rangeCue ? octaveLane(written, note.time, rangeCue) : written
          const inactiveOctave = shownMidi !== written
          let folded = false
          if (fold && (shownMidi < fold.min || shownMidi > fold.max)) {
            shownMidi = foldIntoRange(shownMidi, fold.min, fold.max)
            folded = true
          }
          const idx = shownMidi - midiMin
          if (idx < 0 || idx >= totalKeys) continue
          const key = keyLayoutRef.current[idx]
          if (!key) continue

          const isSplitTrack = homogeneousHandTracksRef.current.has(note.trackIndex)
          const trackColorNum = style?.color ?? 0xe8a027
          // The piano you'd play shows its hands, by itself (handColouredTracks.ts);
          // the Note Editor's own Reassign-hands toggle only ADDS to that (hand
          // colours on the track being edited, and Assign LH/RH). ───────
          const handColoringOn = handTracks.has(note.trackIndex) || (noteEditorActive && NES.reassignHandsMode)
          const shownHand = displayHand(note, isSplitTrack, handColoringOn, practiceOn ? ts : undefined)
          const sourceColor = shownHand === 'L' ? HAND_LH_COLOR : shownHand === 'R' ? HAND_RH_COLOR : trackColorNum
          const black = isBlackKey(shownMidi)
          const palette = noteEditorActive ? undefined : notePalette(sourceColor, black)
          const color = noteEditorActive ? sourceColor : palette?.body ?? waterfallColor(sourceColor)
          const topY   = py - (note.time + note.duration - currentTime) * pps
          const botY   = py - (note.time - currentTime) * pps
          const noteH  = Math.max(botY - topY, MIN_NOTE_H)

          // New, not-yet-saved notes get no fill here — the edit overlay
          // draws them outline-only instead, so "unsaved" reads at a
          // glance without needing to check color/blink state too.
          if (noteEditorActive && note.noteRef && NES.newNotes.has(note.noteRef)) continue

          const notes = black ? blackNotes : whiteNotes
          const drawW = noteEditorActive ? Math.max(key.width - 2, 1) : barWidth(key.width)
          const barX = key.x + (key.width - drawW) / 2
          const otherHand = practisedHand !== 'B' && !!ts?.practiceHand && ts.practiceHand !== practisedHand
          const lit = styled && !inactiveOctave && !folded && !otherHand && !leftBacking && !bandKeys
          const backing = styled && practiceOn && !bandKeys && (leftBacking || inactiveOctave || otherHand) ? note.src : undefined
          const sounding = backing
            ? soundingAccompaniment.has(backing) || (guide && !ts?.muted && note.time <= currentTime && currentTime < note.time + note.duration)
            : lit && (practiceOn
            ? matchedAttacks.current.get(shownMidi) === note.time
            : storeRef.current.playbackState === 'playing' && !ts?.muted &&
              note.time <= currentTime && currentTime < note.time + note.duration)
          // Follow the visible playhead, which can trail the logical Wait cue.
          const contact = !backing && !inactiveOctave && styled && playbarVisible && !otherHand && !bandKeys
          if (contact && topY < py && botY >= py) {
            contacts.touch(shownMidi, note.time, key.x + key.width / 2, py, key.width)
          }
          const radius = noteEditorActive ? Math.min(NOTE_RADIUS, drawW / 2, noteH / 2) : gpu ? 0 : barRadius(drawW, noteH)
          const halo = palette?.halo ?? color
          if (storeRef.current.showFrameStats && note.time <= visEnd) visibleNotes++
          const alpha = (inactiveOctave ? 0.26 : folded ? 0.4 : lit ? 1 : 0.9) * (otherHand ? 0.35 : 1) * (bandKeys ? 0.4 : 1)
          if (noteEditorActive) {
            notes.roundRect(barX, topY, drawW, noteH, radius)
            notes.fill({ color, alpha })
          } else {
            const hand = drawW >= 5 && noteH >= 6 ? shownHand : undefined
            const playAlpha = leftBacking && !inactiveOctave && !folded ? 1 : .72
            const offset = waterfall.draw(key, black, note.time, note.duration, color, halo, sounding, lit, backing && sounding ? playAlpha : alpha, hand)
            if (cacheable) {
              const cue = cues[cueCount++] ??= spareCues.pop() ?? {} as Cue
              cue.pitch = shownMidi
              cue.time = note.time
              cue.offset = offset
              cue.black = black
              cue.x = key.x + key.width / 2
              cue.width = key.width
              cue.end = note.time + note.duration
              cue.backing = backing
              cue.dimAlpha = alpha
              cue.playAlpha = playAlpha
              cue.lit = lit
              cue.sounding = sounding
              cue.muted = !!ts?.muted
              cue.contact = contact
            }
          }

          if (noteEditorActive) {
            notes.rect(barX, topY, drawW, 2)
            notes.fill({ color: NOTE_HIGHLIGHT_COLOR, alpha: 0.18 })
          }

          // A small left/right hand cue leaves the gradient uninterrupted on long notes.
          if ((!gpu || noteEditorActive) && shownHand && drawW >= 5 && noteH >= 6) {
            const inset = Math.min(radius, (drawW - 1) / 2, (noteH - 2) / 2)
            const edgeX = shownHand === 'L' ? barX + 1 : barX + drawW - 3
            const cueHeight = Math.min(4, noteH - 2 * inset)
            if (cueHeight >= 2) {
              notes.roundRect(edgeX, botY - inset - cueHeight, 2, cueHeight, 1)
              notes.fill({ color: 0xffffff, alpha: 0.55 * alpha })
            }
          }
          if (inactiveOctave || !showFingers || (!noteEditorActive && (otherHand || bandKeys || drawW < 9 || noteH < 13))) continue
          const finger = (note.noteRef as any)?.finger ?? note.src?.finger
          const hint = !finger && hintsOn ? ((note.noteRef as any)?.fingerHint ?? (note.src as any)?.fingerHint) : undefined
          const label = labels === 'computer' ? (computer.enabled ? computerPianoLabel(shownMidi - cueOffset, computer.octave) : undefined)
            : names ? noteLabelText(shownMidi, noteNaming === 'hidden' ? 'english' : noteNaming, accidentals, names)
            : finger ?? hint
          if (!label || (!noteEditorActive && String(label).length * 6 + 2 > drawW)) continue
          const suggested = labels !== 'computer' && !names && !finger
          const x = barX + drawW / 2, y = botY - Math.min(8, noteH / 2)
          const font = suggested ? `italic 10px ${FONT_MONO_STR}` : `bold 10px ${FONT_MONO_STR}`
          const ink = suggested ? HAND_AMBER_HEX_STR : '#ffffff'
          if (y <= H + 12 && y + lookahead * pps >= -12) stamps.draw(String(label), x, y, font, ink)
        }

        waterfall.end()
        while (cues.length > cueCount && spareCues.length < 1024) spareCues.push(cues.pop()!)
        cues.length = cueCount
        windowed.reset(cues, currentTime)

        // ── Practice review (stage 5): how each note went, on the music itself.
        // The passage under review stands out (the rest dimmed); each note gets
        // a mark of its own shape: ● on time, ○ early or late (a line to
        // where the note is), × missed (its outline), ◆ an extra key. ───────
        const rv = useReview.getState()
        if (gpu && rv.open !== !!scene.mask) {
          scene.mask = rv.open ? clip : null
          clip.visible = rv.open
        }
        if (rv.open && !noteEditorActive) {
          const yOf = (t: number) => py - (t - currentTime) * pps
          const pStart = storeBars[rv.from - 1] ?? 0
          const pEnd = rv.to < storeBars.length ? storeBars[rv.to] : midi.duration
          const yTop = yOf(pEnd), yBot = yOf(pStart)
          // Retain the overlay for the same forward travel as the GPU notes.
          // The scene mask clips the extra shading until it scrolls into view.
          const travel = lookahead * pps
          if (yTop + travel > 0) { reviewG.rect(0, -travel, W, yTop + travel); reviewG.fill({ color: 0x000000, alpha: 0.5 }) }
          if (yBot < H) { reviewG.rect(0, yBot, W, H - yBot); reviewG.fill({ color: 0x000000, alpha: 0.5 }) }
          visitReviewMarks(visStart - 0.5, visEnd + lookahead + 0.5, m => {
            let km = m.midi
            if (fold && (km < fold.min || km > fold.max)) km = foldIntoRange(km, fold.min, fold.max)
            const key = keyLayoutRef.current[km - midiMin]
            if (!key) return
            const cx = key.x + key.width / 2
            const r = Math.max(3, Math.min(6, key.width / 2))
            const y = yOf(m.t)
            if (m.kind === 'fine') {
              reviewG.circle(cx, y, r); reviewG.fill({ color: markColors.fine })
              reviewG.circle(cx, y, r); reviewG.stroke({ width: 1, color: 0x101010, alpha: 0.8 })
            } else if (m.kind === 'early' || m.kind === 'late') {
              const ye = yOf(m.exp)
              reviewG.moveTo(cx, ye); reviewG.lineTo(cx, y); reviewG.stroke({ width: 2, color: markColors[m.kind] })
              reviewG.circle(cx, y, r); reviewG.fill({ color: 0x101010, alpha: 0.6 })
              reviewG.circle(cx, y, r); reviewG.stroke({ width: 2, color: markColors[m.kind] })
            } else if (m.kind === 'missed') {
              const top = yOf(m.exp + m.dur)
              reviewG.rect(key.x + 1, top, Math.max(key.width - 2, 1), Math.max(y - top, 2)); reviewG.stroke({ width: 1.5, color: markColors.missed, alpha: 0.9 })
              reviewG.moveTo(cx - r, y - r); reviewG.lineTo(cx + r, y + r); reviewG.moveTo(cx + r, y - r); reviewG.lineTo(cx - r, y + r)
              reviewG.stroke({ width: 2, color: markColors.missed })
            } else {
              const d = r + 1
              reviewG.moveTo(cx, y - d); reviewG.lineTo(cx + d, y); reviewG.lineTo(cx, y + d); reviewG.lineTo(cx - d, y); reviewG.closePath()
              reviewG.fill({ color: markColors.extra })
            }
          })
        }

        // ── Edit overlay (drawn after notes so it renders on top) ─────────────
        drawEditOverlay(py, pps, currentTime, midiMin, midiMax, transpose)

        // ── Note names in edit mode (Canvas2D over the PixiJS canvas) ───────
        if (noteEditorActive && NES.showNoteNamesRef.current && ctx) {
          overlayPainted = true
          const { noteNaming, accidentals, sargam, detectedKey } = storeRef.current
          const sg = { sa: resolveSa(sargam.sa, detectedKey), script: sargam.script }
          ctx.save()
          // the same look as the finger numbers: white with a dark edge (21. 12., the user)
          ctx.font = `bold 10px ${FONT_MONO_STR}`
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.fillStyle = '#ffffff'
          for (const ef of editFlatNotes) {
            if (ef.noteH < 14) continue
            const label = noteLabelText(ef.note.midi, noteNaming, accidentals, sg)
            if (!label) continue
            const x = ef.key.x + ef.key.width / 2, y = ef.topY + ef.noteH / 2
            ctx.strokeText(label, x, y); ctx.fillText(label, x, y)
          }
          ctx.restore()
        }

        drawMeasures(currentTime, py, pps, W, H, showBarNumbers)
      }

      // ── Edit pointer handlers ─────────────────────────────────────────────
      // Checked via storeRef.current.noteEditorActive — only active in edit mode.

      const toCanvas = (clientX: number, clientY: number) => {
        const r = app.canvas.getBoundingClientRect()
        return { cx: clientX - r.left, cy: clientY - r.top }
      }

      const getViewParams = () => {
        const { noteEditorActive, currentTime, zoomLevel, keyboardMode, keyView: kv, keyViewLo: kvLo, keyViewHi: kvHi, detectedKey } = storeRef.current
        const { lo: keyViewLo, hi: keyViewHi } = rollView(kv, kvLo, kvHi, noteEditorActive && !computerPianoRange() && keyboardMode === 'floating')
        const H = lastSizeH
        // the same hit line the notes are drawn at, so a click lands on the note under it
        const pbOn = playbarOn(storeRef.current)
        const { py, pps } = rollGeometry(H, zoomLevel, hitLineY(H, pbOn ? 0 : el.getBoundingClientRect().top, pbOn, storeRef.current.keyboardTopY, storeRef.current.playbarDistance))
        const midiMin = keyViewLo, midiMax = keyViewHi
        const transpose = (detectedKey as any)?.transpose ?? 0
        return { currentTime: pianoClock.display(currentTime), py, pps, midiMin, midiMax, transpose }
      }

      // ── getNoteColorHex — same rule the notes-fill loop below uses (and
      // resolveHandAwareColor's contract), so the click-preview key-light on
      // the DOM Keyboard matches the note's actual on-screen piano-roll
      // color instead of always defaulting to amber. ───────────────────────
      const getNoteColorHex = (note: any, trackIndex: number): string => {
        const { tracks: stTracks, noteEditorActive: neActive, midi: md } = storeRef.current
        const ts = stTracks.find((t: any) => t.index === trackIndex)
        const trackColorHex = ts?.color ?? '#e8a027'
        const isSplitTrack   = homogeneousHandTracksRef.current.has(trackIndex)
        const handColoringOn = handColouredTracks(md, stTracks).has(trackIndex) || (neActive && NES.reassignHandsMode)
        return handCss(displayHand(note, isSplitTrack, handColoringOn,
          currentMode().handGuide ? ts : undefined), trackColorHex)
      }

      // ── updateHoverState — cursor + hint text, tool-isolated ──────────────
      // Each tool owns exactly one cursor/behavior story: 'select' resizes/
      // moves notes and grabs+pans empty space; 'pen' only adds/marks notes
      // for delete; 'marquee'/'lasso' only select. No tool reads another
      // tool's affordance (e.g. Pen no longer drag-selects).
      const updateHoverState = (cx: number, cy: number, ef: EditFlatNote | null, clientX?: number, clientY?: number) => {
        if (!storeRef.current.noteEditorActive) { app.canvas.style.cursor = 'default'; setEditTooltip(null); return }
        const tool = NES.activeTool
        let hint: string

        if (ef) {
          if (tool === 'select') {
            const canResize = ef.noteH >= RESIZE_ZONE_PX * 2
            const atEnd   = canResize && cy <= ef.topY + RESIZE_ZONE_PX
            const atStart = canResize && cy >= ef.topY + ef.noteH - RESIZE_ZONE_PX
            if (atEnd || atStart) {
              app.canvas.style.cursor = 'ns-resize'
              hint = t`Drag to resize`
              setEditTooltip(null)
            } else {
              app.canvas.style.cursor = 'move'
              hint = t`Drag to move · Shift+click to add to selection`
              if (NES.showNoteNamesRef.current && ef.noteH < 14 && clientX !== undefined && clientY !== undefined) {
                const { noteNaming, accidentals, sargam, detectedKey } = storeRef.current
                const naming = noteNaming === 'hidden' ? 'english' : noteNaming
                const label  = noteLabelText(ef.note.midi, naming, accidentals, { sa: resolveSa(sargam.sa, detectedKey), script: sargam.script })
                setEditTooltip({ x: clientX, y: clientY, label })
              } else {
                setEditTooltip(null)
              }
            }
          } else if (tool === 'pen') {
            app.canvas.style.cursor = PENCIL_CURSOR
            hint = t`Click to mark for delete · Right-click for options`
            setEditTooltip(null)
          } else {
            app.canvas.style.cursor = 'crosshair'
            hint = t`Click to select · Right-click for options`
            setEditTooltip(null)
          }
        } else {
          if (tool === 'select') {
            app.canvas.style.cursor = 'grab'
            hint = t`Drag to pan · Shift+wheel to scrub finely`
          } else if (tool === 'pen') {
            app.canvas.style.cursor = PENCIL_CURSOR
            hint = 'Alt+click to add a note'
          } else if (tool === 'marquee') {
            app.canvas.style.cursor = 'crosshair'
            hint = t`Drag to select a cluster`
          } else {
            app.canvas.style.cursor = 'crosshair'
            hint = t`Drag through notes to select them`
          }
          setEditTooltip(null)
        }
        if (NES.hoverHint !== hint) {
          NES.hoverHint = hint
          NES.onHintChange?.()
        }
      }

      // ── updateMarqueeSelection ────────────────────────────────────────────
      const updateMarqueeSelection = () => {
        if (!editMarquee) return
        const x1 = Math.min(editMarquee.startX, editMarquee.endX)
        const x2 = Math.max(editMarquee.startX, editMarquee.endX)
        const y1 = Math.min(editMarquee.startY, editMarquee.endY)
        const y2 = Math.max(editMarquee.startY, editMarquee.endY)
        if (!editMarquee.additive) editSelectedNotes.clear()
        for (const ef of editFlatNotes) {
          const { note, key, topY, noteH } = ef
          const botY = topY + noteH
          if (key.x + key.width > x1 && key.x < x2 && botY > y1 && topY < y2) {
            editSelectedNotes.add(note)
          }
        }
      }

      // ── updateLassoSelection — paint-select: a note is added the instant
      // the latest path segment crosses its rect, not on release, and never
      // removed by a later segment missing it (unlike marquee, which
      // recomputes from scratch every move). Only the newest segment is
      // tested each call — already-tested segments can't un-select anything. ──
      const updateLassoSelection = (fromX: number, fromY: number, toX: number, toY: number) => {
        if (!editLasso) return
        const segMinX = Math.min(fromX, toX), segMaxX = Math.max(fromX, toX)
        const segMinY = Math.min(fromY, toY), segMaxY = Math.max(fromY, toY)
        for (const ef of editFlatNotes) {
          if (editSelectedNotes.has(ef.note)) continue
          const { key, topY, noteH } = ef
          const botY = topY + noteH
          if (key.x + key.width > segMinX - 2 && key.x < segMaxX + 2 && botY > segMinY - 2 && topY < segMaxY + 2) {
            editSelectedNotes.add(ef.note)
          }
        }
      }

      // ── getTrackChannel — MIDI channel for a parsedTrack.index, for audio preview ──
      const getTrackChannel = (parsedIdx: number): number | undefined => {
        const parsedMidi = storeRef.current.midi as any
        return parsedMidi?.tracks?.find((t: any) => t.index === parsedIdx)?.channel
      }

      // ── selectedByTrack — the selected notes grouped by their edit track.
      // Read from the tracks, not editFlatNotes: that one holds only what's on
      // screen, so notes selected before scrolling on were left out. Tracks not
      // shown on the roll stay untouched. ───────────────────────────────────
      const selectedByTrack = (): Map<Track, ToneNote[]> => {
        const byTrack = new Map<Track, ToneNote[]>()
        const { tracks } = storeRef.current
        const hasSolo = tracks.some(t => t.solo)
        for (const track of NES.editMidi?.tracks ?? []) {
          const ts = tracks.find(t => t.index === (track as any).index)
          if (!ts || !isOnRoll(ts, hasSolo)) continue
          const notes = track.notes.filter(n => editSelectedNotes.has(n))
          if (notes.length > 0) byTrack.set(track, notes)
        }
        return byTrack
      }

      // ── deleteSelectedNotes — shared by Delete key and context menu ───────
      const deleteSelectedNotes = () => {
        if (editSelectedNotes.size === 0) return
        const notesToDel = [...editSelectedNotes]
        const byTrack = selectedByTrack()
        for (const [t, ns] of byTrack) {
          const cmd = cmdRemoveNotes(t, ns)
          cmd.apply()
          NES.history.push(cmd)
        }
        for (const n of notesToDel) { editSelectedNotes.delete(n); editNewNotes.delete(n) }
        NES.dirty            = true
        NES.needsFlatRebuild = true
        NES.onHistoryChange?.()
      }

      // ── flattenSelectedVelocity — sets every selected note to the same
      // velocity (their own average) as one undoable step, via the shared
      // Set-Velocity-on-a-range command. For nudging a selection up/down
      // while keeping its existing shape, drag any selected note's
      // velocity-lane bar instead (see velDragGroup above) — this is for
      // the opposite case, making an already-similar passage perfectly
      // steady instead of just shifting it. ─────────────────────────────
      const flattenSelectedVelocity = () => {
        if (editSelectedNotes.size < 2) return
        const notes = [...editSelectedNotes]
        const avg = notes.reduce((sum, n) => sum + n.velocity, 0) / notes.length
        const cmd = cmdSetRangeVelocity(notes, avg)
        cmd.apply()
        cmd.touched = notes
        history_push(cmd)
      }

      // ── joinSelectedNotes — joins touching/small-gap notes on the same key
      // into one held note as a single undoable step. Keeps the first note of
      // each run selected; removed notes leave the selection (newNotes is left
      // alone so undo keeps its marks). ────────────────────────────────────────
      const joinSelectedNotes = () => {
        const editMidi = NES.editMidi
        if (!editMidi) return
        const cmd = cmdJoinNotes(selectedByTrack(), editMidi.header.ppq)
        if (!cmd) return
        cmd.apply()
        for (const n of cmd.removed) editSelectedNotes.delete(n)
        history_push(cmd)
      }

      const onEditDown = (e: PointerEvent) => {
        if (!storeRef.current.noteEditorActive) return
        if (e.button !== 0) return
        setEditTooltip(null)
        setContextMenu(null)
        const { cx, cy } = toCanvas(e.clientX, e.clientY)
        const { py, pps, midiMin, midiMax, currentTime } = getViewParams()
        const ef = editHitTest(cx, cy)
        const tool = NES.activeTool

        if (ef) {
          const { note, track, key, topY, noteH } = ef
          ;(window as any).__praxianoPlayNote?.(note.midi, 90, 500, getTrackChannel(ef.trackIndex), true, getNoteColorHex(note, ef.trackIndex))

          if (tool !== 'select') {
            // ── Pen/Marquee/Lasso on a note: select only, never drag/resize —
            // each tool does exactly one thing, isolated from the others. ────
            if (e.shiftKey) {
              if (editSelectedNotes.has(note)) editSelectedNotes.delete(note)
              else editSelectedNotes.add(note)
            } else {
              editSelectedNotes.clear()
              editSelectedNotes.add(note)
            }
            return
          }

          // ── Select tool: existing resize/move/multi-select drag, unchanged ──
          const canResize = noteH >= RESIZE_ZONE_PX * 2
          const atEnd   = canResize && cy <= topY + RESIZE_ZONE_PX
          const atStart = canResize && cy >= topY + noteH - RESIZE_ZONE_PX

          if (atEnd || atStart) {
            const mode: EditDragState['mode'] = atEnd ? 'note-resize-end' : 'note-resize-start'
            editDrag = {
              mode, note, track, trackIndex: ef.trackIndex,
              origTime: note.time, origDuration: note.duration,
              origTicks: note.ticks, origDurationTicks: note.durationTicks,
              origMidi: note.midi,
              origNoteX: key.x + key.width / 2,
              startClientX: e.clientX, startClientY: e.clientY,
              axis: null,
            }
            editDragActiveRef.current = true
            app.canvas.setPointerCapture(e.pointerId)
            app.canvas.style.cursor = 'ns-resize'
          } else if (e.shiftKey) {
            if (editSelectedNotes.has(note)) editSelectedNotes.delete(note)
            else editSelectedNotes.add(note)
          } else if (editSelectedNotes.has(note) && editSelectedNotes.size > 1) {
            editDrag = {
              mode: 'selection-move', note, track, trackIndex: ef.trackIndex,
              origTime: note.time, origDuration: note.duration,
              origTicks: note.ticks, origDurationTicks: note.durationTicks,
              origMidi: note.midi,
              origNoteX: key.x + key.width / 2,
              startClientX: e.clientX, startClientY: e.clientY,
              axis: null,
              selectionSnapshot: [...editSelectedNotes].map(n => ({ note: n, origTime: n.time, origTicks: n.ticks, origMidi: n.midi })),
            }
            editDragActiveRef.current = true
            app.canvas.setPointerCapture(e.pointerId)
            app.canvas.style.cursor = 'move'
          } else {
            editSelectedNotes.clear()
            editSelectedNotes.add(note)
            editDrag = {
              mode: 'note-move', note, track, trackIndex: ef.trackIndex,
              origTime: note.time, origDuration: note.duration,
              origTicks: note.ticks, origDurationTicks: note.durationTicks,
              origMidi: note.midi,
              origNoteX: key.x + key.width / 2,
              startClientX: e.clientX, startClientY: e.clientY,
              axis: null,
            }
            editDragActiveRef.current = true
            app.canvas.setPointerCapture(e.pointerId)
            app.canvas.style.cursor = 'move'
          }
          return
        }

        // ── Empty space — behavior fully isolated per tool ──────────────────
        if (tool === 'pen') {
          if (!e.altKey) return   // Pen only adds on Alt+click; plain click on empty is a no-op
          // ── Alt+click empty: add a new note to NES.editMidi ──────────────
          const editMidi = NES.editMidi as any
          if (!editMidi) return
          const clickTime = currentTime + (py - cy) / pps
          const header    = editMidi.header
          const rawTick   = Math.round(header.secondsToTicks(Math.max(0, clickTime)))
          const startTick = snapTick(rawTick)
          const ppq       = header.ppq ?? 480
          const dur       = ppq

          // Use the original editor track index even when a track has been emptied.
          const { tracks } = storeRef.current
          readRollTracks(tracks)
          const editTrack = editMidi.tracks.find((track: Track & { index?: number }) => {
            if (track.index === undefined) return false
            const ts = rollTrackMap.get(track.index)?.track
            return ts && ts.visible && !ts.muted
          })
          if (!editTrack) return

          const midiNum = xToMidi(cx, keyLayoutRef.current, midiMin, midiMax)
          ;(window as any).__praxianoPlayNote?.(midiNum)

          const cmd = cmdAddNote(editTrack as any, { midi: midiNum, ticks: startTick, durationTicks: dur, velocity: 0.8 })
          cmd.apply()
          const addedNote = cmd.note
          if (addedNote) {
            syncNoteTimes(addedNote)
            editNewNotes.add(addedNote)
          }
          NES.history.push(cmd)
          NES.dirty              = true
          NES.needsFlatRebuild   = true
          NES.onHistoryChange?.()
        } else if (tool === 'marquee') {
          editMarquee = { startX: cx, startY: cy, endX: cx, endY: cy, additive: e.shiftKey }
          if (!e.shiftKey) editSelectedNotes.clear()
        } else if (tool === 'lasso') {
          editLasso = { points: [{ x: cx, y: cy }], additive: e.shiftKey }
          if (!e.shiftKey) editSelectedNotes.clear()
        } else {
          // ── Select tool, empty space: pan the view, not marquee-select ────
          editPan = { startClientX: e.clientX, startClientY: e.clientY, startTime: currentTime }
          app.canvas.style.cursor = 'grabbing'
        }
      }

      const onEditMove = (e: PointerEvent) => {
        if (!storeRef.current.noteEditorActive) return
        const { cx, cy } = toCanvas(e.clientX, e.clientY)
        const { py, pps } = getViewParams()

        if (!editDrag && !editMarquee && !editLasso && !editPan) {
          const ef = editHitTest(cx, cy)
          updateHoverState(cx, cy, ef, e.clientX, e.clientY)
          return
        }

        if (editMarquee) {
          editMarquee = { ...editMarquee, endX: cx, endY: cy }
          updateMarqueeSelection()
          return
        }

        if (editLasso) {
          const last = editLasso.points[editLasso.points.length - 1]
          updateLassoSelection(last.x, last.y, cx, cy)
          editLasso.points.push({ x: cx, y: cy })
          return
        }

        if (editPan) {
          // Time is the VERTICAL axis here (notes fall top-to-bottom), same
          // as note-move's dy-based time formula above — panning read dx
          // (horizontal) instead, so a natural vertical drag barely moved
          // the view (only its horizontal jitter counted) and could easily
          // read as either sign. Matches note-move: drag down (dy>0) = earlier.
          const dy = e.clientY - editPan.startClientY
          const newTime = Math.max(0, editPan.startTime - dy / pps)
          useStore.setState({ currentTime: newTime })
          return
        }

        if (!editDrag) return

        // ── Ignore sub-threshold jitter — a plain click still fires a few
        // pointermove events between down and up with 1-2px of incidental
        // movement, which previously got applied straight through and
        // silently nudged the note by a tick/semitone: marked the file
        // dirty and logged a phantom "Moved note" in the changelog even
        // though nothing was intentionally dragged. Note fields stay
        // untouched (still exactly original) until real drag distance is
        // exceeded, so onEditUp's timeChanged/pitchChanged checks below
        // correctly see no change for a plain click. ─────────────────────
        if (Math.hypot(e.clientX - editDrag.startClientX, e.clientY - editDrag.startClientY) < 3) return
        editDrag.moved = true

        // ── In PianoRoll, Y increases downward; moving a note DOWN = earlier (smaller time) ──
        const dy = e.clientY - editDrag.startClientY
        const dx = e.clientX - editDrag.startClientX

        if (editDrag.mode === 'note-resize-end') {
          // Top edge of note = note END time. Moving up (dy<0) = later end = longer duration.
          const newDuration = Math.max(0.02, editDrag.origDuration + (-dy / pps))
          editDrag.note.duration      = newDuration
          editDrag.note.durationTicks = Math.max(1, Math.round(
            (storeRef.current.midi as any)?.header?.secondsToTicks(newDuration) ?? newDuration * 480
          ))
          return
        }

        if (editDrag.mode === 'note-resize-start') {
          // Bottom edge of note = note START time. Moving down (dy>0) = earlier start.
          const origEnd     = editDrag.origTime + editDrag.origDuration
          const newTime     = Math.max(0, editDrag.origTime + (-dy / pps))
          const newDuration = Math.max(0.02, origEnd - newTime)
          editDrag.note.time     = newTime
          editDrag.note.duration = newDuration
          return
        }

        if (editDrag.mode === 'note-move') {
          // Update both pitch and time simultaneously — no axis lock
          const { midiMin, midiMax } = getViewParams()
          editDrag.note.time = Math.max(0, editDrag.origTime + (-dy / pps))
          const newMidi = Math.max(midiMin, Math.min(midiMax,
            xToMidi(editDrag.origNoteX + dx, keyLayoutRef.current, midiMin, midiMax)))
          if (newMidi !== lastGlissandoMidi) {
            ;(window as any).__praxianoPlayNote?.(newMidi, 90, 500, getTrackChannel(editDrag.trackIndex), true, getNoteColorHex(editDrag.note, editDrag.trackIndex))
            lastGlissandoMidi = newMidi
          }
          editDrag.note.midi = newMidi
        }

        if (editDrag.mode === 'selection-move') {
          const { midiMin, midiMax } = getViewParams()
          for (const snap of editDrag.selectionSnapshot!) {
            snap.note.time = Math.max(0, snap.origTime + (-dy / pps))
          }
          const newPrimaryMidi = Math.max(midiMin, Math.min(midiMax,
            xToMidi(editDrag.origNoteX + dx, keyLayoutRef.current, midiMin, midiMax)))
          const deltaMidi = newPrimaryMidi - editDrag.origMidi
          if (deltaMidi !== 0) {
            for (const snap of editDrag.selectionSnapshot!) {
              snap.note.midi = Math.max(midiMin, Math.min(midiMax, snap.origMidi + deltaMidi))
            }
          }
        }
      }

      const onEditUp = (e: PointerEvent) => {
        if (!storeRef.current.noteEditorActive) return

        if (editMarquee) {
          updateMarqueeSelection()
          editMarquee = null
          return
        }

        if (editLasso) {
          editLasso = null
          return
        }

        if (editPan) {
          // A plain click (no real drag) on empty space deselects — same
          // convention marquee/lasso already have on mousedown. Distance
          // threshold so a genuine pan-drag never accidentally clears.
          const dist = Math.hypot(e.clientX - editPan.startClientX, e.clientY - editPan.startClientY)
          editPan = null
          app.canvas.style.cursor = 'grab'
          if (dist < 4) editSelectedNotes.clear()
          return
        }

        if (!editDrag) return
        const { note, track } = editDrag
        // Use NES.editMidi.header — ParsedMidi has no header property
        const header = (NES.editMidi as any)?.header

        // ── Convert live note.time back to snapped ticks ───────────────────
        const timeToSnappedTick = (t: number) => {
          if (!header) return snapTick(Math.round(t * 480))
          return snapTick(Math.round(header.secondsToTicks(Math.max(0, t))))
        }
        const durToTicks = (dur: number, startTick: number) => {
          if (!header) return Math.max(1, Math.round(dur * 480))
          return Math.max(1, Math.round(header.secondsToTicks(note.time + dur) - startTick))
        }

        // ── A plain click creates a 'note-move' editDrag same as a real
        // drag would, but onEditMove's jitter gate never touched any note
        // field for it — `editDrag.moved` stays false. Skip the whole
        // snap-and-compare dance below entirely for that case: snapTick()
        // rounds to the nearest grid line unconditionally, so even calling
        // it against an untouched, off-grid (humanized/unquantized) note's
        // original time would read as "moved" purely from the rounding,
        // not from anything the click actually did. ──────────────────────
        if (editDrag.moved) {
        if (editDrag.mode === 'note-resize-end') {
          const fDur   = note.durationTicks
          const oDur   = editDrag.origDurationTicks
          if (fDur !== oDur) {
            note.durationTicks = Math.max(1, snapTick(fDur) || fDur)
            const fSnapped = note.durationTicks
            history_push({ note, track,
              apply()  { note.durationTicks = fSnapped; syncNoteTimes(note) },
              revert() { note.durationTicks = oDur;     syncNoteTimes(note) },
              description: `Resize end midi=${note.midi}`,
            })
          } else {
            note.durationTicks = oDur
          }
          syncNoteTimes(note)
        }

        else if (editDrag.mode === 'note-resize-start') {
          const origEnd    = editDrag.origTicks + editDrag.origDurationTicks
          const newTick    = timeToSnappedTick(note.time)
          const newDurTick = Math.max(1, origEnd - newTick)
          const oTicks     = editDrag.origTicks
          const oDur       = editDrag.origDurationTicks
          if (newTick !== oTicks) {
            note.ticks = newTick; note.durationTicks = newDurTick
            syncNoteTimes(note)
            history_push({ note, track,
              apply()  { note.ticks = newTick;  note.durationTicks = newDurTick;  syncNoteTimes(note); track.notes.sort((a: any, b: any) => a.ticks - b.ticks) },
              revert() { note.ticks = oTicks;   note.durationTicks = oDur;         syncNoteTimes(note); track.notes.sort((a: any, b: any) => a.ticks - b.ticks) },
              description: `Resize start midi=${note.midi}`,
            })
          } else {
            note.ticks = oTicks; note.durationTicks = oDur; syncNoteTimes(note)
          }
        }

        else if (editDrag.mode === 'note-move') {
          const newTick      = timeToSnappedTick(note.time)
          const origTick     = editDrag.origTicks
          const origMidi     = editDrag.origMidi
          const newMidi      = note.midi
          const timeChanged  = newTick !== origTick
          const pitchChanged = newMidi !== origMidi
          if (timeChanged || pitchChanged) {
            note.ticks = timeChanged ? newTick : origTick
            syncNoteTimes(note)
            if (timeChanged) track.notes.sort((a: any, b: any) => a.ticks - b.ticks)
            history_push({ note, track,
              apply()  {
                note.ticks = timeChanged  ? newTick  : origTick
                note.midi  = pitchChanged ? newMidi  : origMidi
                syncNoteTimes(note)
                if (timeChanged) track.notes.sort((a: any, b: any) => a.ticks - b.ticks)
              },
              revert() {
                note.ticks = origTick
                note.midi  = origMidi
                syncNoteTimes(note)
                if (timeChanged) track.notes.sort((a: any, b: any) => a.ticks - b.ticks)
              },
              description: `Move note midi=${origMidi}→${newMidi} tick=${origTick}→${newTick}`,
            })
          } else {
            note.ticks = origTick
            note.midi  = origMidi
            syncNoteTimes(note)
          }
        }

        else if (editDrag.mode === 'selection-move') {
          const snapshot    = editDrag.selectionSnapshot!
          const finalTicks  = snapshot.map(s => timeToSnappedTick(s.note.time))
          const finalMidis  = snapshot.map(s => s.note.midi)
          const anyTimeMoved  = finalTicks.some((t, i) => t !== snapshot[i].origTicks)
          const anyPitchMoved = finalMidis.some((m, i) => m !== snapshot[i].origMidi)
          if (anyTimeMoved || anyPitchMoved) {
            const moved = new Set(snapshot.map(s => s.note))
            const affected = editTracks.filter(t => t.track.notes.some(n => moved.has(n))).map(t => t.track)
            const sortAffected = () => {
              for (const track of affected) track.notes.sort((a, b) => a.ticks - b.ticks)
            }
            snapshot.forEach((s, i) => { s.note.ticks = finalTicks[i]; s.note.midi = finalMidis[i]; syncNoteTimes(s.note) })
            sortAffected()
            history_push({ note, track, touched: snapshot.map(s => s.note),
              apply()  {
                snapshot.forEach((s, i) => { s.note.ticks = finalTicks[i]; s.note.midi = finalMidis[i]; syncNoteTimes(s.note) })
                sortAffected()
              },
              revert() {
                snapshot.forEach(s => { s.note.ticks = s.origTicks; s.note.midi = s.origMidi; syncNoteTimes(s.note) })
                sortAffected()
              },
              description: `Move ${snapshot.length} notes`,
            })
          } else {
            snapshot.forEach(s => { s.note.time = s.origTime; s.note.midi = s.origMidi })
          }
        }
        } // if (editDrag.moved)

        app.canvas.releasePointerCapture(e.pointerId)
        // Recompute the real cursor for wherever the pointer ended up,
        // instead of hardcoding the pen cursor — this ran unconditionally
        // even for the Select tool's note-move/resize drags (which fire on
        // every plain click, since a click still creates a 'note-move'
        // editDrag), so clicking a single note in Select left the cursor
        // stuck as the pencil icon until the mouse left and re-entered.
        {
          const { cx: upCx, cy: upCy } = toCanvas(e.clientX, e.clientY)
          updateHoverState(upCx, upCy, editHitTest(upCx, upCy), e.clientX, e.clientY)
        }
        editDrag                  = null
        editDragActiveRef.current = false
        lastGlissandoMidi         = null
        NES.needsFlatRebuild      = true
      }

      // ── onEditContext — unified right-click menu, replaces instant-delete.
      // Always opens a menu; options depend on what's selected. Right-
      // clicking a note not already selected selects it first (so "Delete"/
      // "Assign LH/RH" act on the note you clicked, not a stale selection). ──
      const onEditContext = (e: MouseEvent) => {
        if (!storeRef.current.noteEditorActive) return
        e.preventDefault()
        const { cx, cy } = toCanvas(e.clientX, e.clientY)
        const ef = editHitTest(cx, cy)

        if (ef && !editSelectedNotes.has(ef.note)) {
          if (!e.shiftKey) editSelectedNotes.clear()
          editSelectedNotes.add(ef.note)
        }

        const hasSelection = editSelectedNotes.size > 0
        const options: ContextMenuOption[] = []

        if (hasSelection) {
          if (NES.reassignHandsMode) {
            options.push({
              label: t`Assign to Left Hand`,
              swatchColor: 'var(--hand-lh)',
              onClick: () => { assignSelectedHand('L'); setContextMenu(null) },
            })
            options.push({
              label: t`Assign to Right Hand`,
              swatchColor: 'var(--hand-rh)',
              onClick: () => { assignSelectedHand('R'); setContextMenu(null) },
            })
          }
          // fingering (keys 1–5 do the same, 0 clears)
          for (const f of [1, 2, 3, 4, 5]) options.push({ label: t`Finger ${f}`, onClick: () => { setSelectedFinger(f); setContextMenu(null) } })
          if ([...editSelectedNotes].some(n => (n as any).finger)) options.push({ label: t`No finger`, onClick: () => { setSelectedFinger(undefined); setContextMenu(null) } })
          if ([...editSelectedNotes].some(n => (n as any).fingerHint && !(n as any).finger)) options.push({ label: t`Keep suggested fingering`, onClick: () => { keepSuggestedFingers(); setContextMenu(null) } })
          if (editSelectedNotes.size >= 2) {
            const joinCmd = NES.editMidi ? cmdJoinNotes(selectedByTrack(), NES.editMidi.header.ppq) : null
            options.push({
              label: t`Join notes (selected notes: ${editSelectedNotes.size})`,
              disabled: !joinCmd,
              onClick: () => { joinSelectedNotes(); setContextMenu(null) },
            })
            options.push({
              label: t`Flatten Velocity (selected notes: ${editSelectedNotes.size})`,
              onClick: () => { flattenSelectedVelocity(); setContextMenu(null) },
            })
          }
          options.push({
            label: t`Deselect`,
            onClick: () => { editSelectedNotes.clear(); setContextMenu(null) },
          })
        }
        options.push({ label: t`Undo`, disabled: !NES.history.canUndo, onClick: () => { doHistoryUndo(); setContextMenu(null) } })
        options.push({ label: t`Redo`, disabled: !NES.history.canRedo, onClick: () => { doHistoryRedo(); setContextMenu(null) } })
        // Delete always last — destructive action shouldn't be the first
        // thing a right-click reaches for.
        if (hasSelection) {
          options.push({
            label: editSelectedNotes.size === 1 ? t`Delete note` : t`Delete selected notes (${editSelectedNotes.size})`,
            destructive: true,
            onClick: () => { deleteSelectedNotes(); setContextMenu(null) },
          })
        }

        setContextMenu({ x: e.clientX, y: e.clientY, options })
      }

      const doHistoryUndo = () => { if (NES.history.undo()) { NES.syncEditedNotes(); NES.needsFlatRebuild = true; NES.onHistoryChange?.() } }
      const doHistoryRedo = () => { if (NES.history.redo()) { NES.syncEditedNotes(); NES.needsFlatRebuild = true; NES.onHistoryChange?.() } }

      // ── assignSelectedHand — sets hand + handSource:'manual' on every
      // selected note, undoable via the normal Ctrl+Z stack (the only way
      // back to the algorithm's guess, per plan §10 — no separate "reset to
      // auto" affordance). 'manual' is what makes the correction stick: a
      // later Split (Phase 4) partitions manual notes by tag instead of
      // recomputing them, and no future assignHands() run can silently
      // overwrite them (auto-tag-on-load only ever touches notes with
      // hand === undefined). Only reachable when NES.reassignHandsMode is on
      // (menu entries above are hidden otherwise). Visual only — never
      // touches audio scheduling. ───────────────────────────────────────────
      const assignSelectedHand = (hand: Hand) => {
        if (editSelectedNotes.size === 0) return
        const before = [...editSelectedNotes].map(n => ({
          note: n,
          hand: (n as any).hand,
          handConfidence: (n as any).handConfidence,
          handSource: (n as any).handSource,
        }))
        const count = before.length
        const cmd = {
          description: count === 1 ? `Assign ${hand === 'L' ? 'left' : 'right'} hand` : `Assign ${hand === 'L' ? 'left' : 'right'} hand to ${count} notes`,
          apply() {
            for (const b of before) {
              ;(b.note as any).hand = hand
              ;(b.note as any).handConfidence = 1
              ;(b.note as any).handSource = 'manual'
            }
          },
          revert() {
            for (const b of before) {
              ;(b.note as any).hand = b.hand
              ;(b.note as any).handConfidence = b.handConfidence
              ;(b.note as any).handSource = b.handSource
            }
          },
        }
        cmd.apply()
        NES.history.push(cmd)
        NES.dirty            = true
        NES.needsFlatRebuild = true
        NES.onHistoryChange?.()
      }

      // ── keepSuggestedFingers — Praxiano's suggested finger becomes yours on every
      // selected note that has one and no finger of yours; one undoable step ──
      const keepSuggestedFingers = () => {
        const take = [...editSelectedNotes].filter(n => (n as any).fingerHint && !(n as any).finger)
        if (!take.length) return
        const cmd = {
          description: take.length === 1 ? 'Keep the suggested finger' : `Keep the suggested fingering on ${take.length} notes`,
          apply() { for (const n of take) (n as any).finger = (n as any).fingerHint },
          revert() { for (const n of take) delete (n as any).finger },
        }
        cmd.apply()
        NES.history.push(cmd)
        NES.dirty            = true
        NES.needsFlatRebuild = true
        NES.onHistoryChange?.()
        invalidateRoll()
      }

      // ── setSelectedFinger — fingering on every selected note (1–5, or
      // none), one undoable step; never a new version (only how it's played) ──
      const setSelectedFinger = (finger: number | undefined) => {
        if (editSelectedNotes.size === 0) return
        // a finger you've just set should be seen
        if (finger) { NES.showFingersRef.current = true; NES.showNoteNamesRef.current = false }
        const before = [...editSelectedNotes].map(n => ({ note: n, finger: (n as any).finger as number | undefined }))
        const count = before.length
        const cmd = {
          description: finger ? (count === 1 ? `Set finger ${finger}` : `Set finger ${finger} on ${count} notes`) : (count === 1 ? 'Clear fingering' : `Clear fingering on ${count} notes`),
          apply() { for (const b of before) (b.note as any).finger = finger },
          revert() { for (const b of before) (b.note as any).finger = b.finger },
        }
        cmd.apply()
        NES.history.push(cmd)
        NES.dirty            = true
        NES.needsFlatRebuild = true
        NES.onHistoryChange?.()
        invalidateRoll()
      }

      // ── onEditKey — Ctrl+Z/Y undo/redo, Delete to remove ─────────────────
      const onEditKey = (e: KeyboardEvent) => {
        if (!storeRef.current.noteEditorActive) return
        if (e.target instanceof HTMLInputElement) return
        // never undo/delete notes behind the Settings window
        if (useStore.getState().settingsWindowOpen) return

        if (e.ctrlKey && !e.shiftKey && e.key === 'z') {
          e.preventDefault()
          doHistoryUndo()
        } else if (e.ctrlKey && (e.key === 'y' || (e.shiftKey && e.key === 'Z'))) {
          e.preventDefault()
          doHistoryRedo()
        } else if (e.key === 'Escape') {
          setContextMenu(null)
        } else if ((e.key === 'Delete' || e.key === 'Backspace') && editSelectedNotes.size > 0) {
          e.preventDefault()
          deleteSelectedNotes()
        } else if (/^[0-5]$/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey && editSelectedNotes.size > 0) {
          // fingering: 1 the thumb … 5 the little finger, 0 clears
          e.preventDefault()
          setSelectedFinger(e.key === '0' ? undefined : Number(e.key))
        }
      }

      // ── history_push helper (avoids repeating boilerplate) ────────────────
      const history_push = (cmd: { apply(): void; revert(): void; description: string; note?: ToneNote; track?: Track; touched?: object[] }) => {
        // A single-note edit marks its own note; group edits pass touched
        cmd.touched ??= cmd.note ? [cmd.note] : []
        NES.history.push(cmd)
        NES.syncEditedNotes()
        NES.dirty            = true
        NES.needsFlatRebuild = true
        NES.onHistoryChange?.()
      }

      // ── Velocity lane — advanced technique, toggled on demand (toolbar icon),
      // only meaningful while a track is soloed for edit. Bars align to the
      // SAME pitch/X position as the falling notes and keyboard above/below —
      // one continuous vertical line through keyboard key → note → velocity
      // bar, matching this roll's vertical (Y=time, X=pitch) orientation
      // rather than porting a horizontal-DAW-style time-axis lane. Scoped to
      // one soloed track at a time — with large files (many tracks, thousands
      // of notes) editing velocity across everything at once isn't
      // practically usable anyway. Notes shown are whatever's in the same
      // visible time-window the falling view already computes (editFlatNotes)
      // — bars scroll/update live with playback; there's no independent
      // pan/zoom to browse the rest of the track while paused (that's the
      // flagged upgrade — a real secondary time-axis mini-editor, closer to
      // Signal/Ableton/Logic's lane, if ever wanted). ───────────────────────
      let velocityRange: { notes: readonly { midi: number }[] | undefined; min: number; max: number } | null = null
      const drawVelocityLane = () => {
        const canvas = velocityCanvasRef.current
        const ctx    = velocityCtxRef.current
        if (!canvas || !ctx) return
        const { noteEditorActive, velocityPanelOpen, noteEditorSoloTrackIndex } = storeRef.current
        const visible = noteEditorActive && velocityPanelOpen
        canvas.style.display = visible ? 'block' : 'none'
        if (!visible) { velBars = []; return }

        // Leave room for the velocity scale even when the playbar touches the keys.
        const W = lastSizeW
        const H = Math.max(100, Math.round(lastSizeH * storeRef.current.playbarDistance / 100) + VELOCITY_LANE_HEIGHT_BOOST)
        const width = Math.round(W * lastSizeDpr), height = Math.round(H * lastSizeDpr)
        if (canvas.width !== width || canvas.height !== height || canvas.style.height !== H + 'px' || canvas.style.width !== W + 'px') {
          canvas.width = width
          canvas.height = height
          canvas.style.width = W + 'px'
          canvas.style.height = H + 'px'
          ctx.setTransform(lastSizeDpr, 0, 0, lastSizeDpr, 0, 0)
        }
        ctx.clearRect(0, 0, W, H)
        ctx.fillStyle = BAR_PILL_BG_COLOR
        ctx.fillRect(0, 0, W, H)
        ctx.strokeStyle = BARLINE_COLOR
        ctx.beginPath(); ctx.moveTo(0, 0.5); ctx.lineTo(W, 0.5); ctx.stroke()

        // ── Label — top center, amber caps, no icon. Bigger top/bottom
        // padding + larger type than the rest of the roll's canvas labels —
        // this header needs to read at a glance, not blend into background
        // chrome like the bar-number labels do. ────────────────────────────
        const HEADER_H = 34
        ctx.fillStyle = HAND_AMBER_HEX_STR
        ctx.font = `bold 12px ${FONT_UI_STR}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'alphabetic'
        ctx.save()
        ctx.letterSpacing = '0.1em' as any
        ctx.fillText(t`VELOCITY EDITOR`, W / 2, HEADER_H / 2 + 4)
        ctx.restore()

        if (noteEditorSoloTrackIndex === null) {
          velBars = []
          ctx.fillStyle = NOTE_LABEL_COLOR
          ctx.globalAlpha = 0.6
          ctx.font = `11px ${FONT_MONO_STR}`
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText(t`Solo a track to edit its velocity in the Tracks panel on the right`, W / 2, H / 2)
          ctx.globalAlpha = 1
          return
        }

        velBars = []
        // trackTop starts below the taller header row so the guideline grid
        // never overlaps it.
        const trackTop = HEADER_H, trackH = H - trackTop - 6

        // ── Guideline gridlines — 0/32/64/96/127, barely-visible horizontal
        // lines + value markers on both edges, same idea as the main roll's
        // bar-number lines but much subtler (this is a background reference,
        // not a primary UI element). ────────────────────────────────────────
        ctx.font = `8px ${FONT_MONO_STR}`
        ctx.textBaseline = 'middle'
        for (const v of [0, 32, 64, 96, 127]) {
          const gy = trackTop + trackH - (v / 127) * trackH
          ctx.globalAlpha = 0.25
          ctx.strokeStyle = BARLINE_COLOR
          ctx.beginPath(); ctx.moveTo(0, Math.round(gy) + 0.5); ctx.lineTo(W, Math.round(gy) + 0.5); ctx.stroke()
          ctx.globalAlpha = 0.4
          ctx.fillStyle = NOTE_LABEL_COLOR
          ctx.textAlign = 'left'
          ctx.fillText(String(v), 4, gy)
          ctx.textAlign = 'right'
          ctx.fillText(String(v), W - 4, gy)
        }
        ctx.globalAlpha = 1

        // ── Pitch range → horizontal position, centered ───────────────────
        // Previously bars sat at the note's actual keyboard X — for a track
        // using only a narrow slice of the keyboard (e.g. a bass or lead
        // line), all its bars crowded into one edge of the lane and
        // overlapped instead of using the available width. Remapping the
        // soloed track's own min–max pitch span to the full lane width
        // (centered, with side padding) spreads them out regardless of
        // where on the actual keyboard the notes sit. Computed from the
        // FULL track (not just the currently-visible falling notes), so the
        // layout stays stable and doesn't shift as different notes scroll
        // into view. ─────────────────────────────────────────────────────
        const soloedNotes = storeRef.current.midi?.tracks.find(t => t.index === noteEditorSoloTrackIndex)?.notes
        if (!velocityRange || velocityRange.notes !== soloedNotes) {
          let min = Infinity, max = -Infinity
          for (const note of soloedNotes ?? []) {
            min = Math.min(min, note.midi)
            max = Math.max(max, note.midi)
          }
          velocityRange = { notes: soloedNotes, min, max }
        }
        const { min: minMidi, max: maxMidi } = velocityRange
        const rawSpan  = maxMidi >= minMidi ? maxMidi - minMidi : 0
        const LANE_PAD = 20
        const usableW  = Math.max(1, W - LANE_PAD * 2)

        // ── Same-pitch repeats within the visible window — nudge sideways ──
        // Two passes: count how many visible notes share each pitch, then
        // (below) spread that many bars symmetrically around the pitch's
        // base X instead of stacking them exactly on top of each other. ────
        const pitchTotal = new Map<number, number>()
        for (const ef of editFlatNotes) pitchTotal.set(ef.note.midi, (pitchTotal.get(ef.note.midi) ?? 0) + 1)
        const pitchSeen = new Map<number, number>()

        // editFlatNotes already excludes every track except the soloed one —
        // soloTrackForEdit hides all others (ts.visible=false), and
        // buildEditFlatNotes gates on ts.visible the same way the main
        // falling view does. No extra track filtering needed here.
        for (const ef of editFlatNotes) {
          const note = ef.note
          const vel  = Math.max(0, Math.min(1, note.velocity))
          const barW = VELOCITY_BAR_W
          const norm = rawSpan > 0 ? (note.midi - minMidi) / rawSpan : 0.5
          const total = pitchTotal.get(note.midi) ?? 1
          const seen  = pitchSeen.get(note.midi) ?? 0
          pitchSeen.set(note.midi, seen + 1)
          const nudge = total > 1 ? (seen - (total - 1) / 2) * (barW + 2) : 0
          const x    = LANE_PAD + norm * usableW - barW / 2 + nudge
          const barH = Math.max(2, Math.round(vel * trackH))
          const y    = trackTop + (trackH - barH)
          const isDragging = note === velDragNote

          // The value isn't printed on the bars (close bars made the numbers
          // overlap): it's in the hover label, which follows a drag live
          // A note selected on the roll lights its bar in amber, so in a dense
          // passage you can see which bar belongs to the note you clicked
          const isHovered = note === velHoverNote
          ctx.fillStyle = editSelectedNotes.has(note) ? HAND_AMBER_HEX_STR
            : isDragging || isHovered ? VELOCITY_BAR_HEX_STR : `${VELOCITY_BAR_HEX_STR}bb`
          ctx.fillRect(x, y, barW, barH)

          velBars.push({ note, x, w: barW })
        }
      }

      const onVelPointerDown = (e: PointerEvent) => {
        if (!storeRef.current.noteEditorActive) return
        const canvas = velocityCanvasRef.current
        if (!canvas) return
        const r  = canvas.getBoundingClientRect()
        const cx = e.clientX - r.left
        // Last match wins (matches draw order — later entries render on top).
        let hit: { note: ToneNote; x: number; w: number } | undefined
        for (const b of velBars) { if (cx >= b.x && cx <= b.x + b.w) hit = b }
        if (!hit) return
        velDragNote    = hit.note
        velDragStartY  = e.clientY
        velDragStartVel = hit.note.velocity
        // Dragging a bar that's part of a real multi-selection shifts the
        // whole selection together — see velDragGroup's declaration above.
        if (editSelectedNotes.has(hit.note) && editSelectedNotes.size > 1) {
          velDragGroup = new Map()
          for (const n of editSelectedNotes) velDragGroup.set(n, n.velocity)
        } else {
          velDragGroup = null
        }
        canvas.style.cursor = 'grabbing'
        canvas.setPointerCapture(e.pointerId)
      }
      // ── Hover/drag label — "Velocity 96" next to the cursor (same label the
      // main roll uses for notes); a group drag shows the grabbed bar's value
      const velLabel = (n: ToneNote) => t`Velocity ${Math.round(Math.max(0, Math.min(1, n.velocity)) * 127)}`
      const onVelPointerMove = (e: PointerEvent) => {
        const canvas = velocityCanvasRef.current
        if (!canvas) return
        if (!velDragNote) {
          // Not dragging — hover cursor (grab over a bar) and the value label
          const r  = canvas.getBoundingClientRect()
          const cx = e.clientX - r.left
          let hit: ToneNote | null = null
          for (const b of velBars) { if (cx >= b.x && cx <= b.x + b.w) hit = b.note }
          canvas.style.cursor = hit ? 'grab' : 'default'
          if (hit !== velHoverNote) { velHoverNote = hit; invalidateRoll() }
          setEditTooltip(hit ? { x: e.clientX, y: e.clientY, label: velLabel(hit) } : null)
          return
        }
        const trackH = canvas.height - 20 - 6
        const delta  = (velDragStartY - e.clientY) / trackH
        if (velDragGroup) {
          for (const [n, startVel] of velDragGroup) n.velocity = Math.max(0, Math.min(1, startVel + delta))
        } else {
          velDragNote.velocity = Math.max(0, Math.min(1, velDragStartVel + delta))
        }
        setEditTooltip({ x: e.clientX, y: e.clientY, label: velLabel(velDragNote) })
      }
      const onVelPointerLeave = () => {
        if (velDragNote) return   // pointer capture keeps a drag going outside
        if (velHoverNote) { velHoverNote = null; invalidateRoll() }
        setEditTooltip(null)
      }
      const onVelPointerUp = (e: PointerEvent) => {
        if (!velDragNote) return
        const note        = velDragNote
        const originalVel = velDragStartVel
        const finalVel    = note.velocity
        const group       = velDragGroup
        velDragNote  = null
        velDragGroup = null
        if (velocityCanvasRef.current) velocityCanvasRef.current.style.cursor = 'default'
        try { velocityCanvasRef.current?.releasePointerCapture(e.pointerId) } catch {}
        if (group) {
          const originals = group
          const finals = new Map([...group.keys()].map(n => [n, n.velocity] as const))
          const changed = [...originals].some(([n, v]) => Math.abs((finals.get(n) ?? v) - v) >= 0.001)
          if (!changed) return
          history_push({
            touched: [...originals.keys()],
            description: `Velocity shift on ${originals.size} notes`,
            apply()  { for (const [n, v] of finals) n.velocity = v },
            revert() { for (const [n, v] of originals) n.velocity = v },
          })
          return
        }
        if (Math.abs(finalVel - originalVel) < 0.001) return
        history_push({
          note,
          description: `Velocity note midi=${note.midi}: ${originalVel.toFixed(2)} → ${finalVel.toFixed(2)}`,
          apply()  { note.velocity = finalVel },
          revert() { note.velocity = originalVel },
        })
      }

      // ── Register reset handler — toolbar Reset button rebuilds editMidi from _raw ──
      NES.onResetRequest = () => {
        const raw = ((storeRef.current.midi as any)?._unmovedRaw ?? (storeRef.current.midi as any)?._raw) as ArrayBuffer | undefined
        if (!raw) return
        NES.editMidi         = midiToEditableCopy(raw)
        copyHandTagsOntoEditBuffer(storeRef.current.midi, NES.editMidi)
        NES.history.clear()
        NES.dirty            = false
        NES.newNotes.clear()
        NES.editedNotes.clear()
        NES.needsFlatRebuild = true
        NES.hoverHint        = NES.defaultHint
        NES.onHistoryChange?.()
        NES.onHintChange?.()
      }

      // ── Reset hint when cursor leaves the canvas — selection-aware, so
      // "nothing selected" doesn't lie about an active selection just
      // because the mouse moved back onto the toolbar itself. ─────────────
      const onCanvasLeave = () => {
        if (!storeRef.current.noteEditorActive) return
        setEditTooltip(null)
        const n = editSelectedNotes.size
        const hint = n > 0 ? t`Notes selected: ${n} · Right-click for options` : NES.defaultHint
        if (NES.hoverHint !== hint) {
          NES.hoverHint = hint
          NES.onHintChange?.()
        }
      }

      // ── Register edit handlers ────────────────────────────────────────────
      app.canvas.addEventListener('webglcontextrestored', () => {
        gpu?.restore()
        keyDirty = layoutDirty = true
        invalidateRoll()
      })
      app.canvas.addEventListener('pointerdown',   onEditDown)
      app.canvas.addEventListener('pointermove',   onEditMove)
      app.canvas.addEventListener('pointerup',     onEditUp)
      app.canvas.addEventListener('pointercancel', onEditUp)
      app.canvas.addEventListener('contextmenu',   onEditContext)
      app.canvas.addEventListener('mouseleave',    onCanvasLeave)
      window.addEventListener('keydown', onEditKey, { capture: true })
      offEditKey = () => window.removeEventListener('keydown', onEditKey, { capture: true })
      velCanvas.addEventListener('pointerdown',   onVelPointerDown)
      velCanvas.addEventListener('pointermove',   onVelPointerMove)
      velCanvas.addEventListener('pointerup',     onVelPointerUp)
      velCanvas.addEventListener('pointercancel', onVelPointerUp)
      velCanvas.addEventListener('pointerleave',  onVelPointerLeave)

      // ── Initial draw ──────────────────────────────────────────────────────
      startKeyView()
      lastKeySizeRef.current = ''
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
      let lastPresented = 0
      let landscape = window.innerWidth > window.innerHeight
      function requestFrame() {
        if (frameId === null && !disposed && !document.hidden) frameId = requestAnimationFrame(renderFrame)
      }
      // Input and Wait advances wake this loop directly, even with effects off.
      let previousFrame = 0
      let appliedProfile: typeof budget.profile | undefined
      const visibility = () => {
        previousFrame = lastPresented = 0
        if (document.hidden) {
          if (frameId !== null) cancelAnimationFrame(frameId)
          frameId = null
        } else invalidateRoll()
      }
      document.addEventListener('visibilitychange', visibility)
      reducedMotion.addEventListener('change', requestFrame)
      offVisibility = () => {
        document.removeEventListener('visibilitychange', visibility)
        reducedMotion.removeEventListener('change', requestFrame)
      }
      function renderFrame(now: number) {
        frameId = null
        if (document.hidden || disposed) return
        const layoutMeasured = layoutDirty && !!gpu && lastSizeW > 0 && lastSizeH > 0
        if (layoutMeasured && gpu) {
          layoutDirty = false
          const area = el.getBoundingClientRect()
          rollTop = area.top
          const keys = keyboard?.getBoundingClientRect()
          keyTop = keys ? keys.top - area.top : 0
          keyLeft = keys ? keys.left - area.left : 0
          keyHeight = keys?.height ?? 0
          keyWidth = keys?.width ?? 0
          const shared = !!keys && keyHeight > 0
          const height = shared ? Math.max(lastSizeH, Math.ceil(keyTop + keyHeight)) : lastSizeH
          const scale = surfaceScale(lastSizeW, height, lastSizeDpr)
          if (height !== screenH || app.renderer.resolution !== scale || screenW !== lastSizeW) {
            screenH = height
            screenW = lastSizeW
            app.renderer.resize(lastSizeW, screenH, scale)
          }
          gpu.clipAt(lastSizeH)
          const nextLandscape = window.innerWidth > window.innerHeight
          if (landscape !== nextLandscape) {
            landscape = nextLandscape
            // Never compete with an attack, a moving roll or a held note.
            if (!hitDirty.current && !rising && !scroll.moving && !gpu.animating &&
                !useLiveKeys.getState().midiHeldKeys.size && !storeRef.current.activeKeys.size &&
                storeRef.current.playbackState !== 'playing' && !storeRef.current.noteEditorActive) {
              gpu.warmUp(app.stage)
            }
          }
          clip.clear()
          clip.rect(0, 0, lastSizeW, lastSizeH).fill(0xffffff)
          clip.visible = !!scene.mask
          el.toggleAttribute('data-shared-surface', shared)
          keyDirty = dirtyRef.current = true
        }
        const interval = previousFrame && !layoutMeasured ? now - previousFrame : 0
        const { graphicsQuality, hitEffectsEnabled, showFrameStats } = storeRef.current
        const began = showFrameStats ? performance.now() : 0
        const changed = graphicsQuality !== budget.mode
        const oldLevel = budget.level
        if (changed) budget.select(graphicsQuality)
        else if (interval) budget.sample(interval, hitEffectsEnabled)
        if (changed || oldLevel !== budget.level) {
          const scale = surfaceScale(lastSizeW, screenH, lastSizeDpr)
          if (scale !== app.renderer.resolution) app.renderer.resize(lastSizeW, screenH, scale)
          dirtyRef.current = true
        }
        const profile = budget.profile
        if (profile !== appliedProfile) {
          hitEffects.setBudget(profile.particles, profile.bloom)
          appliedProfile = profile
        }
        if (interval) recordFrame(interval, hitEffectsEnabled, budget.mode === 'Automatic' && budget.level > 0)
        previousFrame = now
        const { playbackState, noteEditorActive } = storeRef.current
        const continuous = !effectsOnlyRef.current && (playbackState === 'playing' || noteEditorActive)
        const scrolling = scroll.moving
        if (scrolling) scroll.update(now, !interval)
        if (gpu && keyDirty) {
          gpu.keyBatch(lastSizeW, screenH, keyTop, keyHeight, keyLeft, keyWidth, lights)
          keyDirty = false
        }
        const rebuild = dirtyRef.current
        const redraw = dirtyRef.current || hitDirty.current || continuous || scrolling
        hitDirty.current = false
        if (redraw) {
          dirtyRef.current = false
          drawFrame(now, rebuild, layoutMeasured)
          if (!effectsOnlyRef.current && (noteEditorActive || velCanvas.style.display !== 'none')) drawVelocityLane()
        }
        const trailsChanged = liveView.current && (trailsDirty.current || rising || redraw)
        if (!liveView.current) rising = false
        else if (trailsChanged) {
          rising = timeline.draw(waterfall, now, rebuild)
          visibleNotes = timeline.count
          trailsDirty.current = false
        }
        // Paused Wait and overlay-only views still need the final clear frame.
        const state = storeRef.current
        const hadEffects = hitEffects.animating
        let sustaining = false
        if (!state.hitEffectsEnabled) {
          if (contacts.pending) contacts.clear()
          if (hadEffects) hitEffects.clear()
        } else if (contacts.pending) {
          const pattern = state.hitEffectPattern
          sustaining = contacts.update(now, useLiveKeys.getState().midiHeldKeys, state.activeKeys, pattern, ({ x, y, width, color, velocity }) => {
            hitEffects.spawn(pattern, x, y, color, now, width, true, velocity)
            if (profile.bloom && pattern === 'neonMist' && state.hitEffectBloomIntensity >= 2 && state.hitEffectBloomSpread >= 6)
              hitEffects.spawn('particleBurst', x, y, color, now, width, true, velocity)
          })
        }
        if (hitEffects.animating) hitEffects.update(now)
        const drifting = strikeLight.moving && !reducedMotion.matches
        if (strikeLight.moving) {
          const phase = drifting ? now : 0
          if (gpu) gpu.drift(phase)
          else if (fallbackLight) {
            fallbackLight.update(phase)
            // Worker completion can change the texture between display ticks.
            // Always present the final clear after effects or trails expire.
            if (!fallbackLight.consumePaint() && drifting && !redraw && !layoutMeasured &&
                !trailsChanged && !hadEffects && !hitEffects.animating && !sustaining) {
              previousFrame = 0
              requestFrame()
              return
            }
          }
        }
        const submitted = showFrameStats ? performance.now() : 0
        app.render()
        if (showFrameStats) sampleRender(now, lastPresented && !layoutMeasured ? now - lastPresented : 0, budget.mode === 'Automatic' ? budget.level : 0, budget.label + (gpu ? ' · GL2' : ' · Cached'), app.canvas.width, app.canvas.height, visibleNotes, hitEffects.count,
          began - now, submitted - began, performance.now() - submitted)
        lastPresented = showFrameStats ? now : 0
        const active = continuous || rising || scroll.moving || sustaining || hitEffects.animating
        // Mist follows display frames even while waiting for the next note.
        // Idle frames must not lower the quality budget for the next attack.
        if (!active) previousFrame = 0
        if (active || drifting) requestFrame()
        else lastPresented = 0
      }
      requestFrameRef.current = requestFrame
      offMove = onKeyboardMove(() => {
        if (storeRef.current.keyboardMode === 'floating') invalidateRoll()
      })
      offHitEffect = onHitEffect(requestHit)
      offEffectMode = onPerformanceChange(() => {
        if (scroll.moving) scroll.reset()
        contacts.clear()
        matchedAttacks.current.clear()
        hitEffects.clear()
        invalidateRoll()
      })
      applyResize(el.clientWidth || 800, el.clientHeight || 600, window.devicePixelRatio || 1)

      // The layout observer and DPR listener share CSS dimensions.
      roInstance = new ResizeObserver(() => {
        if (!appRef.current) return
        const w = el.clientWidth, h = el.clientHeight
        const dpr = window.devicePixelRatio || 1
        if (w <= 0 || h <= 0) return
        if (w === lastSizeW && h === lastSizeH && dpr === lastSizeDpr) return
        applyResize(w, h, dpr)
      })
      roInstance.observe(el)
      let keySurface: Surface | null = null
      let measureKeys: ResizeObserver | undefined
      if (gpu) {
        const observer = measureKeys = new ResizeObserver(() => {
          layoutDirty = true
          requestFrame()
        })
        const surface: Surface = {
          keys(element, next) {
            if (keyboard !== element) {
              observer.disconnect()
              keyboard = element
              if (element) {
                observer.observe(element)
                const dock = element.closest('[data-training-dock]')
                if (dock) observer.observe(dock)
              }
              layoutDirty = true
            }
            if (!layoutDirty && !next.length && !lights.length) return
            lights.length = next.length
            for (let i = 0; i < next.length; i++) {
              const { color, x, width, black, left, right } = next[i]
              const light = lightPool[i] ??= { x, width, black, left, right, rgb: 0 }
              light.left = left
              light.right = right
              light.x = x
              light.width = width
              light.black = black
              light.rgb = lightRGB(color)
              lights[i] = light
            }
            keyDirty = true
            requestFrame()
          },
        }
        keySurface = surface
      }
      useSurface.setState({ current: keySurface })
      releaseSurface = () => {
        measureKeys?.disconnect()
        if (useSurface.getState().current === keySurface) useSurface.setState({ current: undefined })
      }
    })

    return () => {
      disposed = true
      requestFrameRef.current = null
      if (frameId !== null) cancelAnimationFrame(frameId)
      offHitEffect?.()
      offEffectMode?.()
      offEditKey?.()
      roInstance?.disconnect()
      if (dprQuery && onDprChangeHandler) dprQuery.removeEventListener('change', onDprChangeHandler)
      NES.onResetRequest = null
      if (overlayCanvasRef.current) {
        try { overlayCanvasRef.current.remove() } catch {}
        overlayCanvasRef.current = null
        overlayCtxRef.current    = null
      }
      if (velocityCanvasRef.current) {
        try { velocityCanvasRef.current.remove() } catch {}
        velocityCanvasRef.current = null
        velocityCtxRef.current    = null
      }
      releaseSurface?.()
      offMove?.()
      offVisibility?.()
      stamps.destroy()
      fallbackBars?.destroy()
      fallbackLight?.destroy()
      try { hitEffectsRef.current?.destroy() } catch {}
      hitEffectsRef.current = null
      if (appRef.current) {
        try { appRef.current.canvas.remove() } catch {}
        try { appRef.current.destroy(false) } catch {}
        appRef.current = null
      }
    }
  }, [invalidateRoll, requestHit])

  return (
    <div
      ref={containerRef}
      data-hit-effects-surface={effectsOnly || undefined}
      aria-hidden={effectsOnly || undefined}
      style={effectsOnly
        ? { position: 'absolute', inset: '6px 0 0', overflow: 'hidden', pointerEvents: 'none', zIndex: 6 }
        : { width: '100%', height: '100%', background: 'var(--bg)', overflow: 'hidden', position: 'relative' }}
    >
      {!effectsOnly && dimBelowPlaybar && playbarDistance > 0 && (
        <div
          data-playbar-dim
          aria-hidden
          style={{
            position: 'absolute', insetInline: 0, top: `calc(${playheadRatio(playbarDistance) * 100}% + 2px)`, bottom: 0,
            zIndex: 1, pointerEvents: 'none', background: 'rgba(0, 0, 0, 0.52)',
          }}
        />
      )}
      <FrameMeter />
      {!effectsOnly && <LoopOverlay painter={loopPainter} invalidate={requestHit} />}
      {/* ── Note-name tooltip — shown in edit mode when note is too small for inline text ── */}
      {!effectsOnly && editTooltip && (
        <div style={{
          position: 'fixed',
          left: editTooltip.x + 14,
          top:  editTooltip.y - 28,
          zIndex: 9500,
          background: 'var(--pianoroll-tooltip-bg)',
          border: '1px solid var(--state-hover-border)',
          borderRadius: 'var(--radius-sm)',
          padding: '2px 8px',
          fontSize: 'var(--text-xs)',
          fontFamily: 'var(--font-mono)',
          color: 'var(--text-default)',
          pointerEvents: 'none',
          userSelect: 'none',
          whiteSpace: 'nowrap',
          boxShadow: '0 2px 8px rgba(0,0,0,0.5)',
        }}>
          {editTooltip.label}
        </div>
      )}

      {!effectsOnly && contextMenu && (
        <div
          ref={placeNoteMenu}
          key={`${contextMenu.x},${contextMenu.y}`}
          role="menu"
          aria-label={t`Note actions`}
          onMouseDown={e => e.stopPropagation()}
          style={{
            position: 'fixed',
            left: contextMenu.x, top: contextMenu.y,
            zIndex: 9800,
            background: 'var(--panel)',
            border: '1px solid var(--state-hover-border)',
            borderRadius: 'var(--radius-sm)',
            padding: '4px 0',
            minWidth: 160,
            whiteSpace: 'nowrap',
            boxShadow: '0 4px 16px rgba(0,0,0,0.55)',
            fontFamily: 'var(--font-ui)',
            fontSize: 12,
          }}
        >
          {contextMenu.options.map((opt, i) => (
            <div
              key={i}
              role="menuitem"
              aria-disabled={opt.disabled}
              onClick={() => { if (!opt.disabled) opt.onClick() }}
              style={{
                padding: '6px 14px',
                display: 'flex', alignItems: 'center', gap: 8,
                cursor: opt.disabled ? 'default' : 'pointer',
                color: opt.disabled ? 'var(--text-disabled-icon)' : opt.destructive ? 'var(--status-error)' : 'var(--text-default)',
                opacity: opt.disabled ? 0.5 : 1,
              }}
              onMouseEnter={e => { if (!opt.disabled) (e.currentTarget as HTMLElement).style.background = 'var(--state-hover-overlay-white)' }}
              onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = 'transparent' }}
            >
              {opt.swatchColor && (
                <span style={{ width: 9, height: 9, borderRadius: 2, background: opt.swatchColor, flexShrink: 0 }} />
              )}
              {opt.label}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
