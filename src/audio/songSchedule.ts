import { guideVelocity } from './guideVelocity'
import { tempoRatio } from '../piano/mode'
import { useStore } from '../store'
import type { ParsedNote, ParsedTrack } from '../types'
import { isHomogeneousHandTrack } from '../utils/handColors'
import { amberHex } from '../utils/hitEffectQueue'
import { isShown } from '../utils/trackShown'
import { liveHandColor } from './liveHandColor'
import { NES } from '../utils/noteEditorState'
import { playbackLights, clearAllKeys } from '../store/playbackKeys'
import { playSongKey } from '../piano/noteLifecycle'
import { inTimeOrder, scheduleNoteTimeline } from './noteTimeline'

type Prepared = { notes: readonly ParsedNote[]; homogeneous: boolean; revision: number }
const prepared = new WeakMap<ParsedNote[], Prepared>()

// Parsed songs retain note arrays across seeks. The editor mutates its own
// copy in place, so only cache arrays belonging to the store's song.
function prepare(notes: ParsedNote[], revision: number, cacheable: boolean): Prepared {
  const cached = cacheable ? prepared.get(notes) : undefined
  if (cached?.revision === revision) return cached
  // Editor commands splice arrays and change timestamps in place. Match
  // the audio snapshot until the next transport refresh.
  const ordered = inTimeOrder(notes)
  const result = {
    notes: cacheable ? ordered : ordered.map(note => ({ ...note })),
    homogeneous: isHomogeneousHandTrack(notes),
    revision,
  }
  if (cacheable) prepared.set(notes, result)
  return result
}

// Opening the editor creates a working copy. Use it only after a real edit.
export function activeMidiData(): any {
  return NES.dirty && NES.editMidi ? NES.editMidi : useStore.getState().midi
}

type Attack = (channel: number, key: number, velocity: number, durationMs: number) => void
const immediate = () => 0

// Native and MIDI players own their audio clocks. SoundFont supplies an
// attack callback. All outputs use the same note snapshot and visual clock.
export function scheduleSong(tracks: ParsedTrack[], start: number, anchor: number,
                             latency: () => number, attack?: Attack) {
  const state = useStore.getState()
  const ratio = tempoRatio(state.bpm, state.originalBpm)
  const transpose = state.detectedKey?.transpose ?? 0
  const solo = state.tracks.some(t => t.solo)
  const settings = new Map(state.tracks.map(t => [t.index, t]))
  const parts: (Prepared & { channel: number; index: number; audible: boolean })[] = []
  for (const track of tracks) {
    const ts = settings.get(track.index)
    if (!ts || (solo && !ts.solo) || (ts.muted && !ts.practicePart)) continue
    const data = prepare(track.notes, state.handCheckRev, tracks === state.midi?.tracks)
    parts.push({ ...data, channel: track.channel, index: track.index, audible: !ts.muted })
  }
  const duration = (note: ParsedNote) => Math.max(note.duration * 1000 / ratio, 40)
  const pitch = (note: ParsedNote) => Math.max(0, Math.min(127, note.midi + transpose))
  let cancelAudio: (() => void) | undefined
  if (attack) {
    const audible = parts.filter(t => t.audible)
    cancelAudio = scheduleNoteTimeline(audible.map(t => t.notes), start, ratio, anchor, immediate, (note, index) => {
      attack(audible[index].channel, pitch(note), guideVelocity(Math.round(note.velocity * 127), settings.get(audible[index].index)?.practiceGuide), duration(note))
    })
  }

  let cancelLights: (() => void) | undefined
  let stopped = false
  function refreshLights() {
    if (stopped) return
    const current = useStore.getState()
    const routing = new Map(current.tracks.map(t => [t.index, t]))
    const visible: (Prepared & { color: string })[] = []
    for (const part of parts) {
      const ts = routing.get(part.index)
      if (!ts || !isShown(ts, solo) || !ts.showOnKeyboard) continue
      visible.push({ ...part, color: ts.color ?? amberHex() })
    }
    // A visual-only change must not replay attacks or restart the synth.
    const cut = cancelLights ? start + Math.max(0, (performance.now() - anchor) / 1000 - latency()) * ratio : start
    cancelLights?.()
    const offset = anchor + (cut - start) * 1000 / ratio
    cancelLights = scheduleNoteTimeline(visible.map(t => t.notes), cut, ratio, offset, latency, (note, index) => {
      const track = visible[index]
      const color = liveHandColor(note, track.color, track.homogeneous)
      const key = pitch(note)
      const velocity = note.velocity * 127
      playSongKey(key, color, duration(note), velocity)
    }, playbackLights.publish)
  }
  refreshLights()
  return {
    refreshLights() { refreshLights(); if (!stopped) clearAllKeys() },
    stop() {
      stopped = true
      cancelAudio?.()
      cancelLights?.()
    },
  }
}
