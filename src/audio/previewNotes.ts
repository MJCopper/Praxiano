// Preview callers include both normalized MIDI-file velocities and 7-bit
// keyboard velocities. All output adapters receive a valid note-on byte.
export function previewVelocity(value: number) {
  if (!Number.isFinite(value)) return 90
  return Math.max(1, Math.min(127, Math.round(value <= 1 ? value * 127 : value)))
}

// One release per channel/pitch. A repeated click replaces the old deadline.
// Keep one instance per output so resetting a driver cannot mute another.
export class PreviewNotes {
  private pending = new Map<number, { timer: ReturnType<typeof setTimeout>; release: () => void }>()

  play(channel: number, pitch: number, duration: number, attack: () => void, release: () => void) {
    const key = channel * 128 + pitch
    const previous = this.pending.get(key)
    if (previous) {
      clearTimeout(previous.timer)
      this.pending.delete(key)
      previous.release()
    }
    attack()
    const timer = setTimeout(() => {
      this.pending.delete(key)
      release()
    }, duration)
    this.pending.set(key, { timer, release })
  }

  // The backend resets all voices when it stops.
  clear() {
    for (const note of this.pending.values()) clearTimeout(note.timer)
    this.pending.clear()
  }
}
