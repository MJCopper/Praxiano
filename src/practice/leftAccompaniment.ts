import type { ParsedNote, ParsedTrack } from '../types'

// A projected lane can contain several different pitches. Only illuminate
// the exact score note whose voice started, including through pedal sustain.
const active = new Set<ParsedNote>()
const listeners = new Set<() => void>()
export const soundingAccompaniment: ReadonlySet<ParsedNote> = active
export let accompanimentRevision = 0
export function onAccompanimentChange(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function illuminate(source: ParsedNote, on: boolean) {
  if (on) active.add(source)
  else active.delete(source)
  accompanimentRevision++
  for (const listener of listeners) listener()
}

interface Attack { pitch: number; velocity: number; source: ParsedNote }
type Event = { time: number; note: Attack; release: boolean }
type Voice = (pitch: number, velocity: number) => () => void
const EPS = 1e-6
const MIN_HELD_SECONDS = 0.5

/** Convert the file's pedal to held notes, so it also works on a shared MIDI channel. */
export function leftAccompanimentEvents(tracks: ParsedTrack[], transpose: number, duration: number): Event[] {
  const events: Event[] = []
  for (const track of tracks) {
    const pedal = track.sustainEvents ?? []
    for (const note of track.notes) {
      const pitch = note.midi + transpose
      if (pitch < 0 || pitch > 127) continue
      let end = note.time + Math.max(0.01, note.duration)
      let low = 0, high = pedal.length
      while (low < high) {
        const mid = (low + high) >> 1
        if (pedal[mid].time <= end) low = mid + 1
        else high = mid
      }
      if (pedal[low - 1]?.down) end = pedal[low]?.time ?? duration
      else end = Math.max(end, note.time + MIN_HELD_SECONDS)
      end = Math.max(note.time + 0.01, end)
      const held = { source: note, pitch, velocity: Math.max(1, Math.min(127, Math.round(note.velocity * 127))) }
      events.push({ time: note.time, note: held, release: false }, { time: end, note: held, release: true })
    }
  }
  return events.sort((a, b) => a.time - b.time || Number(b.release) - Number(a.release))
}

/** Advance at song tempo between cues, then freeze the left hand at the target cue. */
export class LeftAccompaniment {
  private index = 0
  private struck = new Set<Attack>()
  private desired = new Map<number, Attack>()
  private voices = new Map<number, { note: Attack; release: () => void }>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private cue: number | null = null

  constructor(private readonly events: readonly Event[], private readonly play: Voice) {}

  private advance(time: number, boundary?: number) {
    const through = time + EPS
    const includes = (event: Event) => (boundary === undefined || event.time < boundary - EPS) && event.time <= through
    const next = this.events[this.index]
    if (!next || !includes(next)) return
    const changed = new Set<number>()
    while (this.index < this.events.length && includes(this.events[this.index])) {
      const { note, release } = this.events[this.index++]
      if (!release) {
        if (this.struck.delete(note)) continue
        this.desired.set(note.pitch, note)
      } else if (this.desired.get(note.pitch) === note) {
        this.desired.delete(note.pitch)
      } else continue
      changed.add(note.pitch)
    }
    for (const pitch of changed) this.updateVoice(pitch)
  }

  private updateVoice(pitch: number) {
    const note = this.desired.get(pitch)
    const voice = this.voices.get(pitch)
    if (voice?.note === note) return
    voice?.release()
    if (note) {
      const release = this.play(pitch, note.velocity)
      this.voices.set(pitch, { note, release: () => {
        illuminate(note.source, false)
        release()
      } })
      illuminate(note.source, true)
    } else this.voices.delete(pitch)
  }

  /** Follow continuous playback without starting a second clock. */
  follow(time: number) {
    if (this.cue !== null && time < this.cue) this.stop()
    this.cue = time
    this.advance(time)
  }

  /** Sound attacks written at the exact time of a correctly played right-hand note. */
  strikeAt(time: number) {
    if (this.cue === null) return
    this.advance(this.cue, this.cue)
    let low = this.index, high = this.events.length
    while (low < high) {
      const mid = (low + high) >> 1
      if (this.events[mid].time < time - EPS) low = mid + 1
      else high = mid
    }
    for (let i = low; i < this.events.length && this.events[i].time <= time + EPS; i++) {
      const { note, release } = this.events[i]
      if (release || this.struck.has(note)) continue
      this.struck.add(note)
      this.desired.set(note.pitch, note)
      this.updateVoice(note.pitch)
    }
  }

  holdAt(time: number, speed: number, finish?: () => void) {
    const previousCue = this.cue
    if (previousCue !== null && time < previousCue) this.stop()
    clearTimeout(this.timer)
    const from = this.cue
    this.cue = time
    const boundary = finish ? undefined : time
    if (from === null || time <= from) {
      this.advance(time, boundary)
      finish?.()
      return
    }
    // If the player advances before the phrase finishes, catch up to the cue
    // they've just played before starting the next phrase.
    this.advance(from)
    const started = performance.now()
    const tick = () => {
      const position = Math.min(time, from + (performance.now() - started) * speed / 1000)
      this.advance(position, boundary)
      const next = this.events[this.index]
      if (next && (boundary === undefined ? next.time <= time + EPS : next.time < boundary - EPS)) {
        const delay = (Math.min(time, next.time) - from) / speed * 1000 - (performance.now() - started)
        this.timer = setTimeout(tick, Math.max(0, delay))
      } else if (finish && this.voices.size && position < time) {
        this.timer = setTimeout(tick, (time - position) / speed * 1000)
      } else finish?.()
    }
    tick()
  }

  stop() {
    clearTimeout(this.timer)
    for (const voice of this.voices.values()) voice.release()
    this.voices.clear()
    this.desired.clear()
    this.struck.clear()
    this.cue = null
    this.index = 0
  }
}
