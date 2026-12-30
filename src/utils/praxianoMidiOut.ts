const PRAXIANO_MIDI_OUT = 'Praxiano MIDI Out'

export function isPraxianoMidiOut(name: string): boolean {
  const unnumbered = name.trim().replace(/^\d+\s*-\s*/, '')
  const wrapped = unnumbered.match(/^MIDI(?:IN|OUT)\d*\s*\((.+)\)$/i)
  return (wrapped?.[1] ?? unnumbered).toLowerCase() === PRAXIANO_MIDI_OUT.toLowerCase()
}
