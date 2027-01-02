const performanceControls = new Set([1, 7, 10, 11, 64, 66, 67, 91, 93])

/** Instrument mode protects the preset. General MIDI follows the song’s channels and programs. */
export function externalMidiMessage(message: ArrayLike<number>, channel: number | null, generalMidi = false): number[] | null {
  const status = message[0]
  if (!(status >= 0x80 && status < 0xf0)) return null
  if (generalMidi) return Array.from(message)
  const type = status & 0xf0
  if (type === 0xc0 || (type === 0xb0 && !performanceControls.has(message[1]))) return null
  const out = Array.from(message)
  if (channel !== null) out[0] = type | channel
  return out
}

export class ExternalMidiNotes {
  private notes = new Map<string, number>()
  private owners = new Map<number, number>()
  private channels = new Set<number>()
  private pedals = new Map<number, Map<string, number>>()

  constructor(private send: (bytes: number[]) => void) {}

  play(source: string, original: ArrayLike<number>, channel: number | null, generalMidi = false) {
    const message = externalMidiMessage(original, channel, generalMidi)
    if (!message) return
    const type = message[0] & 0xf0
    this.channels.add(message[0] & 15)
    if (type === 0xb0 && (message[1] === 64 || message[1] === 66)) {
      const pedal = ((message[0] & 15) << 7) + message[1]
      const origin = `${source}:${original[0] & 15}`
      let values = this.pedals.get(pedal)
      if (message[2]) {
        if (!values) this.pedals.set(pedal, values = new Map())
        values.set(origin, message[2])
      } else if (values) {
        values.delete(origin)
        if (!values.size) this.pedals.delete(pedal)
      }
      let value = 0
      if (values) for (const level of values.values()) value = Math.max(value, level)
      message[2] = value
    }
    if (type === 0x80 || type === 0x90) {
      const note = ((message[0] & 15) << 7) + message[1]
      const origin = `${source}:${original[0] & 15}:${note}`
      const count = this.notes.get(origin) ?? 0
      if (type === 0x80 || message[2] === 0) {
        if (!count) return
        if (count > 1) {
          this.notes.set(origin, count - 1)
          return
        }
        this.notes.delete(origin)
        const remaining = (this.owners.get(note) ?? 1) - 1
        if (remaining) {
          this.owners.set(note, remaining)
          return
        }
        this.owners.delete(note)
      } else {
        if (!count) this.owners.set(note, (this.owners.get(note) ?? 0) + 1)
        this.notes.set(origin, source === 'song' ? count + 1 : 1)
      }
    }
    this.send(message)
  }

  reset() {
    for (const channel of this.channels) {
      this.send([0xb0 | channel, 64, 0])
      this.send([0xb0 | channel, 66, 0])
    }
    for (const note of this.owners.keys()) this.send([0x80 | (note >> 7), note & 127, 0])
    for (const channel of this.channels) this.send([0xb0 | channel, 123, 0])
    this.notes.clear()
    this.owners.clear()
    this.channels.clear()
    this.pedals.clear()
  }
}
