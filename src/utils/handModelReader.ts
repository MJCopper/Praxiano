import { setSecondHandReader } from './handAssignment'
import { resolveHands } from '../practice/resolveHands'
import { rememberingReader } from './handReadCache'

export const HAND_MODEL_NAME = 'Praxiano v4'
export const handReaderVersion = 'v4-2fad90b5-1'
const reader = rememberingReader(handReaderVersion, (notes, engine, limits) => {
  const chosen = resolveHands(notes, engine, limits ?? { lhMaxFingers: 4, rhMaxFingers: 4 })
  return chosen.map(({ hand, confidence, model }) => ({
    hand,
    confidence: hand === model ? confidence : Math.min(0.49, confidence),
  }))
})

/** The model in this engine only (the background reader's own copy) */
export function installHandModel(enable: boolean): void {
  on = enable
  setSecondHandReader(enable ? reader : null, `m${handReaderVersion}`)
}

let on = false
export function setHandModelOn(enable: boolean): void {
  installHandModel(enable)
  // the renderer tells the main process, whose saves work out hands too
  if (typeof window !== 'undefined') void (window as any).electronAPI?.setHandModel?.(enable)
}
export const handModelOn = (): boolean => on
