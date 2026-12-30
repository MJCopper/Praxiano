import {keyVelocity} from '../practice/typing'
import { useEffect } from 'react'
import { computerPianoBase, useComputerPiano } from '../store/computerPiano'
export { useComputerPiano } from '../store/computerPiano'
import { isTextEntry } from '../utils/keyTarget'
import { playTouchNote } from './useMidiInput'

// Only letter practice changes sounding pitch. Keyup releases the stored pitch.
let typingShift:number|null=null
export function setTypingShift(shift:number|null){typingShift=shift}
const punctuation: Record<string, string> = {
  BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=',
}
function physicalKey(code: string) {
  return /^(Key[A-Z]|Digit[0-9])$/.test(code) ? code.slice(-1) : punctuation[code]
}

export function computerPianoLabel(note: number, octave: number) {
  const offset = note - computerPianoBase(octave)
  const { layout, shiftLayer } = useComputerPiano.getState()
  return layout[offset] ?? (shiftLayer && layout[offset-12] ? '↑' + layout[offset-12] : undefined)
}

// Analog keyboards can expose travel through a companion gamepad interface.
// Read it on keydown without adding a polling loop or delaying ordinary keys.
function pressureVelocity(key:string) {
  const {analogId,pressure,curve}=useComputerPiano.getState()
  if (!analogId || !pressure[key]) return
  try {
    const pad=Array.from(navigator.getGamepads()).find(p=>p?.id===analogId)
    if (!pad) return
    const source=pressure[key]
    const index=Number(source.slice(1))
    const value=source[0]==='b'?pad.buttons[index]?.value:pad.axes[index]*(source[0]==='-'?-1:1)
    if (value>0 && value<=1) return Math.max(1,Math.round(127*value**curve))
  } catch { /* fixed velocity fallback */ }
}

export function useComputerPianoInput() {
  useEffect(() => {
    let last=0
    const held = new Map<string, number>()
    const release = () => {
      for (const note of new Set(held.values())) playTouchNote(note, false, true)
      held.clear()
    }
    const down = (event: KeyboardEvent) => {
      const { enabled, octave, layout, shiftLayer } = useComputerPiano.getState()
      if (!enabled || event.defaultPrevented ||
        event.ctrlKey || event.altKey || event.metaKey || (event.shiftKey && !shiftLayer) || event.isComposing ||
        isTextEntry(event.target) || (event.target instanceof HTMLElement &&
          (event.target.isContentEditable || event.target.closest(typingShift===null?'[role="dialog"], [role="menu"], select':'[role="menu"], select')))) return
      const key = physicalKey(event.code)
      if (!key) return
      const offset = layout.indexOf(key)
      if (offset < 0) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (event.repeat || held.has(event.code)) return
      const note = computerPianoBase(octave) + offset + (typingShift??0) + (event.shiftKey ? 12 : 0)
      if (note < 0 || note > 127) return
      const sounding = [...held.values()].includes(note)
      held.set(event.code, note)
      const {dynamics,velocity}=useComputerPiano.getState()
      const now=performance.now()
      if (!sounding) playTouchNote(note, true, true,pressureVelocity(layout[offset])??keyVelocity(dynamics,velocity,now-last))
      last=now
    }
    const up = (event: KeyboardEvent) => {
      const note = held.get(event.code)
      if (note === undefined) return
      held.delete(event.code)
      if (![...held.values()].includes(note)) playTouchNote(note, false, true)
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', release)
    window.addEventListener('pagehide', release)
    window.addEventListener('praxiano-background', release)
    const stopSettings = useComputerPiano.subscribe(release)
    return () => {
      release()
      stopSettings()
      window.removeEventListener('pagehide', release)
      window.removeEventListener('praxiano-background', release)
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', release)
    }
  }, [])
}
