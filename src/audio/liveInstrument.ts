import { create } from 'zustand'

interface Instruments {
  program: number
  favourites: number[]
  recent: number[]
}
const key = 'studio.liveInstrument'
const valid = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 128
const list = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter(valid))] : [])
export function readInstruments(v?: Partial<Instruments>): Instruments {
  return {
    program: valid(v?.program) ? v.program : 0,
    favourites: list(v?.favourites),
    recent: list(v?.recent).slice(0, 8),
  }
}
export const useInstrument = create<Instruments>(() => readInstruments())
let edited = false
export async function restoreInstrument() {
  const prefs = await window.electronAPI?.getPrefs?.([key])
  if (!edited && prefs?.[key]) useInstrument.setState(readInstruments(prefs[key]))
}
export function chooseProgram(program: number, favourite = false) {
  if (!valid(program)) return
  edited = true
  const current = useInstrument.getState()
  const stars = current.favourites
  const next = favourite
    ? {
        ...current,
        favourites: stars.includes(program) ? stars.filter((n) => n !== program) : [program, ...stars],
      }
    : { ...current, program, recent: [program, ...current.recent.filter((n) => n !== program)].slice(0, 8) }
  useInstrument.setState(next)
  void window.electronAPI?.setPrefs?.({ [key]: next })?.catch(console.error)
}
