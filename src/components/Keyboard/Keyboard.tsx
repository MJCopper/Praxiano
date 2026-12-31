import { blackKeyHeight, registerKeys } from './keyboardGeometry'
import { create } from 'zustand'
import { useLayoutEffect, useSyncExternalStore } from 'react'
import { recordKeyUpdate } from '../../utils/frameDiagnostics'
import { useLiveKeys } from '../../store/liveKeys'
import { KeyLights, type KeyLight } from './KeyLights'
import { createPortal } from 'react-dom'
import {useMentor} from '../../practice/mentor'
import { isAndroidApp } from '../../platform/android/runtime'
import { playFocusedKey, usesLiveScreenKeys } from '../../hooks/useMidiInput'
import { pushHitEffect } from '../../utils/hitEffectQueue'
import { useTrackKeyboardTop } from '../../hooks/useKeyboardHitLine'
import { computerPianoLabel, useComputerPiano } from '../../hooks/useComputerPiano'
import React, { useMemo, useCallback, useState, useEffect, useRef } from 'react'
import { useStore, playbarOn } from '../../store'
import { isBlackKey } from '../../utils/midiParser'
import { getNoteLabel, getNoteName, noteLabelText, resolveSa } from '../../utils/noteNames'
import { detectChord, detectChordWithInversion, inversionForKnownChord, formatInversionDisplay, localizeChord, ordinalSuffix, buildCompactVoicing } from '../../utils/chordDetection'
import { buildKeyLayoutView, keyLightBounds } from '../../utils/keyLayout'
import { InfoStrip } from '../Workspace/MusicalInfo'
import { useLayoutChoice, usePianoLayout } from '../Workspace/pianoLayout'
import { BLACK_KEY_HUE, ORANGE_BLACK_KEY_HUE, freePlayColor, freePlayHue } from '../../utils/freePlayColor'
import { startKeyView, targetRange, foldRange, foldIntoRange, keyHeightFor, labelScaleFor } from '../../utils/keyView'
import { notesSoundingAt } from '../../utils/midiParser'
import type { SoundingNote } from '../../utils/midiParser'
import type { Hand } from '../../types'
import { isHomogeneousHandTrack } from '../../utils/handColors'
import { liveHandColor } from '../../audio/liveHandColor'
import Tooltip, { useTooltip } from '../Tooltip'
import { usePractice } from '../../practice/practiceMode'
import { ContextMenu, ContextMenuItem } from '../ContextMenu'
import { outputLatencySec } from '../../audio/engine'
import { isShown } from '../../utils/trackShown'
import { mergeKeyLights } from '../../utils/keyboardLights'
import { lockChord } from '../../utils/lockChord'
import { t } from '../../utils/i18n'
import { useKeyFingers } from '../../practice/keyFingers'
import { DEFAULT_HAND_RH } from '../../utils/handPalette'
import { WHITE_KEY_BLUE } from '../PianoRoll/waterfallColor'
import { useWaitPulse } from '../../practice/practiceLights'
import { devClickKey } from '../../practice/devPlay'

const whiteKeyBlue = '#' + WHITE_KEY_BLUE.toString(16)
const HAND_LH = 'var(--hand-lh)'
const HAND_RH = 'var(--hand-rh)'

function blackKeyLight(colour: string) {
  if (colour === HAND_LH) return `hsl(${ORANGE_BLACK_KEY_HUE} 95% 62%)`
  if (colour === HAND_RH) return `hsl(${BLACK_KEY_HUE} 95% 62%)`
  return colour
}
const GLISSANDO_COLOR = 'var(--text-amber)'

const CHORD_MIN_NOTES = 3
const CHORD_DEBOUNCE_MS = 320
const CHORD_HOLD_MS = 1600

// Stable empty-array reference for the "reflect piano roll" selector below —
// returning this (not a fresh []) when the feature isn't active is what lets
// Zustand's reference-equality check skip re-rendering this whole component
// on every playback tick while it's off or playing (see the currentTime
// comment further down for why that matters here).
const EMPTY_SOUNDING: SoundingNote[] = []

// ── Resolve current chord index: last event whose time <= currentTime ─────────
function resolveCurrentIndex(seq: { displayTime: number }[], currentTime: number): number {
  if (seq.length === 0) return -1
  let lo = 0, hi = seq.length - 1, idx = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (seq[mid].displayTime <= currentTime) { idx = mid; lo = mid + 1 }
    else hi = mid - 1
  }
  return idx
}

// ── A finger number on a key (practice mode): a circle at the very top of
// the key, as contrasting as it gets: black on a white key, white on a black
// one, with a ring so it stands out on a lit key too ───────────────────────
// a suggested finger (Praxiano's, not yours) is drawn the other way round: a light disc, dark number
const FingerCircle = React.memo(function FingerCircle({ finger, black, scale, suggested = false }: { finger: number; black: boolean; scale: number; suggested?: boolean }) {
  const size = Math.round((black ? 15 : 18) * scale)
  const ink = black ? '#ffffff' : '#0d0d12', paper = black ? '#0d0d12' : '#ffffff'
  return (
    <span style={{
      position: 'absolute', top: 6, left: '50%', transform: 'translateX(-50%)',
      width: size, height: size, borderRadius: '50%', zIndex: 3,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: suggested ? paper : ink, color: suggested ? ink : paper,
      border: `2px solid ${paper}`, boxSizing: 'content-box',
      boxShadow: '0 1px 3px rgba(0,0,0,0.6)',
      fontFamily: 'var(--font-mono)', fontWeight: 800, fontSize: Math.round(size * 0.68), lineHeight: 1,
      userSelect: 'none', pointerEvents: 'none',
    }}>{finger}</span>
  )
})

const getColorHand = (colorValue: string | null): Hand | null =>
  colorValue === HAND_LH ? 'L' : colorValue === HAND_RH ? 'R' : null

type KeyAppearance = {
  pitch: number
  black: boolean
  ratio: { x: number; width: number }
  pulse?: string
  color: string | null
  glowing: boolean
  locked: boolean
  finger?: number
  suggested: boolean
  leftActive: boolean
  rightActive: boolean
}

type KeyTint = { color: string; glowing: boolean; matched: boolean }
type Lighting = { tints: Map<number, KeyTint>; lights: KeyLight[] }
// A Practice attack publishes held keys, match colour and the next cue
// synchronously. Present them together before paint, without running the
// keyboard selectors during matching or adding a frame of input latency.
function keyboardSnapshot() {
  const { activeKeys, activeKeyColors } = useStore.getState()
  return { activeKeys, activeKeyColors, live: useLiveKeys.getState(), pulse: useWaitPulse.getState().keys, ...useKeyFingers.getState() }
}
const useKeyboardSnapshot = create<ReturnType<typeof keyboardSnapshot>>(keyboardSnapshot)
let pendingSnapshot = false
function scheduleSnapshot() {
  if (pendingSnapshot) return
  pendingSnapshot = true
  queueMicrotask(() => {
    pendingSnapshot = false
    const measure = useStore.getState().showFrameStats
    const start = measure ? performance.now() : 0
    useKeyboardSnapshot.setState(keyboardSnapshot())
    if (measure) recordKeyUpdate(performance.now() - start)
  })
}
const offSnapshot = [useLiveKeys.subscribe(scheduleSnapshot), useWaitPulse.subscribe(scheduleSnapshot),
  useKeyFingers.subscribe(scheduleSnapshot),
  useStore.subscribe((state, prev) => {
    if (state.activeKeys !== prev.activeKeys || state.activeKeyColors !== prev.activeKeyColors) scheduleSnapshot()
  })]
if (import.meta.hot) import.meta.hot.dispose(() => offSnapshot.forEach(off => off()))

type LightingSelector = (state: ReturnType<typeof keyboardSnapshot>) => Lighting

// A single subscription fans changes out to keys in this keyboard's range.
// Border subscribers also listen to the adjacent white keys.
const routes = new WeakMap<LightingSelector, Map<number, Set<() => void>>>()
function subscribeKey(select: LightingSelector, pitches: (number | undefined)[], notify: () => void) {
  let listeners = routes.get(select)
  if (!listeners) {
    const keys = new Map<number, Set<() => void>>()
    listeners = keys
    routes.set(select, keys)
    let before = select(useKeyboardSnapshot.getState()).tints
    const pending = new Set<() => void>()
    const mark = (pitch: number) => keys.get(pitch)?.forEach(fn => pending.add(fn))
    const off = useKeyboardSnapshot.subscribe((state, prev) => {
      const after = select(state).tints
      if (before !== after) {
        for (const [pitch, tint] of after) if (before.get(pitch) !== tint) mark(pitch)
        for (const pitch of before.keys()) if (!after.has(pitch)) mark(pitch)
        before = after
      }
      if (state.pulse !== prev.pulse) {
        for (const [pitch, color] of state.pulse) if (prev.pulse.get(pitch) !== color) mark(pitch)
        for (const pitch of prev.pulse.keys()) if (!state.pulse.has(pitch)) mark(pitch)
      }
      if (state.fingers !== prev.fingers || state.suggested !== prev.suggested) {
        for (const [pitch, finger] of state.fingers)
          if (prev.fingers.get(pitch) !== finger || prev.suggested.has(pitch) !== state.suggested.has(pitch)) mark(pitch)
        for (const pitch of prev.fingers.keys()) if (!state.fingers.has(pitch)) mark(pitch)
      }
      for (const fn of pending) fn()
      pending.clear()
    })
    disconnect.set(keys, off)
  }
  const keys = listeners
  for (const pitch of pitches) if (pitch !== undefined) {
    if (!keys.has(pitch)) keys.set(pitch, new Set())
    keys.get(pitch)!.add(notify)
  }
  return () => {
    for (const pitch of pitches) if (pitch !== undefined) {
      const group = keys.get(pitch)
      group?.delete(notify)
      if (!group?.size) keys.delete(pitch)
    }
    if (!keys.size) {
      disconnect.get(keys)?.()
      routes.delete(select)
    }
  }
}
const disconnect = new WeakMap<Map<number, Set<() => void>>, () => void>()

function KeyboardGlow({ select }: { select: LightingSelector }) {
  const lights = useKeyboardSnapshot(s => select(s).lights)
  return <KeyLights lights={lights} />
}

const PianoKey = React.memo(function PianoKey(props: Omit<KeyAppearance, 'color' | 'glowing' | 'leftActive' | 'rightActive' | 'finger' | 'suggested' | 'pulse'> & {
  select: LightingSelector
  left?: number
  right?: number
  renderKey: (key: KeyAppearance) => React.ReactElement
}) {
  const { pitch, select, left, right, black, renderKey, ratio, locked } = props
  // One subscription per key. Keep the same result object when a different
  // key changes, including during partial chords and repeated Wait steps.
  const readKey = useMemo(() => {
    let last: Pick<KeyAppearance, 'finger' | 'suggested' | 'pulse' | 'color'> & {
      tint?: KeyTint; borders: number
    } | undefined
    return (state: ReturnType<typeof keyboardSnapshot>) => {
      const { tints } = select(state)
      const tint = tints.get(pitch)
      const pulse = tint?.matched ? undefined : state.pulse.get(pitch)
      const color = pulse ? null : tint?.color ?? null
      const finger = state.fingers.get(pitch)
      const suggested = state.suggested.has(pitch)
      const borders = !color || black ? 0 :
        Number(left !== undefined && tints.has(left)) + 2 * Number(right !== undefined && tints.has(right))
      if (last && last.tint === tint && last.pulse === pulse && last.finger === finger &&
          last.suggested === suggested && last.borders === borders) return last
      return last = { tint, pulse, color, finger, suggested, borders }
    }
  }, [select, pitch, black, left, right])
  const subscribe = useCallback((notify: () => void) => subscribeKey(select, [pitch, left, right], notify),
    [select, pitch, left, right])
  const { tint, pulse, color, finger, suggested, borders } =
    useSyncExternalStore(subscribe, () => readKey(useKeyboardSnapshot.getState()))
  const glowing = !!color && !!tint?.glowing
  // Playback and Wait cues can replace the shared selector. Keep the DOM
  // subtree when this key's actual appearance and input handlers are unchanged.
  return useMemo(() => renderKey({ pitch, black, ratio, locked, finger, suggested, pulse, color, glowing,
    leftActive: !!(borders & 1), rightActive: !!(borders & 2) }),
    [renderKey, pitch, black, ratio, locked, finger, suggested, pulse, color, glowing, borders])
})

export default function Keyboard({ chordSlot }: { chordSlot?: HTMLDivElement | null }) {
  const keyboardSize = useStore((s) => s.keyboardSize)
  const keyboardOctave = useStore((s) => s.keyboardOctave)
  // what is drawn right now — glides between sizes (utils/keyView.ts)
  const keyView = useStore((s) => s.keyView)
  const keyViewLo = useStore((s) => s.keyViewLo)
  const keyViewHi = useStore((s) => s.keyViewHi)
  useEffect(() => { startKeyView() }, [])
  const defaultBlue = useStore(s => s.handColorRH.toUpperCase() === DEFAULT_HAND_RH)
  const whiteKeyLight = useCallback((colour: string) => defaultBlue && colour === HAND_RH ? whiteKeyBlue : colour, [defaultBlue])
  const keyEffects = useStore(s => s.hitEffectsEnabled)
  const { info } = useLayoutChoice()
  const focused = usePianoLayout(s => s.focus)
  const presentationMode = useStore(s => s.presentationMode)
  const practicing = usePractice(s => s.active)
  const showChords = !presentationMode && !focused && info === 'chords' && !practicing
  const hideNames=useMentor(s=>s.memory&&s.stage>=2)
  const savedNaming=useStore(s=>s.noteNaming)
  const noteNaming=hideNames?'hidden':savedNaming
  const accidentals             = useStore((s) => s.accidentals)
  const sargamSa                = useStore((s) => resolveSa(s.sargam.sa, s.detectedKey))
  const sargamScript            = useStore((s) => s.sargam.script)
  const chordNamingStyle        = useStore((s) => s.chordNamingStyle)
  const showOctaveLabels        = useStore((s) => s.showOctaveLabels)
  const showNoteNamesOnKeyboard = useStore((s) => s.showNoteNamesOnKeyboard)
  const playbackState = useStore((s) => s.playbackState)
  const explorerKeys = useStore((s) => s.explorerKeys)
  const explorerKeyColors = useStore((s) => s.explorerKeyColors)
  const chordExplorerOpen = useStore((s) => s.chordExplorerOpen)
  const setChordExplorerOpen = useStore((s) => s.setChordExplorerOpen)
  const scaleExplorerOpen = useStore((s) => s.scaleExplorerOpen)
  const setScaleExplorerOpen = useStore((s) => s.setScaleExplorerOpen)
  const displayedChord = useStore(s => showChords ? s.displayedChord : null)
  const lockedKeys = useStore((s) => s.lockedKeys)
  const lockedColors = useStore((s) => s.lockedColors)
  const setLockedKeysStore = useStore((s) => s.setLockedKeys)
  const clearLockedKeys = useStore((s) => s.clearLockedKeys)
  // ── Explorer chord display — computed name + count from ChordExplorer/ScaleExplorer
  const explorerChordDisplay    = useStore((s) => s.explorerChordDisplay)
  // ── Chord sequence + prompter state ──────────────────────────────────────────
  const midi = useStore((s) => s.midi)
  const chordSequence = useStore((s) => s.chordSequence)
  const chordPrompterEnabled = useStore((s) => s.chordPrompterEnabled)
  const chordPrompterOpen = useStore((s) => s.chordPrompterOpen)
  const setChordPrompterOpen = useStore((s) => s.setChordPrompterOpen)
  // ── currentTime itself is NOT subscribed here — it ticks ~60x/sec during
  // playback, and subscribing to it directly would re-render this entire
  // 900-line component every tick. The only two things that actually need
  // it are (a) the current chord index below, subscribed as an already-
  // derived value so Zustand only re-renders when the RESOLVED index
  // changes (a handful of times per song, not every tick). ───────
  // ── Chord-name timing follows the same output-latency correction as the
  // keyboard's own key lights (see getOutputLatencySec() in the engine
  // hooks) — only while actually playing, since a scrub/pause isn't tied to
  // any real audio clock at all, there's nothing to lag behind. ───────────
  const currentChordIndex = useStore((s) => {
    if (!showChords) return -1
    const latency = s.playbackState === 'playing'
      ? outputLatencySec()
      : 0
    return resolveCurrentIndex(s.chordSequence, s.currentTime - latency)
  })
  // ── Reflect piano roll on keyboard (Settings › Keyboard › Testing) — a THIRD
  // exception to the "don't subscribe to raw currentTime" rule above, same
  // justification as (a): the selector returns the SAME `EMPTY_SOUNDING`
  // reference (not a fresh one) whenever the feature is off or playback is
  // actually running, so Zustand's reference check skips re-rendering on
  // every 60fps tick exactly as before — this only pays a per-render cost
  // while paused AND enabled, which is the point (live while scrubbing).
  //
  // Zustand re-invokes every selector on EVERY store change, not just ones
  // touching what it reads. Keep the visible tracks and last lookup apart so
  // changing the playhead never rebuilds the visibility filter.
  const visibleTracksRef = useRef<{
    midi: NonNullable<ReturnType<typeof useStore.getState>['midi']>
    tracks: ReturnType<typeof useStore.getState>['tracks']
    selected: NonNullable<ReturnType<typeof useStore.getState>['midi']>['tracks']
  } | null>(null)
  const reflectCacheRef = useRef<{ selected: NonNullable<typeof visibleTracksRef.current>['selected']; time: number; transpose: number; handRevision: number; result: SoundingNote[] } | null>(null)
  const reflectSounding = useStore((s) => {
    if (visibleTracksRef.current && (!s.reflectPianoRollOnKeyboard || visibleTracksRef.current.midi !== s.midi)) {
      // Do not retain a previously reflected song after closing or replacing it.
      visibleTracksRef.current = null
      reflectCacheRef.current = null
    }
    if (!s.reflectPianoRollOnKeyboard || s.playbackState === 'playing' || !s.midi) return EMPTY_SOUNDING
    // An Explorer on screen owns the keyboard: the song's notes at the
    // playhead would mix with its tiles' notes. They come back as it closes
    // or is minimised.
    if ((s.chordExplorerOpen && !s.chordExplorerMinimized) || (s.scaleExplorerOpen && !s.scaleExplorerMinimized)) return EMPTY_SOUNDING
    // ── Follows what the piano roll shows (trackShown.ts: the eye, mute and
    // solo — the same rule PianoRoll.tsx draws by), not "Lit on
    // keyboard" (track.showOnKeyboard). Those are different concepts:
    // showOnKeyboard defaults to piano/organ/chromatic-keys tracks only and
    // controls which tracks REAL playback lights on the keyboard; this
    // feature is about what you're currently looking at in the piano roll —
    // isolate a steel-guitar track by hiding the others and this should
    // reflect it too, with no separate toggle to remember. A muted or
    // soloed-out track is off the roll, so it's off here too (the user's
    // call, 2026-10-30). ──────────────────────────────────────────────────
    let visible = visibleTracksRef.current
    if (!visible || visible.midi !== s.midi || visible.tracks !== s.tracks) {
      const hasSolo = s.tracks.some(track => track.solo)
      const indices = new Set(s.tracks.filter(track => isShown(track, hasSolo)).map(track => track.index))
      visible = { midi: s.midi, tracks: s.tracks, selected: s.midi.tracks.filter(track => indices.has(track.index)) }
      visibleTracksRef.current = visible
    }
    if (!visible.selected.length) return EMPTY_SOUNDING
    const transpose = s.detectedKey?.transpose ?? 0
    const cached = reflectCacheRef.current
    if (cached && cached.selected === visible.selected && cached.time === s.currentTime && cached.transpose === transpose && cached.handRevision === s.handCheckRev) return cached.result
    const result = notesSoundingAt(visible.selected, s.currentTime, transpose)
    reflectCacheRef.current = { selected: visible.selected, time: s.currentTime, transpose, handRevision: s.handCheckRev, result }
    return result
  })
  const reflectKeys = useMemo(() => new Set(reflectSounding.map(s => s.midi)), [reflectSounding])
  const noteEditorActiveForColours = useStore((s) => s.noteEditorActive)
  const showHandLetters = useStore((s) => s.showHandLetters)
  const computerPiano = useComputerPiano()
  const playbarVisible = useStore(playbarOn)   // practice mode may decide it for itself
  const shiftHeldRef = useRef(false)
  // ── Tracks whether the primary mouse button is held, enabling glissando drag ──
  const isMouseDown = useRef(false)
  // ── Glissando keyboard light — instant swap, no fade timer. A timer-based
  // ring (even a short one) still overlaps neighboring keys during a fast
  // sweep since keys cross faster than any ring duration; only the currently-
  // entered key should ever be lit, extinguished the instant the next one is. ──
  const glissandoKeyRef = useRef<number | null>(null)
  const lightGlissandoKey = useCallback((midi: number) => {
    const prev = glissandoKeyRef.current
    const { activeKeys, activeKeyColors } = useStore.getState()
    const nk = new Set(activeKeys)
    const nc = new Map(activeKeyColors)
    if (prev !== null && prev !== midi) { nk.delete(prev); nc.delete(prev) }
    nk.add(midi)
    nc.set(midi, GLISSANDO_COLOR)
    useStore.setState({ activeKeys: nk, activeKeyColors: nc })
    glissandoKeyRef.current = midi
  }, [])
  const clearGlissandoKey = useCallback(() => {
    const prev = glissandoKeyRef.current
    if (prev === null) return
    const { activeKeys, activeKeyColors } = useStore.getState()
    const nk = new Set(activeKeys); nk.delete(prev)
    const nc = new Map(activeKeyColors); nc.delete(prev)
    useStore.setState({ activeKeys: nk, activeKeyColors: nc })
    glissandoKeyRef.current = null
  }, [])
  // ── Compute structured inversion display for explorer chord ───────────────
  const explorerDisplay = useMemo(() => {
    if (!explorerChordDisplay || explorerKeys.size === 0) return null
    const bassNoteMidi = Math.min(...explorerKeys)
    return formatInversionDisplay(
      explorerChordDisplay.name, explorerChordDisplay.invCount, explorerChordDisplay.noteCount,
      bassNoteMidi, noteNaming, accidentals, true,
    )
  }, [explorerChordDisplay, explorerKeys, noteNaming, accidentals])

  // ── Current chord from pre-computed sequence — always tracks currentTime,
  // including while paused, so scrubbing/shift-scrolling the playhead while
  // paused updates the display instead of it sticking on whatever was last
  // shown when playback stopped. currentChordIndex is itself the selected
  // (already-resolved) store value — see the subscription above. ──────────
  const currentIndex = currentChordIndex
  const sequenceChord = currentIndex >= 0 ? chordSequence[currentIndex] : null

  // ── Chord-display legibility fix (two independent root causes, both real):
  // 1. sequenceChord flips the instant currentTime crosses into a new chord
  //    event, with no floor — a fast passage with closely-spaced distinct
  //    chords flickers faster than a human can read.
  // 2. Nothing ever signalled "this just changed" — a slow passage's chord
  //    can silently swap (e.g. Am → Am7) with zero visual cue, reading as
  //    stuck even though it genuinely updated.
  // heldChordEvent enforces a minimum real (wall-clock, not track-time —
  // legibility is about human perception, not playback speed) display
  // duration; justChanged pulses briefly on every actual value change.
  const MIN_CHORD_DISPLAY_MS = 300
  const CHORD_FLASH_MS = 350
  const [heldChordEvent, setHeldChordEvent] = useState<typeof sequenceChord>(null)
  const [chordJustChanged, setChordJustChanged] = useState(false)
  const lastChordChangeAtRef = useRef(0)
  const chordHoldTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const chordFlashTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!sequenceChord) {
      if (chordHoldTimeoutRef.current) clearTimeout(chordHoldTimeoutRef.current)
      setHeldChordEvent(null)
      return
    }
    if (heldChordEvent && heldChordEvent.time === sequenceChord.time && heldChordEvent.name === sequenceChord.name) return

    const apply = () => {
      setHeldChordEvent(sequenceChord)
      lastChordChangeAtRef.current = performance.now()
      setChordJustChanged(true)
      if (chordFlashTimeoutRef.current) clearTimeout(chordFlashTimeoutRef.current)
      chordFlashTimeoutRef.current = setTimeout(() => setChordJustChanged(false), CHORD_FLASH_MS)
    }

    // ── Paused (scrubbing): apply instantly, no hold delay or flash — the
    // 300ms minimum-display exists to stop real-time playback from
    // flickering faster than a human can read; a scrub gesture is already
    // paced by the user's own mouse, so holding it back just reads as lag. ──
    if (playbackState !== 'playing') {
      if (chordHoldTimeoutRef.current) clearTimeout(chordHoldTimeoutRef.current)
      setHeldChordEvent(sequenceChord)
      return
    }

    const elapsed = performance.now() - lastChordChangeAtRef.current
    if (elapsed >= MIN_CHORD_DISPLAY_MS) {
      apply()
    } else {
      if (chordHoldTimeoutRef.current) clearTimeout(chordHoldTimeoutRef.current)
      chordHoldTimeoutRef.current = setTimeout(apply, MIN_CHORD_DISPLAY_MS - elapsed)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sequenceChord, playbackState])

  useEffect(() => () => {
    if (chordHoldTimeoutRef.current) clearTimeout(chordHoldTimeoutRef.current)
    if (chordFlashTimeoutRef.current) clearTimeout(chordFlashTimeoutRef.current)
  }, [])

  // ── Right-click menu on the playback chord display, paused only — "Show on
  // keyboard" (auto-lock) and "Open in Chord Explorer". Both act on the exact
  // voicing sounding under the paused playhead (notesSoundingAt), so the
  // register AND the inversion match the file — not heldChordEvent.realMidi,
  // which is only the thin snapshot taken when the chord name last changed
  // (a passing/anticipation bass note there was showing as a lone key). ─────
  const [chordCtxMenu, setChordCtxMenu] = useState<{
    x: number; y: number
    structured: { rootPitchClass: number; intervals: string[]; rawRootName: string }
    realMidi: number[]      // real voicing from the file — "Show on keyboard"
    explorerMidi: number[]  // clean compact voicing — "Open in Chord Explorer"
    displayName: string
    inversionCount: number
  } | null>(null)
  const chordCtxMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!chordCtxMenu) return
    const onMouseDown = (e: MouseEvent) => {
      if (chordCtxMenuRef.current && !chordCtxMenuRef.current.contains(e.target as Node)) setChordCtxMenu(null)
    }
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setChordCtxMenu(null) }
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [chordCtxMenu])

  const handleChordContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    if (playbackState === 'playing' || !heldChordEvent?.structured) return

    // ── Real voicing under the paused playhead — every note, from VISIBLE
    // tracks (same field PianoRoll.tsx checks, and the same one the "Reflect
    // piano roll on keyboard" toggle now uses — not "Lit on keyboard", which
    // defaults to piano/organ only and is a real-playback concept), whose
    // sustain window spans currentTime, transpose-matched to detection.
    // Falls back to the held event's snapshot only if the playhead sits in
    // a genuine gap (< 2 notes ringing). Scoping to visible tracks (not
    // every non-drum track in the file) means this always agrees with what
    // the reflect toggle is already showing — right-clicking to lock a
    // chord no longer adds a second, differently-voiced copy on top of it,
    // and hiding every track but the one you're studying (e.g. an isolated
    // guitar part) is enough on its own, no separate toggle to remember. ───
    const st = useStore.getState()
    const loadedMidi = st.midi
    const transpose = st.detectedKey?.transpose ?? 0
    const hasSolo = st.tracks.some(track => track.solo)
    const litIndices = new Set(st.tracks.filter(track => isShown(track, hasSolo)).map(track => track.index))
    const litTracks = loadedMidi ? loadedMidi.tracks.filter(t => litIndices.has(t.index)) : []
    const sounding = notesSoundingAt(litTracks, st.currentTime, transpose)
    const useLive = sounding.length >= 2
    const rawMidi = useLive ? sounding.map(s => s.midi) : heldChordEvent.realMidi

    // ── Chord IDENTITY always matches what's already on screen (heldChordEvent)
    // — right-clicking a chord must never show a different chord than the one
    // you right-clicked. `notesSoundingAt` pools every note across the file
    // with no melody/harmony filtering, unlike the live detector's carefully-
    // scoped read, so re-detecting the chord from it (the previous behaviour)
    // could — and did — name something else entirely the moment another
    // track had so much as one extra note sounding at that instant.
    // Only the VOICING (register, bass note, inversion) below is re-read from
    // the real notes ringing at the exact playhead — never the identity. ────
    const structured = heldChordEvent.structured
    const bassPc = rawMidi.length ? Math.min(...rawMidi) % 12 : structured.rootPitchClass
    const invInfo = inversionForKnownChord(structured.rootPitchClass, structured.intervals, bassPc)
    const inversionCount = invInfo.ordinal ? Number(invInfo.ordinal) : 0
    const displayName = localizeChord(structured.rawRootName, noteNaming, accidentals, chordNamingStyle) ?? structured.rawRootName

    // ── A clean, compact single-octave voicing of the NAMED chord — kept for
    // "Open in Chord Explorer" (which wants a canonical shape, not the raw
    // register the file happens to use) and as a fallback for "Show on
    // keyboard" on the rare beat where nothing is actually ringing from any
    // lit track. Keeps the real bass note so slash chords still read right
    // (Baug/G → G lowest). ─────────────────────────────────────────────────
    const compact = buildCompactVoicing(structured.rootPitchClass, structured.intervals, bassPc, targetRange({ keyboardSize, keyboardOctave }))
    // "Show on keyboard" gets the REAL voicing — exact register, exact
    // inversion, exact doublings, matching the piano roll — not a rebuilt
    // one. Falls back to the compact shape only if nothing real is available.
    const realMidi = rawMidi.length > 0 ? rawMidi : compact
    const explorerMidi = compact.length > 0 ? compact : rawMidi

    // ── Offset from the exact click point — the menu's top-left corner
    // anchors right where you click (ContextMenu.tsx), which sat the menu
    // directly over the chord name it was triggered from. Nudged right and
    // up so the name stays visible underneath instead of getting covered. ──
    setChordCtxMenu({ x: e.clientX + 24, y: e.clientY - 78, structured, realMidi, explorerMidi, displayName, inversionCount })
  }, [playbackState, heldChordEvent, noteNaming, accidentals, chordNamingStyle, keyboardSize, keyboardOctave, computerPiano])

  const handleShowChordOnKeyboard = useCallback(() => {
    if (!chordCtxMenu) return
    // a locked chord and an Explorer never light the keyboard at once
    if (chordExplorerOpen || scaleExplorerOpen) { setChordCtxMenu(null); return }
    const { realMidi, displayName, inversionCount } = chordCtxMenu
    // the real voicing from the file, with its real inversion, so the window
    // names it exactly as the chord display did
    lockChord(realMidi, displayName, inversionCount)
    setChordCtxMenu(null)
  }, [chordCtxMenu, chordExplorerOpen, scaleExplorerOpen])

  const handleOpenChordInExplorer = useCallback(() => {
    if (!chordCtxMenu) return
    const { structured, explorerMidi, inversionCount } = chordCtxMenu
    useStore.getState().setPendingChordExplorerSeed({
      rootPitchClass: structured.rootPitchClass,
      intervals: structured.intervals,
      voicing: explorerMidi,
      inversionCount,
    })
    setChordExplorerOpen(true)
    setChordCtxMenu(null)
  }, [chordCtxMenu, setChordExplorerOpen])

  // ── One-line hint on the playback chord display — text depends on whether
  // the context menu would actually do anything right now. Only attached to
  // the element when there's a real chord to hint about (see chordTooltip.box
  // usage below), not on the empty "— — —" placeholder. ─────────────────────
  const showChordTooltip = playbackState === 'playing' ? !!heldChordEvent : !!heldChordEvent?.structured
  const chordTooltip = useTooltip<HTMLDivElement>(
    { title: playbackState === 'playing' ? t`Pause to study the chord` : t`Right-click to see the chord` },
    { oneLine: true },
  )

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const holdRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // A hold outlives a change to the active keys, but not this keyboard.
  useEffect(() => () => {
    if (holdRef.current) clearTimeout(holdRef.current)
  }, [])
  // Clear chord when playback stops
  useEffect(() => {
    if (playbackState === 'stopped') {
      if (debounceRef.current) clearTimeout(debounceRef.current)
      if (holdRef.current) clearTimeout(holdRef.current)
      useStore.getState().setDisplayedChord(null)
    }
  }, [playbackState])

  // Clear displayed chord when either explorer closes
  useEffect(() => {
    if (!chordExplorerOpen) {
      useStore.getState().setDisplayedChord(null)
      if (debounceRef.current) { clearTimeout(debounceRef.current); debounceRef.current = null }
      if (holdRef.current) { clearTimeout(holdRef.current); holdRef.current = null }
    }
  }, [chordExplorerOpen])

  useEffect(() => {
    if (!scaleExplorerOpen) {
      useStore.getState().setDisplayedChord(null)
    }
  }, [scaleExplorerOpen])

  // ── Tracks Shift key state for chord-lock mode ────────────────────────────
  useEffect(() => {
    const down = (e: KeyboardEvent) => { if (e.key === 'Shift') shiftHeldRef.current = true }
    const up = (e: KeyboardEvent) => { if (e.key === 'Shift') shiftHeldRef.current = false }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up) }
  }, [])

  // ── Clears drag state when mouse is released anywhere on the page ─────────
  useEffect(() => {
    const up = () => { isMouseDown.current = false; clearGlissandoKey() }
    window.addEventListener('mouseup', up)
    return () => window.removeEventListener('mouseup', up)
  }, [])

  // ── The keys drawn: keyViewLo..keyViewHi (during a size glide, both the old
  // and the new keyboard's keys, sliding in and out at the edges) ──────────
  const min = keyViewLo, max = keyViewHi
  const keys = useMemo(() => {
    const list: { midi: number; isBlack: boolean }[] = []
    for (let m = min; m <= max; m++) list.push({ midi: m, isBlack: isBlackKey(m) })
    return list
  }, [min, max])
  const whiteKeys = useMemo(() => keys.filter(k => !k.isBlack), [keys])
  const blackKeys = useMemo(() => keys.filter(k => k.isBlack), [keys])

  // ── Key layout — same formula as the piano roll (utils/keyLayout.ts),
  // through the same view, so keys and lanes always line up, mid-glide too.
  const keyRatios = useMemo(() => buildKeyLayoutView(keyView, min, max), [keyView, min, max])
  const lightBounds = useMemo(() => keyLightBounds(keyRatios, min), [keyRatios, min])
  const labelScale = labelScaleFor(keyView)

  // ── Portable keyboards: a note past the edges lights the key with the same
  // name an octave (or more) in, fainter — so all of the music still shows ──
  const fold = foldRange({ keyboardSize, keyboardOctave })

  // "Reflect on keyboard" — the paused song's notes in their own track (or
  // left/right hand) colours, exactly as playback lights them: amber belongs
  // to the tools (Explorers, glissando), so a chord auditioned over a paused
  // song stays tellable apart from the song's own notes.
  const reflecting = reflectSounding.length > 0
  const trackStates = useStore(s => reflecting ? s.tracks : null)
  const handRevision = useStore(s => reflecting ? s.handCheckRev : 0)
  // Only classify tracks actually heard during paused reflection. Reuse
  // those results as the user scrubs across the same song.
  const reflectedHand = useMemo(() => {
    const byIndex = new Map<number, boolean>()
    return (index: number) => {
      const cached = byIndex.get(index)
      if (cached !== undefined) return cached
      const notes = midi?.tracks.find(t => t.index === index)?.notes
      const homogeneous = !!notes && isHomogeneousHandTrack(notes)
      byIndex.set(index, homogeneous)
      return homogeneous
    }
  }, [midi, handRevision])
  const reflectColors = useMemo(() => {
    const m = new Map<number, string>()
    if (!trackStates) return m
    for (const n of reflectSounding) {
      const base = trackStates.find(t => t.index === n.trackIndex)?.color ?? 'var(--text-amber)'
      m.set(n.midi, liveHandColor(n, base, reflectedHand(n.trackIndex)))
    }
    return m
  }, [reflectSounding, trackStates, reflectedHand, noteEditorActiveForColours])

  const freePlay = !midi && !practicing
  const foldMin = fold?.min, foldMax = fold?.max
  // All keys share one sparse snapshot per attack. Preserve unchanged tint
  // references so only the pressed key and affected neighbours render.
  const selectLighting = useMemo<LightingSelector>(() => {
    // Scratch never escapes the selector. Published tint maps stay immutable.
    const scratch = { keys: new Set<number>(), colors: new Map<number, string>() }
    let previous: ReturnType<typeof keyboardSnapshot> | undefined
    let snapshot: Lighting = { tints: new Map(), lights: [] }
    return state => {
      const { live, pulse: waitPulse, activeKeys, activeKeyColors } = state
      if (previous?.live === live && previous.pulse === waitPulse &&
          previous.activeKeys === activeKeys && previous.activeKeyColors === activeKeyColors) return snapshot
      const { midiHeldKeys: held, midiHeldColors: heldColors } = live
      const { keys: lit, colors } = mergeKeyLights({
        active: { keys: activeKeys, colors: activeKeyColors }, held, heldColors,
        song: { keys: reflectKeys, colors: reflectColors },
        explorer: { keys: explorerKeys, colors: explorerKeyColors },
        locked: { keys: lockedKeys, colors: lockedColors },
      }, scratch)
      const tints = new Map<number, KeyTint>()
      const lights: KeyLight[] = []
      function add(pitch: number, source: number) {
        const black = isBlackKey(pitch)
        const matched = heldColors.has(pitch)
        const glowing = keyEffects && (practicing ? heldColors.has(source) : held.has(source) || activeKeys.has(source))
        let color = colors.get(source) ?? 'var(--text-amber)'
        if (freePlay && held.has(source)) color = freePlayColor(freePlayHue(pitch, keyView))
        else if (source !== pitch)
          color = `color-mix(in srgb, ${color} 50%, ${black ? 'var(--border-row)' : 'var(--key-white-bg)'})`
        const old = snapshot.tints.get(pitch)
        tints.set(pitch, old && old.color === color && old.glowing === glowing && old.matched === matched
          ? old : { color, glowing, matched })
        const ratio = keyRatios[pitch - min]
        if (glowing && (matched || !waitPulse.has(pitch)) && ratio && ratio.x < 1 && ratio.x + ratio.width > 0)
          lights.push({ ...lightBounds[pitch - min], x: ratio.x + ratio.width / 2, width: ratio.width, black,
            color: black ? blackKeyLight(color) : whiteKeyLight(color) })
      }
      for (const pitch of lit) {
        add(pitch, pitch)
        if (foldMin === undefined || foldMax === undefined || (pitch >= foldMin && pitch <= foldMax)) continue
        const folded = foldIntoRange(pitch, foldMin, foldMax)
        if (!lit.has(folded) && !tints.has(folded)) add(folded, pitch)
      }
      previous = state
      const unchanged = lights.length === snapshot.lights.length && lights.every((light, i) => {
        const prev = snapshot.lights[i]
        return prev.x === light.x && prev.width === light.width && prev.black === light.black && prev.left === light.left && prev.right === light.right && prev.color === light.color
      })
      snapshot = { tints, lights: unchanged ? snapshot.lights : lights }
      return snapshot
    }
  }, [reflectKeys, reflectColors, explorerKeys, explorerKeyColors, lockedKeys,
    lockedColors, keyEffects, practicing, freePlay, keyView, keyRatios, lightBounds, min, whiteKeyLight, foldMin, foldMax])

  // ── Keyboard activation for the CHORDS/SCALES/prompter triggers below —
  // they were span/div onClick with no keyboard path at all (a keyboard-only
  // user couldn't open either explorer). Enter/Space matches the piano
  // keys' own activation pattern elsewhere in this file. ───────────────────
  const activateOnKey = (fn: () => void) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn() }
  }

  // ── Manual chord detection — playback display is now sourced from chordSequence ─
  useEffect(() => {
    if (!showChords || lockedKeys.size > 0) {
      if (debounceRef.current) clearTimeout(debounceRef.current)
      if (holdRef.current) clearTimeout(holdRef.current)
      if (!showChords && useStore.getState().displayedChord) useStore.getState().setDisplayedChord(null)
      return
    }
    // ── Explorer manages its own chord display — skip detection while open ──
    if (chordExplorerOpen || scaleExplorerOpen) return
    // ── Skip during playback — sequenceChord handles display ─────────────────
    if (playbackState === 'playing') {
      if (debounceRef.current) { clearTimeout(debounceRef.current); debounceRef.current = null }
      if (holdRef.current) { clearTimeout(holdRef.current); holdRef.current = null }
      return
    }
    let lastChordKeys: ReadonlySet<number> | undefined
    const update = ({ live: { midiHeldKeys: held }, activeKeys }: ReturnType<typeof keyboardSnapshot>) => {
      let chordKeys = held.size ? held : activeKeys
      if (held.size && activeKeys.size) {
        chordKeys = new Set(activeKeys)
        for (const pitch of held) chordKeys.add(pitch)
      }
      if (lastChordKeys && lastChordKeys.size === chordKeys.size) {
        let same = true
        for (const key of chordKeys) if (!lastChordKeys.has(key)) { same = false; break }
        if (same) return
      }
      lastChordKeys = chordKeys
      if (chordKeys.size >= CHORD_MIN_NOTES) {
        if (debounceRef.current) clearTimeout(debounceRef.current)
        if (holdRef.current) { clearTimeout(holdRef.current); holdRef.current = null }
        debounceRef.current = setTimeout(() => {
          const raw = detectChord(chordKeys)
          const localized = localizeChord(raw, noteNaming, accidentals, chordNamingStyle)
          if (localized) {
            useStore.getState().setDisplayedChord(localized)
            holdRef.current = setTimeout(() => useStore.getState().setDisplayedChord(null), CHORD_HOLD_MS)
          }
        }, CHORD_DEBOUNCE_MS)
      } else {
        if (debounceRef.current) { clearTimeout(debounceRef.current); debounceRef.current = null }
      }
    }
    // The snapshot already coalesces simultaneous playback and live keys.
    update(useKeyboardSnapshot.getState())
    const off = useKeyboardSnapshot.subscribe((state, prev) => {
      if (state.live.midiHeldKeys !== prev.live.midiHeldKeys || state.activeKeys !== prev.activeKeys) update(state)
    })
    return () => {
      off()
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [showChords, lockedKeys.size, chordExplorerOpen, scaleExplorerOpen, noteNaming, accidentals, chordNamingStyle, playbackState])


  // isGlissando: true when triggered by a drag-continuation (mouse held down,
  // entering a new key) rather than the initial mousedown. The visual light
  // for these is driven directly here (lightGlissandoKey — instant swap, no
  // fade timer) instead of the normal timed ring, since any timer duration
  // still overlaps neighboring keys during a fast sweep.
  const handleKeyClick = useCallback((midi: number, isGlissando = false) => {
    // Dev Tools › Play without a keyboard: in practice mode a click is playing
    if (devClickKey(midi, isGlissando)) return
    // Shift+Click locks a chord — not while an Explorer has the keyboard
    if (shiftHeldRef.current && !chordExplorerOpen && !scaleExplorerOpen) {
      const next = new Set(lockedKeys)
      const nextColors = new Map(lockedColors)
      if (next.has(midi)) {
        next.delete(midi)
        nextColors.delete(midi)
      } else {
        next.add(midi)
        nextColors.set(midi, 'var(--lock-chord-color)')
        const playNote = (window as any).__praxianoPlayNote
        if (playNote) playNote(midi, 0.7, 600, undefined, false)
      }
      setLockedKeysStore(next, nextColors)
      // ── Detect chord once on the new note set; seed inversion count from detection ─
      // Must start at the detected inversion number, not 0 — locking C-F-A on an F
      // chord is 2nd inversion; starting at 0 would miscount all subsequent cycling.
      const info = next.size >= 2 ? detectChordWithInversion(next) : null
      const localized = info ? localizeChord(info.name, noteNaming, accidentals, chordNamingStyle) : null
      useStore.getState().setOriginalLockedChordName(localized)
      useStore.getState().setLockedInversionCount(info?.ordinal ? Number(info.ordinal) : 0)
      useStore.getState().setLockedChordNoteCount(next.size)
    } else {
      if (lockedKeys.size > 0) clearLockedKeys()
      const playNote = (window as any).__praxianoPlayNote
      if (isGlissando) {
        lightGlissandoKey(midi)
        pushHitEffect(midi, 'var(--text-amber)')
        if (playNote) playNote(midi, 0.7, 60, undefined, false)
      } else {
        if (playNote) playNote(midi, 0.7, 500, undefined, true, undefined, false)
        pushHitEffect(midi, 'var(--text-amber)')
      }
    }
  }, [lockedKeys, lockedColors, noteNaming, accidentals, chordNamingStyle, setLockedKeysStore, clearLockedKeys, lightGlissandoKey, chordExplorerOpen, scaleExplorerOpen])

  const keyContainerRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const root = keyContainerRef.current
    if (root) return registerKeys(root, keyRatios, min)
  }, [keyRatios, min])
  const [keyboardWidth, setKeyboardWidth] = useState(0)
  const [keyHeight, setKeyHeight] = useState(130)

  // Proportional to key width — ratio 4.0 gives natural-looking keys on screen
  // (real piano is 1:6.4 but that's too tall for a UI element). 80–140 px for
  // 61/73/88 keys; a portable keyboard's wider keys may grow taller, smoothly
  // with the view as it glides (keyHeightFor, utils/keyView.ts).
  const keyViewRef = useRef(keyView)
  keyViewRef.current = keyView
  const updateKeyHeight = useCallback(() => {
    const el = keyContainerRef.current
    const w = el?.clientWidth
    if (!w) return
    setKeyboardWidth(w)
    setKeyHeight(keyHeightFor(w, keyViewRef.current, window.innerHeight))
  }, [])
  useEffect(() => {
    const el = keyContainerRef.current
    if (!el) return
    updateKeyHeight()
    const ro = new ResizeObserver(updateKeyHeight)
    ro.observe(el)
    window.addEventListener('resize', updateKeyHeight)
    return () => { ro.disconnect(); window.removeEventListener('resize', updateKeyHeight) }
  }, [updateKeyHeight])
  useEffect(() => { updateKeyHeight() }, [keyView, updateKeyHeight])

  useTrackKeyboardTop(keyContainerRef, playbarVisible)

  const chordName = (
    <div
      data-tour="chord-name"
      onContextMenu={handleChordContextMenu}
      ref={showChordTooltip && !explorerDisplay ? chordTooltip.ref : undefined}
      onMouseEnter={showChordTooltip && !explorerDisplay ? chordTooltip.onMouseEnter : undefined}
      onMouseLeave={showChordTooltip && !explorerDisplay ? chordTooltip.onMouseLeave : undefined}
      style={{ display: 'flex', alignItems: 'baseline', gap: 5, minWidth: 80, justifyContent: 'center' }}
    >
      {showChordTooltip && !explorerDisplay && chordTooltip.box}
      {explorerDisplay ? (
        // ── Explorer chord: chord/bass amber + ordinal grey ────────────
        <>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--text-md)', fontWeight: 700, color: 'var(--text-amber)', letterSpacing: '0.05em', userSelect: 'none' }}>
            {explorerDisplay.chordLabel}
          </span>
          {explorerDisplay.ordinal && (
            <span style={{ fontFamily: 'var(--font-ui)', fontSize: 10, color: 'var(--text-default)', userSelect: 'none' }}>
              {explorerDisplay.ordinal}
              <span style={{ fontSize: 7, verticalAlign: 'super' }}>{ordinalSuffix(Number(explorerDisplay.ordinal))}</span>
              {' '}{t`inv`}
            </span>
          )}
        </>
      ) : (heldChordEvent || displayedChord) ? (
        // ── Sequence (playback) or manual chord: slash-split rendered ──
        // Brief glow on genuine change — heldChordEvent already enforces
        // the minimum legible display duration (see effect above).
        (() => {
          const name = heldChordEvent?.name ?? displayedChord ?? ''
          const flash = chordJustChanged && !!heldChordEvent
          const slashIdx = name.indexOf('/')
          const mainStyle: React.CSSProperties = {
            fontFamily: 'var(--font-mono)', fontSize: 'var(--text-md)', fontWeight: 700, color: 'var(--text-amber)', letterSpacing: '0.05em', userSelect: 'none',
            textShadow: flash ? '0 0 8px var(--text-amber)' : 'none',
            transition: 'text-shadow 0.35s ease-out',
          }
          if (slashIdx < 0) {
            return <span style={mainStyle}>{name}</span>
          }
          return (
            <>
              <span style={mainStyle}>{name.slice(0, slashIdx)}</span>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-active)', letterSpacing: '0.04em', userSelect: 'none' }}>
                {name.slice(slashIdx)}
              </span>
            </>
          )
        })()
      ) : (
        // ── Empty state ────────────────────────────────────────────────
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, fontWeight: 400, color: 'var(--text-chord-placeholder)', letterSpacing: '0.03em', transition: 'color 0.2s' }}>
          {'— — —'}
        </span>
      )}
    </div>
  )

  // Naming and shortcuts change with settings or range, not with key velocity.
  const captions = useMemo(() => keys.map(({ midi: pitch }) => {
    const name = getNoteLabel(pitch, noteNaming, accidentals)
    return {
      accessible: t`Play ${name || 'note'}`,
      shortcut: computerPiano.enabled ? computerPianoLabel(pitch, computerPiano.octave) : undefined,
      idle: pitch % 12 === 0 && showOctaveLabels ? name : null,
      played: showNoteNamesOnKeyboard ? noteLabelText(pitch, noteNaming, accidentals, { sa: sargamSa, script: sargamScript }) : null,
    }
  }), [keys, noteNaming, accidentals, sargamSa, sargamScript, showOctaveLabels,
    showNoteNamesOnKeyboard, computerPiano.enabled, computerPiano.layout, computerPiano.octave, computerPiano.shiftLayer])

  // Stable across attacks. Each key receives only its own lighting, labels
  // and adjacent borders, so a chord doesn't rebuild the whole keyboard.
  const renderKey = useCallback(({
    pitch, black, ratio, pulse, color, glowing, locked, finger, suggested, leftActive, rightActive,
  }: KeyAppearance) => {
    const keyWidth = keyboardWidth * ratio.width
    const colorHand = showHandLetters && finger === undefined && keyWidth >= 12 ? getColorHand(color) : null
    const { accessible, shortcut, idle, played } = captions[pitch - min]
    const label = color ? played : idle
    return (
      <div
        data-black-key={black ? '' : undefined}
        data-black-lit={black && color ? '' : undefined}
        data-android-note={pitch}
        data-key-glow={glowing || undefined}
        onMouseDown={e => { if (isAndroidApp || !e.shiftKey || usesLiveScreenKeys(practicing)) return; e.preventDefault(); isMouseDown.current = true; handleKeyClick(pitch) }}
        onMouseEnter={() => { if (isMouseDown.current && !usesLiveScreenKeys(practicing)) handleKeyClick(pitch, true) }}
        tabIndex={0}
        role="button"
        aria-label={accessible}
        onKeyDown={e => {
          if (e.key !== 'Enter' && e.key !== ' ') return
          e.preventDefault()
          e.stopPropagation()
          if (e.repeat) return
          if (!isAndroidApp && !usesLiveScreenKeys(practicing)) handleKeyClick(pitch)
          else playFocusedKey(pitch, true)
        }}
        onKeyUp={e => {
          if (e.key !== 'Enter' && e.key !== ' ') return
          e.preventDefault()
          e.stopPropagation()
          playFocusedKey(pitch, false)
        }}
        onBlur={() => playFocusedKey(pitch, false)}
        style={black ? {
          position: 'absolute', top: 0, cursor: 'pointer', pointerEvents: 'auto', touchAction: 'none',
          left: `${ratio.x * 100}%`, width: `${ratio.width * 100}%`, height: `${blackKeyHeight * 100}%`,
          ['--glow-color' as string]: glowing && color ? blackKeyLight(color) : undefined,
          ['--pressed-key' as string]: color ?? (freePlay ? freePlayColor(freePlayHue(pitch, keyView)) : undefined),
          // Keep the raised face and its shadow stable across attacks.
          // Only the non-interactive colour overlay changes on release.
          background: 'linear-gradient(180deg, #080b10 0%, #252a34 8%, #0c1017 75%, #343b47 90%, #596271 91%, #11151c 95%, #030506 100%)',
          borderRadius: '0 0 4px 4px',
          border: '1px solid var(--bg-modal-header)',
          borderTopWidth: 0,
          boxShadow: 'inset 1px 0 #ffffff35, inset -2px 0 #0006, 0 2px #02061066, 1px 4px #02061030',
          ['--black-lit-shadow' as string]: glowing ? 'var(--played-key-shadow)' : color && keyEffects && locked && !practicing
            ? `inset 1px 0 #ffffff50, inset -1px 0 #06132a50, 0 0 9px 1px color-mix(in srgb, ${color} 55%, transparent)`
            : undefined,
          transition: 'none',
          zIndex: 2,
        } : {
          position: 'absolute', top: 0, bottom: 0, zIndex: pulse ? 1 : undefined, left: `${ratio.x * 100}%`, width: `${ratio.width * 100}%`,
          touchAction: 'none', boxSizing: 'border-box', display: 'flex', flexDirection: 'column',
          justifyContent: 'flex-end', alignItems: 'center', paddingBottom: 4, cursor: 'pointer',
          ['--pressed-key' as string]: color ? whiteKeyLight(color) : (freePlay ? freePlayColor(freePlayHue(pitch, keyView)) : undefined),
          background: color ? 'var(--key-finish) var(--pressed-key)' : 'linear-gradient(180deg, #abb3bf 0%, #e4e9f0 10%, #fafbff 72%, #fff 94%, #b0bac9 96%, #798292 100%)',
          borderRadius: '0 0 3px 3px',
          borderRight: !color ? '1px solid var(--key-white-border)' : rightActive ? '1px solid var(--key-active-border)' : '1px solid transparent',
          borderLeft: color && leftActive ? '1px solid var(--key-active-border)' : 'none',
          boxShadow: glowing ? 'var(--played-key-shadow)' : color && keyEffects && locked && !practicing
            ? `inset 1px 0 #ffffff45, inset -1px 0 #06132a30, 0 0 10px 1px color-mix(in srgb, ${color} 55%, transparent)`
            : 'inset 1px 0 1px #ffffff99, inset -2px 0 3px #17223530, inset 0 3px 5px #10142640',
          transition: 'none',
          minWidth: 0,
        }}
      >
        {pulse && <WaitPulse colour={black ? blackKeyLight(pulse) : whiteKeyLight(pulse)} />}
        {black ? <>
          {/* ── Hand letter badge — inverted from the white-key version (light
              square + dark letter, black keys are already dark) so it reads
              at a glance which key type it's on. Sized off this key's own
              width (black keys are narrower still — 60% of a white key's
              share — hence the larger relative percentage here). ── */}
          {colorHand && (
            <span style={{
              position: 'absolute', top: 2, left: '50%', transform: 'translateX(-50%)',
              width: `clamp(7px, 70%, ${Math.round(11 * labelScale)}px)`, height: `clamp(7px, 70%, ${Math.round(11 * labelScale)}px)`,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              borderRadius: 2, background: 'var(--text-white)',
              boxShadow: '0 1px 2px rgba(0,0,0,0.4)',
              fontSize: Math.round(7 * labelScale), fontWeight: 700, lineHeight: 1,
              fontFamily: 'var(--font-mono)', color: 'var(--text-near-black)',
              userSelect: 'none', pointerEvents: 'none',
            }}>
              {colorHand}
            </span>
          )}

          {finger !== undefined && <FingerCircle finger={finger} black scale={Math.min(labelScale, Math.max(0.6, (keyWidth - 4) / 15))} suggested={suggested} />}
          {shortcut && <ComputerKeyLabel shortcut={shortcut} />}
          {!shortcut && keyWidth >= 17 * labelScale && color && showNoteNamesOnKeyboard && noteNaming !== 'hidden' && (
            <span style={{
              position: 'absolute', bottom: 3, left: '50%',
              transform: 'translateX(-50%)',
              fontSize: Math.round(((chordExplorerOpen || scaleExplorerOpen) ? 8 : 7) * labelScale), fontFamily: 'var(--font-mono)', fontWeight: 700,
              color: 'var(--key-note-name-color)', pointerEvents: 'none',
              whiteSpace: 'nowrap', textShadow: '0 1px 2px rgba(0,0,0,0.95)',
            }}>
              {played}
            </span>
          )}
        </> : <>
          {/* ── Hand letter badge — dark square + white letter, sized as a
              percentage of THIS key's own rendered width (not a fixed px),
              so it scales correctly whether the keyboard shows 61, 73, or 88
              keys — key width is inversely tied to key count, not the other
              way around, so a fixed size risks being oversized on wide keys
              or cramped on narrow ones. clamp() keeps it within sane bounds
              either way. Vertically at top:68% (just past the black keys'
              own height:'65%'), not a top-corner — a corner badge sat
              directly under the overlapping black key and was half-hidden;
              this band between the black keys' bottom edge and the note-name
              label below is always fully exposed white key, on every key. ── */}
          {colorHand && (
            <span style={{
              position: 'absolute', top: '68%', left: '50%', transform: 'translateX(-50%)',
              width: `clamp(8px, 42%, ${Math.round(13 * labelScale)}px)`, height: `clamp(8px, 42%, ${Math.round(13 * labelScale)}px)`,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              borderRadius: 2, background: 'var(--text-near-black)',
              boxShadow: '0 1px 2px rgba(0,0,0,0.4)',
              fontSize: Math.round(8 * labelScale), fontWeight: 700, lineHeight: 1,
              fontFamily: 'var(--font-mono)', color: 'var(--text-white)',
              userSelect: 'none', pointerEvents: 'none',
            }}>
              {colorHand}
            </span>
          )}
          {shortcut && <ComputerKeyLabel shortcut={shortcut} />}
          {!shortcut && label && keyWidth >= 3 + Array.from(label).length * 6 * labelScale && (
            <span
              style={{ fontWeight: 600, pointerEvents: 'none', color: color ? 'var(--text-white)' : 'var(--key-label-dim)', fontFamily: 'var(--font-mono)', fontSize: Math.round(((chordExplorerOpen || scaleExplorerOpen) ? 11 : 10) * labelScale) }}>
              {label}
            </span>
          )}

          {finger !== undefined && <FingerCircle finger={finger} black={false} scale={Math.min(labelScale, Math.max(0.6, (keyWidth - 4) / 18))} suggested={suggested} />}
        </>}
      </div>
    )
  }, [keyboardWidth, showHandLetters, captions, min, showNoteNamesOnKeyboard,
    noteNaming, practicing, handleKeyClick, freePlay,
    keyView, keyEffects, labelScale, chordExplorerOpen, scaleExplorerOpen, whiteKeyLight])

  function drawKey(k: typeof keys[number], index: number) {
    const { midi: pitch, isBlack: black } = k
    const ratio = keyRatios[pitch - min]
    if (!ratio || ratio.x >= 1 || ratio.x + ratio.width <= 0) return null
    return <PianoKey key={pitch} renderKey={renderKey} pitch={pitch} black={black} ratio={ratio}
      select={selectLighting} locked={lockedKeys.has(pitch)}
      left={black ? undefined : whiteKeys[index - 1]?.midi}
      right={black ? undefined : whiteKeys[index + 1]?.midi} />
  }
  return (
    <div data-tour="keyboard" style={{ display: 'flex', flexDirection: 'column' }}>
      {/* ── Chord bar — hidden in Presentation Mode; fixed 36px so toggling the
          prompter never shifts the row above it ── */}
      {!presentationMode && <InfoStrip/>}
      {showChords && (chordSlot && !chordPrompterOpen ? createPortal(chordName, chordSlot) : <div data-keyboard-header style={{
        height: 36,
        background: 'var(--bg-modal-header)',
        borderTop: '1px solid var(--border)',
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        transition: 'height 0.2s ease',
        overflow: 'hidden',
      }}>

        {/* ── SIMPLE MODE: single chord name centred ──────────────────────────── */}
        {!chordPrompterOpen && (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--space-2)', padding: '0 var(--space-3)', position: 'relative' }}>
            {/* ── Left: CHORDS trigger + prompter toggle ────────────────────────── */}
            <div style={{ position: 'absolute', left: 10, display: 'flex', alignItems: 'center', gap: 5 }}>
              <Tooltip title={t`Chords Explorer`} description={t`Opens a dedicated view for browsing and detecting chords across the full keyboard.`}>
                <span
                  data-tour="explorer-chords"
                  onClick={() => setChordExplorerOpen(true)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={activateOnKey(() => setChordExplorerOpen(true))}
                  style={{ fontFamily: 'var(--font-ui)', fontSize: 13, fontWeight: 600, color: 'var(--text-active)', cursor: 'pointer', userSelect: 'none' }}
                >
                  {t`Chords`}
                </span>
              </Tooltip>
              {/* ── Prompter toggle — amber when open, dim when closed, faded when no file ─ */}
              {chordPrompterEnabled && (
                <Tooltip title={t`Chord Prompter`} description={t`Shows a scrolling past → current → next chord sequence alongside the chord name, synced to playback.`}>
                  <div
                    onClick={() => midi && setChordPrompterOpen(!chordPrompterOpen)}
                    role="button"
                    tabIndex={midi ? 0 : -1}
                    aria-pressed={chordPrompterOpen}
                    onKeyDown={activateOnKey(() => midi && setChordPrompterOpen(!chordPrompterOpen))}
                    style={{ cursor: midi ? 'pointer' : 'default', color: chordPrompterOpen ? 'var(--text-amber)' : 'var(--text-default)', opacity: midi ? 1 : 0.35, display: 'flex', alignItems: 'center', transition: 'color 0.12s' }}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><rect width="10" height="8" x="7" y="8" rx="1"/></svg>
                  </div>
                </Tooltip>
              )}
            </div>

            {chordName}
            {/* ── Right: SCALES trigger ─────────────────────────────────────────── */}
            <div style={{ position: 'absolute', right: 10, display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
              <Tooltip title={t`Scales Explorer`} description={t`Opens a dedicated view for exploring scales and highlighting their notes on the keyboard.`}>
                <span
                  data-tour="explorer-scales"
                  onClick={() => setScaleExplorerOpen(true)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={activateOnKey(() => setScaleExplorerOpen(true))}
                  style={{ fontFamily: 'var(--font-ui)', fontSize: 13, fontWeight: 600, color: 'var(--text-active)', cursor: 'pointer', userSelect: 'none' }}
                >
                  {t`Scales`}
                </span>
              </Tooltip>
            </div>
          </div>
        )}

        {/* ── EXTENDED MODE: single-row layout — CHORDS + icon | sequence | SCALES ─ */}
        {chordPrompterOpen && (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', padding: '0 10px', gap: 6, minWidth: 0, overflow: 'hidden' }}>

            {/* ── Left: CHORDS trigger + prompter toggle ────────────────────── */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
              <Tooltip title={t`Chords`} description={t`Opens a dedicated view for browsing and detecting chords across the full keyboard.`}>
                <span
                  data-tour="explorer-chords"
                  onClick={() => setChordExplorerOpen(true)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={activateOnKey(() => setChordExplorerOpen(true))}
                  style={{ fontFamily: 'var(--font-ui)', fontSize: 13, fontWeight: 600, color: 'var(--text-active)', cursor: 'pointer', userSelect: 'none' }}
                >
                  {t`Chords`}
                </span>
              </Tooltip>
              {/* ── Prompter toggle (amber — always active while open) ────────── */}
              <Tooltip title={t`Chord Prompter`} description={t`Shows a scrolling past → current → next chord sequence alongside the chord name, synced to playback.`}>
                <div
                  onClick={() => setChordPrompterOpen(!chordPrompterOpen)}
                  role="button"
                  tabIndex={0}
                  aria-pressed={chordPrompterOpen}
                  onKeyDown={activateOnKey(() => setChordPrompterOpen(!chordPrompterOpen))}
                  style={{ cursor: 'pointer', color: 'var(--text-amber)', display: 'flex', alignItems: 'center', transition: 'color 0.12s' }}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><rect width="10" height="8" x="7" y="8" rx="1"/></svg>
                </div>
              </Tooltip>
            </div>

            {/* ── Centre: chord sequence (past | ‹ | current | › | next) ────────── */}
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', minWidth: 0, overflow: 'hidden' }}>
              {(() => {
                const noFile = !midi
                const noChords = !!midi && chordSequence.length === 0
                const notStarted = !!midi && chordSequence.length > 0 && currentChordIndex < 0

                if (noFile || noChords || notStarted) {
                  return (
                    <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontFamily: 'var(--font-ui)' }}>
                        {noFile ? t`Open a MIDI file` : noChords ? t`No chords detected` : t`Press play`}
                      </span>
                    </div>
                  )
                }

                // ── Priority: explorer > sequence ─────────────────────────────
                // heldChordEvent (not raw sequenceChord) enforces the minimum
                // legible display duration — see the effect above.
                const centreChord = explorerDisplay?.chordLabel ?? heldChordEvent?.name ?? '—'
                const centreFlash = chordJustChanged && !explorerDisplay && !!heldChordEvent
                const pastChords = currentIndex > 0 ? chordSequence.slice(Math.max(0, currentIndex - 4), currentIndex) : []
                const nextChords = currentIndex >= 0 ? chordSequence.slice(currentIndex + 1, currentIndex + 3) : []

                // ── Group consecutive short (< 1 bar) chords so a quick
                // ii-V-I reads as one tight cluster, not three full slots. ──
                const groupShort = (evs: typeof chordSequence): (typeof chordSequence)[] => {
                  const out: (typeof chordSequence)[] = []
                  for (const ev of evs) {
                    const last = out[out.length - 1]
                    if (ev.short && last && last[last.length - 1].short) last.push(ev)
                    else out.push([ev])
                  }
                  return out
                }

                return (
                  <>
                    {/* Past 4 chords, right-aligned */}
                    <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 5, minWidth: 0 }}>
                      {groupShort(pastChords).map((grp, gi) => (
                        <React.Fragment key={`${grp[0].time}-${grp[0].name}`}>
                          {gi > 0 && <span style={{ color: 'var(--state-disabled)', fontSize: 10, lineHeight: 1, flexShrink: 0 }}>·</span>}
                          <span style={{ display: 'flex', alignItems: 'center', gap: grp.length > 1 ? 2 : 0 }}>
                            {grp.map((ev, i) => (
                              <span
                                key={`${ev.time}-${ev.name}-${i}`}
                                style={{
                                  fontSize: grp.length > 1 ? 'calc(var(--text-xs) - 1px)' : 'var(--text-xs)',
                                  opacity: grp.length > 1 ? 0.8 : 1,
                                  fontFamily: 'var(--font-ui)', color: 'var(--text-muted)',
                                  whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 90,
                                }}
                              >
                                {ev.name}
                              </span>
                            ))}
                          </span>
                        </React.Fragment>
                      ))}
                    </div>

                    {/* ‹ separator */}
                    <span style={{ color: 'var(--state-disabled)', fontSize: 'var(--text-md)', flexShrink: 0, lineHeight: 1, padding: '0 3px' }}>‹</span>

                    {/* Current chord name only, no note names — width is intrinsic
                        to content (min 100 so short names stay centered/stable),
                        never clipped: a fixed 100px box with an ellipsis'd inner
                        span was truncating anything past ~8-9 monospace chars
                        (e.g. "F#dim7/A", "Bbm7b5"). Neighboring past/next boxes
                        are flex:1 so they yield space to this when it grows. */}
                    <div
                      onContextMenu={handleChordContextMenu}
                      ref={showChordTooltip && !explorerDisplay ? chordTooltip.ref : undefined}
                      onMouseEnter={showChordTooltip && !explorerDisplay ? chordTooltip.onMouseEnter : undefined}
                      onMouseLeave={showChordTooltip && !explorerDisplay ? chordTooltip.onMouseLeave : undefined}
                      style={{ flexShrink: 0, minWidth: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 4px' }}
                    >
                      <span style={{
                        fontFamily: 'var(--font-mono)', fontSize: 20, fontWeight: 700, color: 'var(--text-amber)', lineHeight: 1, whiteSpace: 'nowrap',
                        textShadow: centreFlash ? '0 0 4px color-mix(in srgb, var(--text-amber) 30%, transparent)' : 'none',
                        transition: 'text-shadow 0.35s ease-out',
                      }}>
                        {centreChord}
                      </span>
                      {showChordTooltip && !explorerDisplay && chordTooltip.box}
                    </div>

                    {/* › separator */}
                    <span style={{ color: 'var(--state-disabled)', fontSize: 'var(--text-md)', flexShrink: 0, lineHeight: 1, padding: '0 3px' }}>›</span>

                    {/* Next 2 chords, left-aligned */}
                    <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'flex-start', gap: 5, minWidth: 0 }}>
                      {groupShort(nextChords).map((grp, gi) => (
                        <React.Fragment key={`${grp[0].time}-${grp[0].name}`}>
                          {gi > 0 && <span style={{ color: 'var(--state-disabled)', fontSize: 10, lineHeight: 1, flexShrink: 0 }}>·</span>}
                          <span style={{ display: 'flex', alignItems: 'center', gap: grp.length > 1 ? 2 : 0 }}>
                            {grp.map((ev, i) => (
                              <span
                                key={`${ev.time}-${ev.name}-${i}`}
                                style={{
                                  fontSize: grp.length > 1 ? 'calc(var(--text-xs) - 1px)' : 'var(--text-xs)',
                                  opacity: grp.length > 1 ? 0.8 : 1,
                                  fontFamily: 'var(--font-ui)', color: 'var(--text-muted)',
                                  whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 90,
                                }}
                              >
                                {ev.name}
                              </span>
                            ))}
                          </span>
                        </React.Fragment>
                      ))}
                    </div>
                  </>
                )
              })()}
            </div>

            {/* ── Right: SCALES trigger ─────────────────────────────────────────── */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexShrink: 0 }}>
              <Tooltip title={t`Scales`} description={t`Opens a dedicated view for exploring scales and highlighting their notes on the keyboard.`}>
                <span
                  data-tour="explorer-scales"
                  onClick={() => setScaleExplorerOpen(true)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={activateOnKey(() => setScaleExplorerOpen(true))}
                  style={{ fontFamily: 'var(--font-ui)', fontSize: 13, fontWeight: 600, color: 'var(--text-active)', cursor: 'pointer', userSelect: 'none' }}
                >
                  {t`Scales`}
                </span>
              </Tooltip>
            </div>
          </div>
        )}
      </div>)}

      {/* Piano keys */}
      <div
        data-keyboard-keys
        ref={keyContainerRef}
        style={{
          position: 'relative', width: '100%', userSelect: 'none', overflow: 'hidden',
          height: keyHeight, background: 'var(--bg-deep)', borderTop: '1px solid var(--state-hover-bg)', transition: 'height 0.15s',
        }}
      >
        {/* White keys — placed by the shared key layout (not a flex row), so
            they glide with the piano roll's lanes when the size changes */}
        <div data-white-key-row style={{ position: 'absolute', inset: 0, zIndex: 0 }}>
          {whiteKeys.map(drawKey)}
        </div>
        <div data-black-key-row style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 2 }}>
          {blackKeys.map(drawKey)}
        </div>
        <KeyboardGlow select={selectLighting} />
      </div>

      {chordCtxMenu && (
        <ContextMenu ref={chordCtxMenuRef} x={chordCtxMenu.x} y={chordCtxMenu.y} minWidth={190} ariaLabel={t`Chord actions`}>
          <ContextMenuItem onClick={handleShowChordOnKeyboard}>
            {t`Show on keyboard`}
          </ContextMenuItem>
          <ContextMenuItem onClick={handleOpenChordInExplorer}>
            {t`Open in Chord Explorer`}
          </ContextMenuItem>
        </ContextMenu>
      )}
    </div>
  )
}

// ── A key the song waits for: its note's colour on the roll, slowly coming and
// going (all the notes of a chord together), until you play it (practice mode)
const WaitPulse = React.memo(function WaitPulse({ colour }: { colour: string }) {
  return <span aria-hidden className="praxiano-wait-pulse" style={{ color: colour }} />
})

const ComputerKeyLabel = React.memo(function ComputerKeyLabel({ shortcut }: { shortcut: string }) {
  return (
    <span aria-hidden="true" style={{
      position: 'absolute', bottom: 3, left: '50%', transform: 'translateX(-50%)',
      zIndex: 3, pointerEvents: 'none', fontFamily: 'var(--font-mono)',
      fontSize: 11, fontWeight: 700, lineHeight: 1.2,
      color: '#fff', background: '#242424', borderRadius: 2, padding: '0 2px',
    }}>
      {shortcut}
    </span>
  )
})
