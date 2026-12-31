import { measureKeys, onKeyboardMove } from './keyboardGeometry'
import { playTouchNote, releaseAndroidMidi } from '../../hooks/useMidiInput'

const notesByPointer = new Map<number, HTMLElement>()
const fingersByNote = new Map<number, number>()

function keyAt(element: Element | null): HTMLElement | undefined {
  return element?.closest<HTMLElement>('[data-android-note]') ?? undefined
}

function changeNote(pointer: number, next?: HTMLElement, stamp?: number) {
  const previous = notesByPointer.get(pointer)
  if (next === previous) return

  notesByPointer.delete(pointer)
  if (previous) {
    const note = Number(previous.dataset.androidNote)
    const remaining = (fingersByNote.get(note) ?? 1) - 1
    if (remaining === 0) {
      fingersByNote.delete(note)
      playTouchNote(note, false, false, undefined, stamp)
    } else {
      fingersByNote.set(note, remaining)
    }
  }

  if (!next) return
  const note = Number(next.dataset.androidNote)
  const fingers = fingersByNote.get(note) ?? 0
  fingersByNote.set(note, fingers + 1)
  notesByPointer.set(pointer, next)
  if (fingers === 0) playTouchNote(note, true, false, undefined, stamp)
}

export function installPointerKeyboard(enabled: (event: PointerEvent) => boolean) {
  const controller = new AbortController()
  const options = { signal: controller.signal }
  const tracked = new Set<number>()
  let root: HTMLElement | null = null
  let checkPosition = false
  let locate: ReturnType<typeof measureKeys> | undefined
  const invalidate = () => { locate = undefined }
  const resize = new ResizeObserver(invalidate)
  const offMove = onKeyboardMove(invalidate)
  window.addEventListener('scroll', invalidate, { ...options, capture: true })
  window.addEventListener('resize', invalidate, options)
  document.addEventListener('pointerdown', event => {
    const target = event.target as Element
    const key = keyAt(target)
    if (!key || event.button !== 0 || !enabled(event)) return
    event.preventDefault()
    const keyboard = key.closest<HTMLElement>('[data-keyboard-keys]')
    // An ancestor can move without resizing the keys. Validate the root
    // once per gesture, keeping all per-key bounds across repeated slides.
    if (!tracked.size) checkPosition = true
    if (root !== keyboard) {
      resize.disconnect()
      root = keyboard
      if (root) resize.observe(root)
      invalidate()
    }
    tracked.add(event.pointerId)
    key.setPointerCapture(event.pointerId)
    changeNote(event.pointerId, key, event.timeStamp)
  }, options)
  document.addEventListener('pointermove', event => {
    if (!tracked.has(event.pointerId)) return
    if (!root?.isConnected) return changeNote(event.pointerId)
    if (checkPosition && locate && !locate.current()) invalidate()
    checkPosition = false
    locate ??= measureKeys(root)
    changeNote(event.pointerId, locate(event.clientX, event.clientY), event.timeStamp)
  }, options)
  const stop = (event: PointerEvent) => {
    if (tracked.delete(event.pointerId)) changeNote(event.pointerId, undefined, event.timeStamp)
  }
  document.addEventListener('pointerup', stop, options)
  document.addEventListener('pointercancel', stop, options)
  document.addEventListener('lostpointercapture', stop, options)
  const release = () => {
    for (const pointer of tracked) changeNote(pointer, undefined)
    tracked.clear()
    invalidate()
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) release() }, options)
  window.addEventListener('blur', release, options)
  window.addEventListener('praxiano-release-touch', release, options)
  window.matchMedia('(orientation: landscape)').addEventListener('change', release, options)
  window.addEventListener('praxiano-background', () => {
    release()
    releaseAndroidMidi()
  }, options)
  return () => { release(); offMove(); resize.disconnect(); controller.abort() }
}
