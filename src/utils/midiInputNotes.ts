interface DeviceNotes {
  held: Set<number>
  accepted: Map<number, number>
  ignored: Map<number, number>
}

/** Tracks the keys down on each input and the number of inputs holding a pitch. */
export class MidiInputNotes {
  private devices = new Map<string, DeviceNotes>()
  private owners = new Map<number, number>()

  private device(key: string): DeviceNotes {
    let notes = this.devices.get(key)
    if (!notes) {
      notes = { held: new Set(), accepted: new Map(), ignored: new Map() }
      this.devices.set(key, notes)
    }
    return notes
  }

  keys(): IterableIterator<string> { return this.devices.keys() }
  isHeld(key: string, note: number): boolean { return this.devices.get(key)?.held.has(note) ?? false }
  lastOn(key: string, note: number): number | undefined { return this.devices.get(key)?.accepted.get(note) }

  ignore(key: string, note: number): void {
    const { ignored } = this.device(key)
    ignored.set(note, (ignored.get(note) ?? 0) + 1)
  }

  consumeIgnored(key: string, note: number): boolean {
    const ignored = this.devices.get(key)?.ignored
    const count = ignored?.get(note)
    if (!ignored || !count) return false
    if (count === 1) ignored.delete(note)
    else ignored.set(note, count - 1)
    return true
  }

  hold(key: string, note: number, at?: number): void {
    const device = this.device(key)
    if (at !== undefined) device.accepted.set(note, at)
    if (device.held.has(note)) return
    device.held.add(note)
    this.owners.set(note, (this.owners.get(note) ?? 0) + 1)
  }

  /** True only when this input released the pitch and was its last owner. */
  release(key: string, note: number): boolean {
    if (!this.devices.get(key)?.held.delete(note)) return false
    const left = (this.owners.get(note) ?? 1) - 1
    if (left > 0) {
      this.owners.set(note, left)
      return false
    }
    this.owners.delete(note)
    return true
  }

  clear(key?: string): number[] {
    if (key === undefined) {
      const released = [...this.owners.keys()]
      this.owners.clear()
      this.devices.clear()
      return released
    }
    const notes = this.devices.get(key)
    if (!notes) return []
    const released: number[] = []
    for (const note of notes.held) if (this.release(key, note)) released.push(note)
    this.devices.delete(key)
    return released
  }
}
