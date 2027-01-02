import { guideVelocity } from './guideVelocity'
import { keyDisplayChanged } from '../utils/trackShown'
import { parseMidi, writeMidi, type MidiEvent } from 'midi-file'

type TrackSwitch = { practiceGuide?: boolean; index: number; muted: boolean; solo: boolean }
type Song = ReturnType<typeof parseMidi>
interface Part {
  notes: number[]
  held?: Uint8Array
  lastOff?: Map<number, number>
  complete: boolean
}
interface PreparedSong {
  bytes: Uint8Array
  parsed?: { song: Song; parts: Int32Array[]; count: number }
  filtered?: { flags: Uint8Array; bytes: Uint8Array }
}
const cache = new WeakMap<ArrayBuffer, PreparedSong>()

function prepare(song: Song): NonNullable<PreparedSong['parsed']> {
  let count = 0
  const parts = song.tracks.map(source => {
    const assignments = new Int32Array(source.length).fill(-1)
    const programs = new Uint8Array(16)
    const byPart = new Map<number, Part>()
    let tick = 0
    // Match the MIDI parser's channel/program split and first-seen order.
    for (let i = 0; i < source.length; i++) {
      const event = source[i]
      tick += event.deltaTime
      if (!('channel' in event)) continue
      if (event.type === 'programChange') programs[event.channel] = event.programNumber
      const key = event.channel * 128 + programs[event.channel]
      let part = byPart.get(key)
      if (!part) byPart.set(key, part = { notes: [], complete: false })
      if (event.type !== 'noteOn' && event.type !== 'noteOff') continue
      part.notes.push(i)
      if (part.complete) continue

      const pitch = event.noteNumber
      if (event.type === 'noteOn' && event.velocity > 0) {
        part.complete = part.lastOff?.get(pitch) === tick
        ;(part.held ??= new Uint8Array(256))[pitch] = 1
      } else if (part.held?.[pitch]) {
        part.complete = true
      } else {
        // A release at the same tick can precede its attack in the file.
        ;(part.lastOff ??= new Map()).set(pitch, tick)
      }
    }
    for (const part of byPart.values()) {
      if (!part.complete) continue
      for (const i of part.notes) assignments[i] = count
      count++
    }
    return assignments
  })
  return { song, parts, count }
}

export function filterPlaybackTracks(raw: ArrayBuffer, tracks: readonly TrackSwitch[]): Uint8Array {
  let prepared = cache.get(raw)
  if (!prepared) cache.set(raw, prepared = { bytes: new Uint8Array(raw) })
  const solo = tracks.some(track => track.solo)
  if (!solo && !tracks.some(track => track.muted || track.practiceGuide)) return prepared.bytes

  const { song, parts, count } = (prepared.parsed ??= prepare(parseMidi(prepared.bytes)))
  const flags = new Uint8Array(count)
  for (const track of tracks) flags[track.index] = track.muted || (solo && !track.solo) ? 0 : track.practiceGuide ? 2 : 1
  const last = prepared.filtered
  if (last && flags.every((flag, index) => flag === last.flags[index])) return last.bytes

  const kept = song.tracks.map((source, track) => {
    const retained: MidiEvent[] = []
    let skipped = 0
    for (let i = 0; i < source.length; i++) {
      const event = source[i]
      const part = parts[track][i]
      if (part >= 0 && !flags[part]) {
        skipped += event.deltaTime
      } else {
        if (flags[part] === 2 && event.type === 'noteOn') {
          retained.push({ ...event, velocity: guideVelocity(event.velocity, true), deltaTime: event.deltaTime + skipped })
        } else retained.push(skipped ? { ...event, deltaTime: event.deltaTime + skipped } : event)
        skipped = 0
      }
    }
    return retained
  })
  const bytes = Uint8Array.from(writeMidi({ header: song.header, tracks: kept }))
  prepared.filtered = { flags, bytes }
  return bytes
}

// Rebuilding the light timeline walks every remaining note. Mixer faders
// and track labels affect neither that timeline nor the filtered MIDI.
type PlaybackTrack = TrackSwitch & {
  visible: boolean
  showOnKeyboard: boolean
  practicePart?: boolean
  color: string
}

export function playbackTrackChange(previous: readonly PlaybackTrack[], next: readonly PlaybackTrack[]) {
  if (previous === next) return 'none'
  if (previous.length !== next.length) return 'player'
  let lights = false
  for (let i = 0; i < next.length; i++) {
    const a = previous[i], b = next[i]
    if (a === b) continue
    if (a.index !== b.index || a.muted !== b.muted || a.solo !== b.solo || a.practiceGuide !== b.practiceGuide) return 'player'
    if (keyDisplayChanged(a, b)) lights = true
  }
  return lights ? 'lights' : 'none'
}
