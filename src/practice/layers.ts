import { Midi } from '@tonejs/midi'
export interface Event {
  device: string
  time: number
  kind: 'on' | 'off' | 'cc'
  number: number
  value: number
}
export interface Layer {
  events: Event[]
  duration: number
  beat?: number
  muted?: boolean
  repeats?: number
  solo?: boolean
  volume?: number
  bank?: string
  program?: number
}
export function splitPasses(events: Event[], duration: number, period: number): Layer[] {
  if (!Number.isFinite(period)) return [{ events, duration }]
  const passes: Layer[] = []
  const held = new Map<string, Event>()
  let cursor = 0
  for (let start = 0; start < duration; start += period) {
    const notes = [...held.values()].map((event) => ({ ...event, time: 0 }))
    while (cursor < events.length && events[cursor].time < start + period) {
      const e = events[cursor++]
      const id = e.device + (e.kind === 'cc' ? '/cc/' : '/key/') + e.number
      if (e.kind === 'off' || (e.kind === 'cc' && !e.value)) held.delete(id)
      else held.set(id, e)
      notes.push({ ...e, time: Math.max(0, e.time - start) })
    }
    if (notes.length) passes.push({ events: notes, duration: Math.min(duration - start, period) })
  }
  return passes
}
export function render(layers: Layer[], bpm: number, division: number) {
  const midi = new Midi()
  midi.header.setTempo(bpm)
  const grid = division ? 240 / bpm / division : 0
  const snap = (time: number) => (grid ? Math.round(time / grid) * grid : time)
  const solo = layers.some((l) => l.solo && !l.muted)
  layers.forEach((layer, index) => {
    if (layer.muted || (solo && !layer.solo)) return
    const tracks = new Map<string, ReturnType<Midi['addTrack']>>()
    for (let pass = 0; pass < Math.max(1, Math.min(16, layer.repeats ?? 1)); pass++) {
      const offset = pass * layer.duration + ((layer.beat ?? 0) * 60) / bpm
      const held = new Map<string, Event>()
      function finish(note: Event, end: number) {
        tracks.get(note.device)!.addNote({
          midi: note.number,
          velocity: Math.max(1, note.value * (layer.volume ?? 1)) / 127,
          time: offset + Math.min(Math.max(0, layer.duration - 0.02), snap(note.time)),
          duration: Math.max(0.02, Math.min(layer.duration - snap(note.time), end - note.time)),
        })
      }
      for (const event of layer.events) {
        let track = tracks.get(event.device)
        if (!track) {
          track = midi.addTrack()
          track.instrument.number = layer.program ?? 0
          track.name = 'Take ' + (index + 1) + ' · ' + (tracks.size + 1)
          const channel = (midi.tracks.length - 1) % 15
          track.channel = channel >= 9 ? channel + 1 : channel
          tracks.set(event.device, track)
        }
        if (event.kind === 'cc') {
          track.addCC({ number: event.number, value: event.value / 127, time: offset + event.time })
          continue
        }
        const id = event.device + '/' + event.number
        const previous = held.get(id)
        if (previous) finish(previous, event.time)
        if (event.kind === 'on') held.set(id, event)
        else held.delete(id)
      }
      for (const note of held.values()) finish(note, layer.duration)
      for (const track of tracks.values())
        track.addCC({ number: 64, value: 0, time: Math.max(offset + layer.duration, track.duration) })
    }
  })
  return midi
}
