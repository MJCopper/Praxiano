import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export const defaultLayout = 'Q2W3ER5T6Y7UI9O0P[-]=\\'
// Alternate physical switches for keyboards that block number-row chords.
export const homeRowLayout = defaultLayout.replace(/[2356790=\-]/g, key => 'ASDFGHJKL'['2356790-='.indexOf(key)])
interface ComputerPianoSettings { dynamics:'fixed'|'predictive'|'random';smartKey:string; enabled: boolean; octave: number; layout: string; velocity: number; shiftLayer: boolean; analogId:string; curve:number; pressure:Record<string,string> }

export const useComputerPiano = create<ComputerPianoSettings>()(persist<ComputerPianoSettings>(
  () => ({ dynamics:'fixed',smartKey:'Tab',enabled: false, octave: 4, layout: defaultLayout, velocity: 90, shiftLayer: false, analogId:'', curve:1, pressure:{} }),
  { name: 'praxiano-computer-piano' },
))

export const computerPianoBase = (octave: number) => (octave + 1) * 12

export function computerPianoRange() {
  const { enabled, octave, shiftLayer } = useComputerPiano.getState()
  if (!enabled) return null
  const min = computerPianoBase(octave)
  return { min, max: Math.min(127, min + (shiftLayer ? 33 : 21)) }
}
