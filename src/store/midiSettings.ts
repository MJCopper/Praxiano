import { windowsDriver, type WindowsDriver } from '../audio/windowsDriver'
import { create } from 'zustand'
import type { KeyRange } from '../utils/keyboardRange'
import type { KeyLightSetup } from '../utils/keyLights'

// ── MIDI keyboard settings + live device state ────────────────────────────────
// Kept apart from the main store: everything here is about the player's own
// keyboard, and the live part (activity lights, detected pedals) changes on
// every key press — a separate store keeps those updates from waking every
// main-store subscriber. Settings persist under one `midiSettings` key in SQLite.

const velocityCurves = ['softer', 'soft', 'normal', 'hard', 'fixed'] as const
export type VelocityCurve = typeof velocityCurves[number]
export type ControlKind =
  | 'sustain' | 'sostenuto' | 'soft' | 'pitchBend' | 'modWheel'
  | 'channelPressure' | 'polyPressure' | 'expression' | 'volume'

export const CONTROL_KINDS: ControlKind[] = [
  'sustain', 'sostenuto', 'soft', 'pitchBend', 'modWheel', 'channelPressure', 'polyPressure', 'expression', 'volume',
]

export interface MidiPrefs {
  windowsDriver: WindowsDriver
  listenMode: 'all' | 'selected'
  selectedDevices: string[]       // device keys (cleaned model names) to listen to in 'selected' mode
  autoReconnect: boolean          // a re-plugged keyboard is listened to again without a click
  nativeExclusive: boolean
  latencyOffsetMs: number         // manual alignment on top of the measured output delay
  velocityCurve: VelocityCurve
  fixedVelocity: number           // 1-127, used by the 'fixed' curve
  minVelocity: number             // notes played softer than this are ignored (1 = none ignored)
  maxVelocity: number             // cap on the resulting loudness
  duplicateFilterMs: number       // 0 = off; a repeat of the same key within this window is dropped
  repedalAssist: boolean
  controls: Record<ControlKind, boolean>
  outputChannels: Record<string, number>
  vstMode: boolean
  lastVst: string
  lastMidi: string
  externalOutput: string
  externalChannel: number         // 0 = song channels, 1–16 = single channel
  generalMidi: boolean
  seenDevices: string[]           // keyboards that already got their first-connection Settings pop-up
  lastDevice: string              // last keyboard actually played
  keyRanges: Record<string, KeyRange> // device key -> its lowest and highest key, as the player pressed them
  rangeAsked: string[]            // keyboards already asked for their range (measured or skipped)
  keyLights: Record<string, KeyLightSetup> // device key -> how its key lights are driven (missing = utils/keyLights defaultSetup)
  keyLightsEnabled: boolean       // Settings › MIDI Keyboard › Key lights: off = no keyboard is lit, whatever its setup
}

export const MIDI_DEFAULTS: MidiPrefs = {
  listenMode: 'all',
  selectedDevices: [],
  autoReconnect: true,
  nativeExclusive: false,
  windowsDriver: 'standard',
  latencyOffsetMs: 0,
  velocityCurve: 'normal',
  fixedVelocity: 100,
  minVelocity: 1,
  maxVelocity: 127,
  duplicateFilterMs: 0,
  // Volume is off: many controllers send CC7 from a fader meant for a DAW,
  // which would silently turn Praxiano down
  repedalAssist: false,
  controls: {
    sustain: true, sostenuto: true, soft: true, pitchBend: true, modWheel: true,
    channelPressure: true, polyPressure: true, expression: true, volume: false,
  },
  generalMidi: false,
  outputChannels: {},
  vstMode: false,
  lastVst: '',
  lastMidi: '',
  externalOutput: '',
  externalChannel: 1,
  seenDevices: [],
  lastDevice: '',
  keyRanges: {},
  rangeAsked: [],
  keyLights: {},
  keyLightsEnabled: false,
}

// The keyboard-range pop-up: which keyboard it's asking about. `test` (Dev
// Tools) takes keys from anywhere and saves nothing; a simulated keyboard
// (`sim`) is remembered for this session only, never in the prefs.
export interface RangePrompt { key: string; name: string; test?: boolean; sim?: boolean }

export interface MidiDeviceInfo {
  key: string             // cleaned model name — one entry per physical keyboard
  name: string            // what the user sees (maker + model)
  connected: boolean
  portIds: string[]
  virtual?: boolean       // a software port between apps (loopMIDI…), not a keyboard: listed in dev mode only
}

export interface MidiOutputInfo { port: string; name: string }

interface MidiLive {
  prefsLoaded: boolean
  accessError: string | null
  vstDevice: string
  vstLatency:number
  vstName: string
  vstLoading: boolean
  externalConnected: boolean
  devices: MidiDeviceInfo[]
  outputs: MidiOutputInfo[]
  activeDevice: string                          // key of the keyboard last played (falls back to lastDevice)
  activity: Record<string, number>              // device key -> performance.now() of its last message
  detected: Partial<Record<ControlKind, boolean>> // seen at least once this session
  auxPedals: number
  sustainDown: boolean
  diagVersion: number                           // bumped (throttled) when new timing samples arrive
  rangePrompt: RangePrompt | null
  simRanges: Record<string, KeyRange>  // simulated keyboards: session only, never saved
  simRangeAsked: string[]
  simKeyLights: Record<string, KeyLightSetup>  // simulated keyboards: session only, never saved
}

type MidiState = MidiPrefs & MidiLive & {
  set: (p: Partial<MidiPrefs>) => void
  resetPrefs: () => void
}

export const useMidiSettings = create<MidiState>((set) => ({
  ...MIDI_DEFAULTS,
  prefsLoaded: false,
  accessError: null,
  vstDevice: '',
  vstLatency:0,
  vstName: '',
  vstLoading: false,
  externalConnected: false,
  devices: [],
  outputs: [],
  activeDevice: '',
  activity: {},
  detected: {},
  auxPedals: 0,
  sustainDown: false,
  diagVersion: 0,
  rangePrompt: null,
  simRanges: {},
  simRangeAsked: [],
  simKeyLights: {},
  set: (p) => set(s => {
    if (p.externalOutput === undefined && p.externalChannel === undefined) return p
    const output = p.externalOutput ?? s.externalOutput
    const saved = s.outputChannels[output]
    const channel = p.externalChannel ?? (typeof saved === 'number' ? saved : s.externalChannel)
    const outputChannels = { ...s.outputChannels }
    if (s.externalOutput) outputChannels[s.externalOutput] = s.externalChannel
    if (output) outputChannels[output] = channel
    const vstMode = output ? output.startsWith('vst3:') : p.vstMode ?? s.vstMode
    return { ...p, vstMode, externalChannel: channel, outputChannels,
      lastMidi: vstMode ? s.lastMidi : output,
      lastVst: vstMode ? output : s.lastVst,
    }
  }),
  // Keeps which keyboards already had their first-connection pop-up, and the
  // ranges measured for them — those describe the keyboards, not a preference
  resetPrefs: () => set(s => ({ ...MIDI_DEFAULTS, seenDevices: s.seenDevices, lastDevice: s.lastDevice, keyRanges: s.keyRanges, rangeAsked: s.rangeAsked, keyLights: s.keyLights })),
}))

// Same rule as utils/keyboardRange isKeyRange, kept here so this store loads nothing else
const validRange = (r: any): r is KeyRange =>
  !!r && Number.isInteger(r.low) && Number.isInteger(r.high) && r.low >= 0 && r.high <= 127 && r.low < r.high

const validLights = (l: any): l is KeyLightSetup =>
  !!l && ['off', 'notes', 'partykeys', 'fingers', 'onesmart', 'vangoa'].includes(l.mode) && Number.isInteger(l.channel) && l.channel >= 1 && l.channel <= 16

const PREF_KEYS = Object.keys(MIDI_DEFAULTS) as (keyof MidiPrefs)[]
const pickPrefs = (s: MidiPrefs): MidiPrefs =>
  Object.fromEntries(PREF_KEYS.map(k => [k, s[k]])) as unknown as MidiPrefs

// ── Load once at startup; anything missing or malformed falls back to the default
export const midiPrefsReady: Promise<void> = (async () => {
  try {
    const prefs = await window.electronAPI?.getPrefs?.(['midiSettings', 'audioEngine'])
    const saved = prefs?.midiSettings
    if (saved && typeof saved === 'object') {
      const merged: Partial<MidiPrefs> = {}
      for (const k of PREF_KEYS) {
        const d = MIDI_DEFAULTS[k], v = saved[k]
        if (v === undefined || typeof v !== typeof d || Array.isArray(d) !== Array.isArray(v)) continue
        if (v === null) continue
        if (k === 'velocityCurve' && !velocityCurves.includes(v)) continue
        if ((k === 'fixedVelocity' || k === 'minVelocity' || k === 'maxVelocity') &&
            (!Number.isInteger(v) || v < 1 || v > 127)) continue
        ;(merged as any)[k] = k === 'controls' ? Object.fromEntries(CONTROL_KINDS.map(kind => [
          kind, typeof v[kind] === 'boolean' ? v[kind] : MIDI_DEFAULTS.controls[kind],
        ]))
          : k === 'externalChannel' ? (Number.isInteger(v) && v >= 0 && v <= 16 ? v : d)
          : k === 'outputChannels' ? Object.fromEntries(Object.entries(v).filter(([, n]) =>
            typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 16))
          : k === 'keyRanges' ? Object.fromEntries(Object.entries(v).filter(([, r]) => validRange(r)))
          : k === 'keyLights' ? Object.fromEntries(Object.entries(v).filter(([, l]) => validLights(l)))
          : v
      }
      const legacyPort = typeof saved.gmOutput === 'string' && !saved.gmOutput.startsWith('vst3:') ? saved.gmOutput : ''
      if (legacyPort) {
        if (prefs.audioEngine === 'gm') {
          merged.externalOutput = legacyPort
          merged.generalMidi = true
        } else if (!merged.lastMidi && (!merged.externalOutput || merged.externalOutput.startsWith('vst3:'))) {
          merged.lastMidi = legacyPort
          merged.generalMidi = true
        }
      }
      // Older preferences stored the selected instrument or port in one field.
      const output = merged.externalOutput ?? ''
      if (output) merged.vstMode = output.startsWith('vst3:')
      if (merged.vstMode) merged.lastVst = output
      else if (output) merged.lastMidi = output
      if (!merged.lastVst?.startsWith('vst3:')) merged.lastVst = ''
      if (merged.lastMidi?.startsWith('vst3:')) merged.lastMidi = ''
      merged.windowsDriver = windowsDriver(merged.windowsDriver)
      useMidiSettings.setState(merged)
      if (legacyPort) {
        // Save the engine and destination together, retiring the old Basic output.
        const midiSettings = pickPrefs(useMidiSettings.getState())
        const patch = prefs.audioEngine === 'gm' ? { audioEngine: 'external', midiSettings } : { midiSettings }
        void window.electronAPI?.setPrefs?.(patch)?.catch(() => {})
      }
    }
  } catch {}
  useMidiSettings.setState({ prefsLoaded: true })
})()

// ── Save on change — only the settings, never the live state ───────────────
let _saveTimer: ReturnType<typeof setTimeout> | undefined
function flushMidiPrefs() {
  _saveTimer = undefined
  const midiSettings = pickPrefs(useMidiSettings.getState())
  window.electronAPI?.setPrefs?.({ midiSettings })?.catch(() => {})
}

const _unsub = useMidiSettings.subscribe((s, previous) => {
  if (!s.prefsLoaded || !previous.prefsLoaded) return
  // Live activity changes on every note. Build the saved object only once,
  // after a preference edit settles, and let the bridge serialize it.
  for (const key of PREF_KEYS) {
    if (Object.is(s[key], previous[key])) continue
    clearTimeout(_saveTimer)
    _saveTimer = setTimeout(flushMidiPrefs, 300)
    break
  }
})

// MIDI 1.0 velocities are integer bytes. Calculate the curves once.
function velocityTable(exponent: number) {
  const shape = (v: number) => Math.round(Math.pow(v / 127, exponent) * 127)
  return { values: Uint8Array.from({ length: 128 }, (_, i) => shape(i)), shape }
}
const velocityTables = {
  softer: velocityTable(0.4),
  soft: velocityTable(0.6),
  hard: velocityTable(1.6),
}

/** The caller checks the input floor against raw velocity before applying the curve. */
export function shapeVelocity(raw: number, s: Pick<MidiPrefs, 'velocityCurve' | 'fixedVelocity' | 'maxVelocity'>): number {
  let v = s.fixedVelocity
  if (s.velocityCurve !== 'fixed') {
    const bounded = Math.max(1, Math.min(127, raw))
    const table = s.velocityCurve === 'normal' ? undefined : velocityTables[s.velocityCurve]
    v = table ? (table.values[bounded] ?? table.shape(bounded)) : Math.round(bounded)
  }
  return Math.max(1, Math.min(s.maxVelocity, v))
}

// ── Manual alignment added to every measured output delay (visuals, count-in,
// tap tempo). Never below zero in total — that would mean "before the sound".
export function latencyOffsetSec(): number {
  return useMidiSettings.getState().latencyOffsetMs / 1000
}

if (import.meta.hot) import.meta.hot.dispose(() => { _unsub(); if (_saveTimer) clearTimeout(_saveTimer) })

/** The current pitches sent by a measured controller, including its register. */
export function measuredMidiRange(key: string): KeyRange | undefined {
  const state = useMidiSettings.getState()
  const device = state.devices.find(candidate => candidate.key === key)
  const simulated = device?.portIds.length && device.portIds.every(id => id.startsWith('sim-'))
  return simulated ? state.simRanges[key] : state.keyRanges[key]
}

export function shiftMidiRange(key: string, octaves: -1 | 1): void {
  const current = measuredMidiRange(key)
  if (!current) return
  const low = current.low + octaves * 12
  const high = current.high + octaves * 12
  if (low < 0 || high > 127) return
  const state = useMidiSettings.getState()
  if (state.simRanges[key]) useMidiSettings.setState({ simRanges: { ...state.simRanges, [key]: { low, high } } })
  else state.set({ keyRanges: { ...state.keyRanges, [key]: { low, high } } })
}
