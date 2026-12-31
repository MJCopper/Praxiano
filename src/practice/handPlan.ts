import { Midi } from '@tonejs/midi'
import { parseMidi, writeMidi, type MidiEvent } from 'midi-file'
import type { Hand, ParsedMidi, ParsedNote } from '../types'
import { locked, pianoPart, overlappingNotes } from './handAnalysis'

export type Mode = 'Original' | 'Smart' | 'Reanalyse'
export type Choices = Record<number, Hand>
export type HandPlan = { mode: Mode; auto: Choices; manual: Choices; version: string; count: number }
export type HandPlans = Record<string, HandPlan>
export function validPlan(x: any): x is HandPlan {
  const valid = (v: any) =>
    v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.entries(v).every(([k, h]) => /^(0|[1-9]\d*)$/.test(k) && +k < x.count && (h === 'L' || h === 'R'))
  return (
    !!x &&
    ['Original', 'Smart', 'Reanalyse'].includes(x.mode) &&
    Number.isSafeInteger(x.count) &&
    x.count > 0 &&
    x.count <= 1000000 &&
    typeof x.version === 'string' &&
    x.version.length < 100 &&
    valid(x.manual) &&
    valid(x.auto) &&
    (x.mode !== 'Original' || !Object.keys(x.auto).length)
  )
}
export function makePlan(
  notes: ParsedNote[],
  bytes: Uint8Array,
  mode: Mode,
  manual: Choices,
  version: string,
): HandPlan {
  const auto: Choices = {}
  notes.forEach((n, i) => {
    const h = bytes[i * 3] & (mode === 'Smart' ? 8 : 16) ? 'R' : 'L'
    if (mode !== 'Original' && !locked(n) && h !== n.hand) auto[i] = h
  })
  return { mode, auto, manual, version, count: notes.length }
}

// The matcher, mixer and MIDI synth all mute by track. Move both edges of each
// note in a temporary SMF, leaving tempo, controllers and unrelated tracks alone.
function route(raw: ArrayBuffer, destinations: Map<number, number[]>) {
  const tone = new Midi(raw).tracks.filter((t) => t.notes.length)
  const file = parseMidi(new Uint8Array(raw))
  const tracks = file.tracks.filter((t) => t.some((e) => e.type === 'noteOn' && e.velocity))
  if (tracks.length !== tone.length) throw Error('Multi-channel track')
  type Timed = { tick: number; e: MidiEvent }
  const output = new Map<number, Timed[]>()
  for (const t of destinations.keys()) output.set(t, [])
  for (const [t, to] of destinations) {
    const pending = new Map<number, number[]>()
    const byStart = new Map<string, number[]>()
    if (to.length !== tone[t].notes.length) throw Error('Note count')
    tone[t].notes.forEach((n, i) => {
      const k = n.ticks + ':' + n.midi
      if (!byStart.has(k)) byStart.set(k, [])
      byStart.get(k)!.push(to[i])
    })
    let tick = 0
    for (const e of tracks[t]) {
      tick += e.deltaTime
      let target = t
      if (e.type === 'noteOn' || e.type === 'noteOff') {
        if (e.channel !== tone[t].channel) throw Error('Channel mismatch')
        const k = e.noteNumber
        if (e.type === 'noteOn' && e.velocity) {
          target = byStart.get(tick + ':' + k)?.shift() ?? -1
          if (!pending.has(k)) pending.set(k, [])
          pending.get(k)!.push(target)
        } else target = pending.get(k)?.shift() ?? -1
        if (!output.has(target)) throw Error('Unpaired note')
        e.channel = tone[target].channel
      }
      output.get(target)!.push({ tick, e })
    }
    if ([...pending.values()].some((q) => q.length)) throw Error('Missing note end')
  }
  for (const [t, list] of output) {
    list.sort(
      (a, b) => a.tick - b.tick || Number(a.e.type === 'endOfTrack') - Number(b.e.type === 'endOfTrack'),
    )
    let tick = 0
    tracks[t].length = 0
    for (const { tick: at, e } of list) {
      if (e.type === 'endOfTrack') continue
      e.deltaTime = at - tick
      tracks[t].push(e)
      tick = at
    }
    tracks[t].push({ type: 'endOfTrack', meta: true, deltaTime: list[list.length - 1].tick - tick })
  }
  return Uint8Array.from(writeMidi(file)).buffer
}

export function applyPlan(song: ParsedMidi, plan?: HandPlan): ParsedMidi {
  const base = song._beforeHands ?? song
  if (!plan) return base
  const part = pianoPart(base)
  if (!part || part.notes.length !== plan.count || !base._raw) return base
  const bins = new Map<number, ParsedNote[]>(),
    destinations = new Map<number, number[]>()
  for (const t of part.tracks) {
    bins.set(t.index, [])
    destinations.set(t.index, [])
  }
  const overlap = overlappingNotes(part.notes)
  let moved = false
  for (const [i, n] of part.notes.entries()) {
    const h = locked(n) ? n.hand : (plan.manual[i] ?? plan.auto[i] ?? n.hand)
    if (!h || (h !== n.hand && overlap.has(n))) return base
    const target = part.tracks.length === 1 ? n.trackIndex : part.tracks[part.hands.indexOf(h)].index
    if (target !== n.trackIndex) moved = true
    destinations.get(n.trackIndex)!.push(target)
    const copy = { ...n, trackIndex: target, hand: h }
    if (plan.manual[i]) {
      copy.handSource = 'manual'
      copy.handConfidence = 1
    } else if (h !== n.hand) copy.handConfidence = undefined
    bins.get(target)!.push(copy)
  }
  if ([...bins.values()].some((b) => !b.length)) return base
  try {
    const raw = moved ? route(base._raw, destinations) : base._raw
    // Re-establish the exact within-chord order used by the player and editor,
    // including any following octave shifts indexed by position in the track.
    const played = moved ? new Midi(raw).tracks.filter((t) => t.notes.length) : null
    const tracks = base.tracks.map((t) => {
      const notes = bins.get(t.index)
      if (!notes) return t
      if (played) {
        const order = played[t.index].notes
        if (order.length !== notes.length) throw Error('Note count changed')
        const positions = new Map(order.map((n, i) => [n.time + ':' + n.midi, i]))
        notes.sort(
          (a, b) =>
            a.time - b.time || positions.get(a.time + ':' + a.midi)! - positions.get(b.time + ':' + b.midi)!,
        )
        for (const [i, n] of notes.entries()) {
          const actual = order[i]
          if (
            actual.time !== n.time ||
            actual.midi !== n.midi ||
            actual.velocity !== n.velocity ||
            Math.abs(actual.duration - n.duration) > 1e-6
          )
            throw Error('Playback mismatch')
        }
      }
      return { ...t, notes }
    })
    return { ...base, tracks, _raw: raw, _beforeHands: base }
  } catch {
    return base
  } // unsupported SMFs stay intact
}
