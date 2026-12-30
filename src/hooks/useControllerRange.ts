import { useMemo } from 'react'
import { useStore } from '../store'
import { useComputerPiano } from '../store/computerPiano'
import { measuredMidiRange, useMidiSettings } from '../store/midiSettings'
import { targetRange } from '../utils/keyView'

export function useControllerRange() {
  const computer = useComputerPiano((s) => s.enabled)
  useComputerPiano((s) => s.octave)
  const measured = useMidiSettings((s) => measuredMidiRange(s.activeDevice || s.lastDevice))
  const keyboardSize = useStore((s) => s.keyboardSize)
  const keyboardOctave = useStore((s) => s.keyboardOctave)
  const keys = targetRange({ keyboardSize, keyboardOctave })
  const { low, high } = measured && !computer ? measured : { low: keys.min, high: keys.max }
  return useMemo(() => ({ low, high }), [low, high])
}
