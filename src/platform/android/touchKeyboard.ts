import { playTouchNote, releaseAndroidMidi } from '../../hooks/useMidiInput'

const notesByPointer = new Map<number, HTMLElement>()
const fingersByNote = new Map<number, number>()

function keyAt(element: Element | null): HTMLElement | undefined {
  return element?.closest<HTMLElement>('[data-android-note]') ?? undefined
}

function changeNote(pointer: number, next?: HTMLElement) {
  const previous = notesByPointer.get(pointer)
  if (next === previous) return

  notesByPointer.delete(pointer)
  if (previous) {
    if (![...notesByPointer.values()].includes(previous)) previous.removeAttribute('data-touch-pressed')
    const note = Number(previous.dataset.androidNote)
    const remaining = (fingersByNote.get(note) ?? 1) - 1
    if (remaining === 0) {
      fingersByNote.delete(note)
      playTouchNote(note, false)
    } else {
      fingersByNote.set(note, remaining)
    }
  }

  if (!next) return
  const note = Number(next.dataset.androidNote)
  const fingers = fingersByNote.get(note) ?? 0
  fingersByNote.set(note, fingers + 1)
  notesByPointer.set(pointer, next)
  next.setAttribute('data-touch-pressed', '')
  if (fingers === 0) playTouchNote(note, true)
}

export function installTouchKeyboard(enabled: (event: PointerEvent) => boolean = () => true) {
  const controller = new AbortController()
  const options = { signal: controller.signal }
  const tracked = new Set<number>()
  document.addEventListener('pointerdown', event => {
    const target = event.target as Element
    const key = keyAt(target)
    if (!key || event.button !== 0 || (event.pointerType !== 'touch' && !enabled(event))) return
    event.preventDefault()
    tracked.add(event.pointerId)
    key.setPointerCapture(event.pointerId)
    changeNote(event.pointerId, key)
  }, options)
  document.addEventListener('pointermove', event => {
    if (tracked.has(event.pointerId)) changeNote(event.pointerId, keyAt(document.elementFromPoint(event.clientX, event.clientY)))
  }, options)
  const stop = (event: PointerEvent) => {
    if (tracked.delete(event.pointerId)) changeNote(event.pointerId, undefined)
  }
  document.addEventListener('pointerup', stop, options)
  document.addEventListener('pointercancel', stop, options)
  document.addEventListener('lostpointercapture', stop, options)
  const release = () => {
    for (const pointer of tracked) changeNote(pointer, undefined)
    tracked.clear()
  }
  window.addEventListener('blur', release, options)
  window.addEventListener('praxiano-release-touch', release, options)
  window.matchMedia('(orientation: landscape)').addEventListener('change', release, options)
  window.addEventListener('praxiano-background', () => {
    release()
    releaseAndroidMidi()
  }, options)
  return () => { release(); controller.abort() }
}
