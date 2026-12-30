import { isBlackKey } from '../utils/midiParser'
import { useLiveKeys } from '../store/liveKeys'
import { livePedal } from './livePedal'
import { inputForFrame, releaseForFrame } from '../utils/frameDiagnostics'
import { useComputerPiano } from '../store/computerPiano'
import { useTraining } from '../practice/training'
import { pushHitEffect } from '../utils/hitEffectQueue'
import { isPraxianoMidiOut } from '../utils/praxianoMidiOut'
import { isAndroidApp } from '../platform/android/runtime'
import { isPortableSize } from '../utils/keyLayout'
// ── Live input from the player's own MIDI keyboard(s) ─────────────────────────
// Uses the Web MIDI API (navigator.requestMIDIAccess), native in Electron's
// Chromium renderer. Each physical keyboard is one device (all its ports
// share a cleaned model name — see midiDeviceNames.ts). Which keyboards are
// listened to, touch response, pedals and filters come from Settings → MIDI
// Keyboard (store/midiSettings.ts).
//
// Order inside a note-on matters: the sound is triggered FIRST, straight from
// the MIDI handler, and only then the keyboard light / store update — a store
// update runs every subscriber synchronously, and none of that should sit
// between the key and the synth.

import { useEffect } from 'react'
import { useStore } from '../store'
import { isTapCapturing, registerTap } from '../utils/tapTempoSession'
import {
  useMidiSettings, midiPrefsReady, shapeVelocity, type ControlKind, type MidiDeviceInfo, type MidiOutputInfo,
} from '../store/midiSettings'
import { cleanPortName, displayName, looksVirtual } from '../utils/midiDeviceNames'
import { simAvailable } from '../utils/midiSimulator'
import { measuringInput, recordNote, countEvent } from '../utils/midiDiagnostics'
import {
  liveNoteOn as samplesNoteOn, liveNoteOff as samplesNoteOff, liveControl as samplesControl,
  livePitchBend as samplesBend, liveChannelPressure as samplesChanPressure, livePolyPressure as samplesPolyPressure,
  liveReset as samplesReset,
} from './useSamplesEngine'
import { liveNoteOn as gmNoteOn, liveSend as gmSend, liveReset as gmReset } from './useAudioEngine'
import { nativeCall } from '../audio/nativeClient'
import { nativeLivePiano } from '../audio/useNativeEngine'
import { fitKeyboard, type KeyRange } from '../utils/keyboardRange'
import { isLightEcho } from '../utils/keyLightEcho'
import { t } from '../utils/i18n'
import { MidiInputNotes } from '../utils/midiInputNotes'

const HARDWARE_COLOR = 'var(--text-amber)'

// ── Module state — one MIDI connection for the app's lifetime ────────────────
let _access: MIDIAccess | null = null
let _accessP: Promise<void> | null = null
const _listeners = new Map<string, { port: MIDIInput; handler: (e: Event) => void }>()
const _portDevice = new Map<string, string>()          // input port id -> device key
const _known = new Map<string, MidiDeviceInfo>()        // every keyboard seen this session
const _notes = new MidiInputNotes()
// Keyboards that were unplugged while "Reconnect automatically" was off —
// not listened to again until Rescan
const _waitingForRescan = new Set<string>()
// Unplugged keyboards the player removed from the list (Forget) — back when plugged in again
const _forgotten = new Set<string>()
// Keyboards a note was played on this session
const _played = new Set<string>()

const isSamples = () => useStore.getState().audioEngine === 'samples'
const isNative = () => useStore.getState().audioEngine === 'native'
// Native engine: every live message goes to its live channel (16) as-is
const nativeLive = (status: number, d1: number, d2 = 0) => nativeCall('midi', (status & 0xF0) | 0x0F, d1, d2)

// Last value the keyboard sent per controller (cc number; -1 = pitch bend,
// -2 = keyboard aftertouch) — so an automatic reset only puts back what the
// keyboard actually moved, never a blanket "everything off" on a channel a
// song may also be playing on
const _ctrlNow = new Map<number, number>()
const NEUTRAL: Record<number, number> = { 64: 0, 66: 0, 67: 0, 1: 0, 11: 127, 7: 127, [-1]: 8192, [-2]: 0 }
function sendCtrl(cc: number, value: number) {
  if (cc === 66 || cc === 67) {
    const bit = cc === 67 ? 1 : 2
    const { auxPedals } = useMidiSettings.getState()
    const next = value >= 64 ? auxPedals | bit : auxPedals & ~bit
    if (next !== auxPedals) useMidiSettings.setState({ auxPedals: next })
  }
  if (cc === -1) { if (isNative()) nativeLive(0xE0, value & 0x7F, value >> 7); else if (isSamples()) samplesBend(value); else gmSend([0xEF, value & 0x7F, value >> 7]) }
  else if (cc === -2) { if (isNative()) nativeLive(0xD0, value); else if (isSamples()) samplesChanPressure(value); else gmSend([0xDF, value]) }
  else if (isNative()) nativeLive(0xB0, cc, value); else if (isSamples()) samplesControl(cc, value); else gmSend([0xBF, cc, value])
}
const pedal = livePedal(value => {
  if (!useMidiSettings.getState().controls.sustain) return
  _ctrlNow.set(64,value)
  sendCtrl(64,value)
}, down => {
  if (useMidiSettings.getState().sustainDown !== down) useMidiSettings.setState({ sustainDown: down })
})
function settleControls() {
  pedal.reset()
  for (const [cc, v] of _ctrlNow) if (NEUTRAL[cc] !== undefined && v !== NEUTRAL[cc]) sendCtrl(cc, NEUTRAL[cc])
  _ctrlNow.clear()
  if (useMidiSettings.getState().sustainDown) useMidiSettings.setState({ sustainDown: false })
}

function isListening(key: string): boolean {
  if (_waitingForRescan.has(key)) return false
  const s = useMidiSettings.getState()
  return s.listenMode === 'all' || s.selectedDevices.includes(key)
}

// ── Activity lights — at most one store update per 100 ms ────────────────────
const _pendingActivity = new Map<string, number>()
let _activityTimer: ReturnType<typeof setTimeout> | null = null
let activityReaders = 0
export function observeMidiActivity() {
  activityReaders++
  return () => { activityReaders-- }
}
function markActivity(key: string, t: number) {
  if (!activityReaders) return
  _pendingActivity.set(key, t)
  if (_activityTimer) return
  _activityTimer = setTimeout(() => {
    _activityTimer = null
    const add = Object.fromEntries(_pendingActivity)
    _pendingActivity.clear()
    useMidiSettings.setState(s => ({ activity: { ...s.activity, ...add } }))
  }, 100)
}

// ── Sound + light for one key ─────────────────────────────────────────────────
function soundOn(note: number, vel: number) { pedal.flush(); if (isNative()) { nativeLivePiano(); nativeLive(0x90, note, vel) } else if (isSamples()) samplesNoteOn(note, vel); else gmNoteOn(note, vel) }
function soundOff(note: number) { if (isNative()) nativeLive(0x80, note); else if (isSamples()) samplesNoteOff(note); else gmSend([0x8F, note, 0]) }

// Live key ownership is separate from the engine's timed playback lights.
function lightOn(note: number) {
  const { midiHeldKeys } = useLiveKeys.getState()
  if (!midiHeldKeys.has(note)) useLiveKeys.setState({ midiHeldKeys: new Set(midiHeldKeys).add(note) })
}

function lightOff(notes: Iterable<number> | number) {
  const { midiHeldKeys, midiHeldColors } = useLiveKeys.getState()
  let held = midiHeldKeys, colors = midiHeldColors
  function remove(note: number) {
    if (!held.has(note)) return
    if (held === midiHeldKeys) held = new Set(midiHeldKeys)
    held.delete(note)
    if (colors.has(note)) {
      if (colors === midiHeldColors) colors = new Map(midiHeldColors)
      colors.delete(note)
    }
  }
  if (typeof notes === 'number') remove(notes)
  else for (const note of notes) remove(note)
  if (held !== midiHeldKeys) useLiveKeys.setState({ midiHeldKeys: held, midiHeldColors: colors })
}

const previewDevice = 'Recorded note preview'
const previewTimers = new Map<number, ReturnType<typeof setTimeout>>()

// Test and review notes sound on the live channel, without feeding the matcher.
export function playBackNote(note: number, vel: number, ms: number): void {
  const pending = previewTimers.get(note)
  if (pending !== undefined) clearTimeout(pending)
  soundOn(note, vel)
  _notes.hold(previewDevice, note)
  lightOn(note)
  previewTimers.set(note, setTimeout(() => {
    previewTimers.delete(note)
    if (_notes.release(previewDevice, note)) {
      soundOff(note)
      lightOff(note)
    }
  }, ms))
}

export function holdNotesForTest(notes: number[], ms: number, vel = 90): void {
  for (const note of notes) playBackNote(note, vel, ms)
}

// ── Every key you play, for practice mode to listen to (practice/listen.ts):
// after the soft-touch and double-key filters, with the moment it arrived ──
export interface PlayedKey { note: number; vel: number; on: boolean; at: number; device: string }
const _playedListeners = new Set<(k: PlayedKey) => void>()
export function onPlayedKey(fn: (k: PlayedKey) => void): () => void {
  _playedListeners.add(fn)
  return () => { _playedListeners.delete(fn) }
}
function emitPlayed(k: PlayedKey) { for (const fn of _playedListeners) { try { fn(k) } catch (e) { console.error(e) } } }

// ── Release everything one keyboard (or every keyboard) is holding ───────────
function releaseHeld(key?: string) {
  if (key === undefined || key === previewDevice) {
    for (const timer of previewTimers.values()) clearTimeout(timer)
    previewTimers.clear()
  }
  const released = _notes.clear(key)
  if (!released.length) return
  for (const note of released) soundOff(note)
  lightOff(released)
  countEvent('stuckReleases')
}

function setActive(key: string) {
  const s = useMidiSettings.getState()
  if (s.activeDevice === key && s.lastDevice === key) return
  useMidiSettings.setState({ activeDevice: key, lastDevice: key })
  publishTopBar()
}

// ── Note on / off ────────────────────────────────────────────────────────────
function noteOn(key: string, note: number, raw: number, stamp: number, t0: number) {
  // During a Tap Tempo session a key press is a tap, not a note
  if (isTapCapturing()) { registerTap(); return }
  const s = useMidiSettings.getState()
  const hardware = key !== touchDevice && key !== computerDevice && key !== focusedKeyDevice
  if (hardware && raw < s.minVelocity) {
    _notes.ignore(key, note); countEvent('softIgnored'); return
  }
  if (hardware && s.duplicateFilterMs > 0) {
    const last = _notes.lastOn(key, note)
    if (last !== undefined && t0 - last < s.duplicateFilterMs) {
      _notes.ignore(key, note); countEvent('duplicatesDropped'); return
    }
  }
  const vel = hardware ? shapeVelocity(raw, s) : raw
  soundOn(note, vel)
  const measuring = measuringInput()
  const soundSent = measuring ? performance.now() : 0
  if (measuring) recordNote(stamp, t0, soundSent, note, vel, key)
  _notes.hold(key, note, hardware ? t0 : undefined)
  lightOn(note)
  pushHitEffect(note, HARDWARE_COLOR, false, undefined, vel)
  if (hardware) {
    _played.add(key)
    setActive(key)
  }
  emitPlayed({ note, vel, on: true, at: t0, device: key })
  if (measuring) inputForFrame(t0, soundSent, stamp, useStore.getState().showFrameStats)
}

function noteOff(key: string, note: number, at = performance.now(), stamp?: number) {
  if (_notes.consumeIgnored(key, note) || !_notes.isHeld(key, note)) return
  const ends = _notes.release(key, note)
  if (ends) soundOff(note)
  emitPlayed({ note, vel: 0, on: false, at, device: key })
  if (ends) {
    lightOff(note)
    if (measuringInput()) releaseForFrame(at, isBlackKey(note), useStore.getState().showFrameStats, stamp)
  }
}

const touchDevice = 'On-screen keyboard'
const computerDevice = 'Computer keyboard'
const focusedKeyDevice = 'Keyboard key focus'

/** Pointer and focused-key activation take the same route when a feature
 * needs actual player input. Ordinary desktop previews can remain timed. */
export function usesLiveScreenKeys(practicing: boolean): boolean {
  const { chordExplorerOpen, scaleExplorerOpen } = useStore.getState()
  return !useStore.getState().midi || practicing || useTraining.getState().open || chordExplorerOpen || scaleExplorerOpen || isTapCapturing()
}

export function playTouchNote(note: number, pressed: boolean, computer = false, velocity?:number, stamp?: number): void {
  sendScreenNote(computer ? computerDevice : touchDevice, note, pressed, velocity, stamp)
}

export function playFocusedKey(note: number, pressed: boolean): void {
  if (pressed || _notes.isHeld(focusedKeyDevice, note)) sendScreenNote(focusedKeyDevice, note, pressed)
}

function sendScreenNote(device: string, note: number, pressed: boolean, velocity?:number, stamp?: number): void {
  if (pressed) {
    const now = performance.now()
    noteOn(device, note, device === computerDevice ? (velocity??useComputerPiano.getState().velocity) : 90, stamp ?? now, now)
  } else noteOff(device, note, performance.now(), stamp)
}

export function releaseAndroidMidi(): void {
  releaseHeld()
  settleControls()
}

// ── Pedals, wheels, pressure ─────────────────────────────────────────────────
const CC_KIND: Record<number, ControlKind> = { 64: 'sustain', 66: 'sostenuto', 67: 'soft', 1: 'modWheel', 11: 'expression', 7: 'volume' }

function detect(kind: ControlKind) {
  if (useMidiSettings.getState().detected[kind]) return
  useMidiSettings.setState(s => ({ detected: { ...s.detected, [kind]: true } }))
}

type ControlListener = (device: string, number: number, value: number) => void
const controlListeners = new Set<ControlListener>()
export function onPlayedControl(listener: ControlListener) {
  controlListeners.add(listener)
  return () => { controlListeners.delete(listener) }
}

function control(device:string, cc: number, value: number) {
  const kind = CC_KIND[cc]
  if (!kind) return            // other knobs/pads are meant for DAWs — not forwarded
  detect(kind)
  if (kind === 'sustain') {
    pedal.change(device,value,useMidiSettings.getState().repedalAssist)
    return
  }
  if (!useMidiSettings.getState().controls[kind]) return
  _ctrlNow.set(cc, value)
  sendCtrl(cc, value)
}

function pitchBend(lsb: number, msb: number) {
  detect('pitchBend')
  if (!useMidiSettings.getState().controls.pitchBend) return
  _ctrlNow.set(-1, lsb | (msb << 7))
  sendCtrl(-1, lsb | (msb << 7))
}

function channelPressure(value: number) {
  detect('channelPressure')
  if (!useMidiSettings.getState().controls.channelPressure) return
  _ctrlNow.set(-2, value)
  sendCtrl(-2, value)
}

function polyPressure(note: number, value: number) {
  detect('polyPressure')
  if (!useMidiSettings.getState().controls.polyPressure) return
  if (isNative()) nativeLive(0xA0, note, value); else if (isSamples()) samplesPolyPressure(note, value); else gmSend([0xAF, note, value])
}

let _externalPort: string | null = null
let _externalDevice = ''
function isExternalFeedback(key: string): boolean {
  const port = useMidiSettings.getState().externalOutput
  if (!port || useStore.getState().audioEngine !== 'external') return false
  if (port !== _externalPort) {
    _externalPort = port
    _externalDevice = cleanPortName(port)
  }
  return key === _externalDevice
}

// ── One incoming MIDI message ────────────────────────────────────────────────
function handleMessage(e: MIDIMessageEvent, portId: string) {
  const t0 = performance.now()
  const data = e.data
  if (!data || data.length < 1) return
  const status = data[0]
  if (status >= 0xF0) return  // clock / active sensing / sysex: not playing
  const key = _portDevice.get(portId)
  if (!key || isExternalFeedback(key)) return
  const type = status & 0xF0
  const d1 = data[1] ?? 0, d2 = data[2] ?? 0
  if (type === 0x90 && d2 > 0 && isLightEcho(key, d1, d2, t0)) {
    _notes.ignore(key, d1)  // and its note-off
    return
  }
  if (_rangeKey && type === 0x90 && d2 > 0) _rangeKey(key, d1)
  if (!isListening(key)) return
  countEvent('messages')
  markActivity(key, t0)
  if (type === 0x90 && d2 > 0) noteOn(key, d1, d2, e.timeStamp, t0)
  else if (type === 0x80 || type === 0x90) noteOff(key, d1, t0, e.timeStamp)
  else if (type === 0xB0) {
    control(key, d1, d2)
    for (const listener of controlListeners) listener(key, d1, d2)
  }
  else if (type === 0xE0) pitchBend(d1, d2)
  else if (type === 0xD0) channelPressure(d1)
  else if (type === 0xA0) polyPressure(d1, d2)
}

// ── Devices ──────────────────────────────────────────────────────────────────
function attach(input: MIDIInput) {
  if (_listeners.has(input.id)) return
  const handler = (e: Event) => handleMessage(e as MIDIMessageEvent, input.id)
  input.addEventListener('midimessage', handler)
  _listeners.set(input.id, { port: input, handler })
}
function detachAll() {
  for (const { port, handler } of _listeners.values()) port.removeEventListener('midimessage', handler)
  _listeners.clear()
}

// What the top bar shows: the keyboard last played if it's still there,
// otherwise the first connected one that's listened to. A virtual port (dev
// mode only) counts only once a note has actually come from it.
function publishTopBar() {
  const m = useMidiSettings.getState()
  const connected = m.devices.filter(d => d.connected && (!d.virtual || _played.has(d.key)))
  const pick = connected.find(d => d.key === m.activeDevice)
    ?? connected.find(d => d.key === m.lastDevice)
    ?? connected.find(d => isListening(d.key))
    ?? connected[0]
  if (pick && m.activeDevice !== pick.key) useMidiSettings.setState({ activeDevice: pick.key })
  const state = useStore.getState()
  const name = pick?.name ?? ''
  if (state.midiDeviceConnected !== !!pick || state.midiDeviceName !== name) state.setMidiDevice(!!pick, name)
  if (pick) adaptKeyboardSize(pick.key)
}

function syncDevices() {
  const access = _access
  if (!access) return
  const present = new Map<string, MidiDeviceInfo>()
  _portDevice.clear()
  access.inputs.forEach((input) => {
    const key = cleanPortName(input.name ?? '')
    if (isPraxianoMidiOut(input.name ?? '')) return
    const connected = input.state === 'connected'
    // Virtual ports (loopMIDI and the like) have no keys: shown in dev mode only
    const virtual = looksVirtual(key)
    if (virtual && !simAvailable) return
    if (connected) _forgotten.delete(key)
    else if (_forgotten.has(key)) return
    _portDevice.set(input.id, key)
    const d = present.get(key) ?? { key, name: displayName(key, input.manufacturer), connected: false, portIds: [], virtual }
    d.connected ||= connected
    d.portIds.push(input.id)
    present.set(key, d)
    if (connected) { attach(input); if (input.connection !== 'open') input.open().catch(() => {}) }
  })

  const autoReconnect = useMidiSettings.getState().autoReconnect
  for (const [key, before] of _known) {
    const now = present.get(key)
    if (before.connected && !now?.connected) {
      // Unplugged: nothing it was holding may keep sounding, and a pedal it
      // left down comes up (unless another keyboard is still playing)
      releaseHeld(key)
      pedal.remove(key)
      if (![...present.values()].some(d => d.connected && isListening(d.key))) settleControls()
      countEvent('disconnects')
      if (!autoReconnect) _waitingForRescan.add(key)
    }
  }
  for (const [key, d] of present) _known.set(key, d)
  for (const [key, d] of _known) if (!present.has(key)) _known.set(key, { ...d, connected: false })
  for (const key of _forgotten) _known.delete(key)

  const outputs: MidiOutputInfo[] = []
  access.outputs.forEach((o) => {
    if (o.state !== 'connected' || !o.name) return
    outputs.push({ port: o.name, name: displayName(cleanPortName(o.name), o.manufacturer) })
  })

  useMidiSettings.setState({ devices: [..._known.values()], outputs })
  publishTopBar()
  firstConnectionPopup()
}

// ── First time a keyboard is ever connected: open Settings on its page, once.
// Before that, any keyboard whose keys Praxiano doesn't know yet is asked for
// its lowest and highest key; Settings opens once that pop-up has closed.
let _settingsAfterRange = false
function firstConnectionPopup() {
  const m = useMidiSettings.getState()
  if (!m.prefsLoaded) return
  const fresh = m.devices.filter(d => d.connected && !d.virtual && !m.seenDevices.includes(d.key))
  if (fresh.length) {
    useMidiSettings.setState({ seenDevices: [...m.seenDevices, ...fresh.map(d => d.key)] })
    _settingsAfterRange = true
  }
  if (askRangeIfNeeded()) return
  if (_settingsAfterRange) { _settingsAfterRange = false; useStore.getState().openSettingsWindow('midi') }
}

// ── Keyboard range: how many keys each keyboard has ─────────────────────────
// MIDI never says, so the pop-up (components/KeyboardRangePrompt.tsx) asks for
// the lowest and highest key, once per keyboard, and it's kept in the prefs.
// A simulated keyboard (dev tools) is remembered for the session only.
let _rangeKey: ((deviceKey: string, note: number) => void) | null = null
export function onRangeKey(fn: (deviceKey: string, note: number) => void): () => void {
  _rangeKey = fn
  return () => { if (_rangeKey === fn) _rangeKey = null }
}

export const isSimDevice = (d: MidiDeviceInfo) => d.portIds.length > 0 && d.portIds.every(id => id.startsWith('sim-'))
export const deviceOf = (key: string) => useMidiSettings.getState().devices.find(d => d.key === key)

// The keyboard's own MIDI output (same model name as its input), for its lights
export function outputFor(key: string): MIDIOutput | null {
  if (!_access) return null
  const all: MIDIOutput[] = []
  _access.outputs.forEach(o => { if (o.state === 'connected' && cleanPortName(o.name ?? '') === key) all.push(o) })
  return all.find(o => !/^MIDIOUT\d/i.test(o.name ?? '')) ?? all[0] ?? null
}

export function rangeOf(key: string): KeyRange | undefined {
  const m = useMidiSettings.getState()
  const d = deviceOf(key)
  return d && isSimDevice(d) ? m.simRanges[key] : m.keyRanges[key]
}

function askRangeIfNeeded(): boolean {
  const m = useMidiSettings.getState()
  if (!m.prefsLoaded) return false
  if (m.rangePrompt) return true
  if (useStore.getState().tourActive) return true  // after the tour (see below)
  const d = m.devices.find(d => d.connected && !d.virtual && (isSimDevice(d)
    ? !m.simRangeAsked.includes(d.key) && !m.simRanges[d.key]
    : !m.rangeAsked.includes(d.key) && !m.keyRanges[d.key]))
  if (!d) return false
  useMidiSettings.setState({ rangePrompt: { key: d.key, name: d.name, sim: isSimDevice(d) } })
  return true
}

// A tour on screen goes first; the pop-up (or Settings) follows when it ends
const _unsubTour = useStore.subscribe((s, prev) => { if (s.audioEngine !== prev.audioEngine) pedal.reset(); if (prev.tourActive && !s.tourActive) firstConnectionPopup() })

// Settings › MIDI Keyboard: ask this keyboard again
export function measureKeyboardRange(key: string): void {
  const d = deviceOf(key)
  if (!d?.connected) return
  useMidiSettings.setState({ rangePrompt: { key: d.key, name: d.name, sim: isSimDevice(d) } })
}

// Dev Tools: the pop-up for a pretend keyboard — any key counts, nothing saved
export function showRangePromptForTest(): void {
  useMidiSettings.setState({ rangePrompt: { key: '__test__', name: 'Test keyboard', test: true } })
}
export function pressRangeKeyForTest(note: number): void { _rangeKey?.('__test__', note) }

// Both keys pressed: keep the range and size the on-screen keyboard to it
export function saveKeyboardRange(range: KeyRange): void {
  const m = useMidiSettings.getState()
  const p = m.rangePrompt
  if (!p) return
  if (p.sim) useMidiSettings.setState({ simRanges: { ...m.simRanges, [p.key]: range } })
  else if (!p.test) useMidiSettings.setState({ keyRanges: { ...m.keyRanges, [p.key]: range } })
  markRangeAsked(p.key, p)
  if (p.test || deviceOf(p.key)?.connected) setSizeFor(p.key, range)
}

// The pop-up closes (done, skipped or Esc): a skipped keyboard isn't asked
// again (Settings can still measure it), then the next one, or Settings
export function closeRangePrompt(): void {
  const p = useMidiSettings.getState().rangePrompt
  if (!p) return
  markRangeAsked(p.key, p)
  useMidiSettings.setState({ rangePrompt: null })
  firstConnectionPopup()
}

function markRangeAsked(key: string, p: { test?: boolean; sim?: boolean }) {
  const m = useMidiSettings.getState()
  if (p.test) return
  if (p.sim) { if (!m.simRangeAsked.includes(key)) useMidiSettings.setState({ simRangeAsked: [...m.simRangeAsked, key] }) }
  else if (!m.rangeAsked.includes(key)) useMidiSettings.setState({ rangeAsked: [...m.rangeAsked, key] })
}

// The on-screen keyboard takes the smallest size that holds the keyboard in
// use — once per keyboard (and range), so a size picked by hand afterwards
// stays until another keyboard is played.
let _sizedFor = ''
function adaptKeyboardSize(key: string) {
  const r = rangeOf(key)
  if (!r) return
  if (key + ":" + r.low + "-" + r.high === _sizedFor) return
  setSizeFor(key, r)
}
function setSizeFor(key: string, r: KeyRange) {
  _sizedFor = key + ":" + r.low + "-" + r.high
  const st = useStore.getState()
  const { size, octave } = fitKeyboard(r, st.portableKeyboards || isAndroidApp)
  if (isAndroidApp && isPortableSize(size) && !st.portableKeyboards) st.setPortableKeyboards(true)
  if (st.keyboardSize !== size) st.setKeyboardSize(size)
  if (useStore.getState().keyboardOctave !== octave) useStore.getState().setKeyboardOctave(octave)
}

async function connect(): Promise<void> {
  if (!navigator.requestMIDIAccess) {
    useMidiSettings.setState({ accessError: t`MIDI is not available in this build.` })
    return
  }
  try {
    await midiPrefsReady
    // SysEx lets Praxiano light the keys of keyboards that need it (PartyKeys)
    const access = await navigator.requestMIDIAccess({ sysex: true }).catch(() => navigator.requestMIDIAccess())
    if (_access) _access.onstatechange = null
    _access = access
    useMidiSettings.setState({ accessError: null })
    syncDevices()
    access.onstatechange = () => syncDevices()
  } catch (e) {
    console.warn('[Praxiano MIDI] Web MIDI access denied or unavailable:', e)
    useMidiSettings.setState({ accessError: String((e as any)?.message ?? e) })
  }
}

// ── Actions for Settings → MIDI Keyboard ─────────────────────────────────────

// Fresh device list from the system, and keyboards held back since their
// last unplug are listened to again
export async function rescanMidiDevices(): Promise<void> {
  _waitingForRescan.clear()
  detachAll()
  _portDevice.clear()
  await connect()
}

// Settings › MIDI Keyboard: take an unplugged keyboard off the list. It comes
// back by itself when it's plugged in again; its measured keys and light
// settings are kept for that.
export function forgetKeyboard(key: string): void {
  if (_known.get(key)?.connected) return
  _forgotten.add(key)
  _known.delete(key)
  releaseHeld(key)
  _played.delete(key)
  _waitingForRescan.delete(key)
  const m = useMidiSettings.getState()
  const { [key]: _gone, ...activity } = m.activity
  useMidiSettings.setState({ devices: m.devices.filter(d => d.key !== key), activity })
  publishTopBar()
}

// Every key up, pedals up, wheels centred — on both engines (the button:
// a deliberate full reset of the live channel)
export function clearStuckNotes(): void {
  pedal.reset()
  releaseHeld()
  _ctrlNow.clear()
  samplesReset(); gmReset()
  // Native: the live channel only — every key up, pedals up, wheels centred
  if (isNative()) { for (const [cc, v] of [[64, 0], [66, 0], [67, 0], [1, 0], [11, 127], [123, 0]]) nativeLive(0xB0, cc, v); nativeLive(0xE0, 0, 64) }
  useMidiSettings.setState({ sustainDown: false, auxPedals: 0 })
}

// Clear stuck notes, forget what's been detected, reconnect from scratch
export async function resetMidiInput(): Promise<void> {
  clearStuckNotes()
  _known.clear()
  useMidiSettings.setState({ detected: {}, activity: {}, devices: [] })
  await rescanMidiDevices()
}

// A keyboard no longer listened to must not leave its keys sounding
const _unsubListen = useMidiSettings.subscribe((s, prev) => {
  for (const cc of [66, 67]) {
    if (prev.controls[CC_KIND[cc]] && !s.controls[CC_KIND[cc]] && _ctrlNow.delete(cc)) sendCtrl(cc, 0)
  }
  if (prev.controls.sustain && !s.controls.sustain) {
    pedal.reset()
    if (_ctrlNow.has(64)) sendCtrl(64,0)
    _ctrlNow.delete(64)
  }
  if (prev.repedalAssist && !s.repedalAssist) pedal.flush()
  if (s.externalOutput!==prev.externalOutput || s.externalChannel!==prev.externalChannel) pedal.reset()
  if (s.listenMode === prev.listenMode && s.selectedDevices === prev.selectedDevices) return
  for (const key of pedal.devices()) if (!isListening(key)) pedal.remove(key)
  for (const key of _notes.keys()) {
    if (key !== touchDevice && key !== computerDevice && key !== focusedKeyDevice && key !== previewDevice && !isListening(key)) releaseHeld(key)
  }
  publishTopBar()
})

// ── Hook: connect once; release everything if the window is hidden ──────────
// (minimised mid-chord, a note-off can be missed; nothing should hang on return)
export function useMidiInput() {
  useEffect(() => {
    if (!_accessP) _accessP = connect()
    const onHide = () => { if (document.visibilityState === 'hidden') { releaseHeld(); settleControls() } }
    const releaseFocus = () => releaseHeld(focusedKeyDevice)
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('blur', releaseFocus)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('blur', releaseFocus)
      releaseFocus()
    }
  }, [])
}

if (import.meta.hot) import.meta.hot.dispose(() => { pedal.reset(); detachAll(); if (_access) _access.onstatechange = null; _unsubListen(); _unsubTour() })
