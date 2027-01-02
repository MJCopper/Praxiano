import { parseMidi } from 'midi-file'
import type { MusicalDocument } from '../practice/musicalDocument'

// Preserve native SMF bytes as the playback representation. This optional
// musical index must never make an otherwise usable legacy file unimportable.
export function indexMidi(bytes: Uint8Array): MusicalDocument | undefined {
  if (bytes[0] !== 77 || bytes[1] !== 84 || bytes[2] !== 104 || bytes[3] !== 100) return
  let file: ReturnType<typeof parseMidi>
  try { file = parseMidi(bytes) } catch { return }
  const ppq = file.header.ticksPerBeat
  // SMPTE files use wall time. Format 2 tracks have independent timelines.
  if (!ppq || file.header.format === 2) return
  const meters = new Map<number, number>([[0, 4 * ppq]])
  const credits: string[] = []
  let end = 0
  for (const track of file.tracks) {
    let time = 0
    for (const e of track) {
      time += e.deltaTime
      if (!Number.isSafeInteger(time) || time < 0) return
      if (e.type === 'timeSignature') {
        const length = ppq * 4 * e.numerator / e.denominator
        if (length >= 1 && Number.isFinite(length)) meters.set(time, length)
      }
      if (e.type === 'copyrightNotice') credits.push(e.text)
    }
    end = Math.max(end, time)
  }
  const changes = [...meters].sort(([a],[b]) => a - b)
  const starts: number[] = []
  for (let i = 0; i < changes.length; i++) {
    const [tick,length] = changes[i]
    const next = changes[i+1]?.[0] ?? end + 1
    for (let t = tick; t < next; t += length) {
      if (starts.length >= 100000) return
      starts.push(t)
    }
  }
  const doc: MusicalDocument = {
    format: 'midi', title: '', composer: '', credits: JSON.stringify(credits),
    parts: [], measures: [], events: [],
  }
  for (const [index,track] of file.tracks.entries()) {
    const part = String(index)
    const name = track.find(e => e.type === 'trackName')?.text || ''
    doc.parts.push({ id: part, name })
    const held = new Map<number, { event: MusicalDocument['events'][number]; tick: number }[]>()
    let tick = 0, measure = 0, last = -1
    for (const [order,e] of track.entries()) {
      tick += e.deltaTime
      while (measure + 1 < starts.length && starts[measure + 1] <= tick) measure++
      if (e.type === 'noteOff' || (e.type === 'noteOn' && !e.velocity)) {
        const start = held.get(e.channel * 128 + e.noteNumber)?.shift()
        if (start) start.event.duration = (tick - start.tick) / ppq
        continue
      }
      if (!['noteOn','timeSignature','keySignature','setTempo','marker','lyrics','cuePoint',
        'programChange','text'].includes(e.type) && !(e.type === 'controller' && e.controllerType === 64)) continue
      if (doc.events.length >= 250000) return
      const event: MusicalDocument['events'][number] = {
        part, measure, order, kind: e.type === 'noteOn' ? 'note' : e.type,
        onset: (tick - starts[measure]) / ppq, duration: 0, staff: null, voice: null,
        pitch: e.type === 'noteOn' ? e.noteNumber : null,
        channel: 'channel' in e ? e.channel : undefined,
        velocity: e.type === 'noteOn' ? e.velocity : undefined,
        lyrics: e.type === 'lyrics' ? e.text : null, fingers: null, harmony: null,
        markings: e.type === 'noteOn' || e.type === 'lyrics' ? null : JSON.stringify(e),
      }
      if (e.type === 'noteOn') {
        const key = e.channel * 128 + e.noteNumber
        if (!held.has(key)) held.set(key, [])
        held.get(key)!.push({ event, tick })
      }
      last = measure
      doc.events.push(event)
    }
    if (doc.measures.length + last + 1 > 250000) return
    for (let i = 0; i <= last; i++) {
      doc.measures.push({ part, index: i, label: String(i + 1), length: ((starts[i+1] ?? end) - starts[i]) / ppq })
    }
  }
  return doc
}
