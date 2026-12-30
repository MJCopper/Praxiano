import { useEffect, useState } from 'react'
import { useLayoutChoice } from './pianoLayout'

// Leave transport components mounted so hiding chrome cannot interrupt playback.
export function useIdleControls(enabled: boolean) {
  const { idleSeconds = 0 } = useLayoutChoice()
  const [hidden, hide] = useState(false)
  useEffect(() => {
    hide(false)
    if (!enabled || !idleSeconds) return
    let timer: number
    let dragging = false
    function schedule() {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (dragging || document.querySelector('dialog[open], [role="dialog"], [role="menu"], [aria-expanded="true"]:is(.pf-bar *, .android-transport *), :is(input, textarea, select):focus, button:focus-visible')) {
          schedule()
          return
        }
        hide(true)
      }, idleSeconds * 1000)
    }
    function wake(event: Event) {
      if (event.target instanceof Element && event.target.closest('[data-keyboard-keys]')) return
      if (event.type === 'pointerdown') dragging = true
      hide(false)
      schedule()
    }
    function release() { dragging = false }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' || e.key === 'Tab') wake(e)
    }
    schedule()
    window.addEventListener('pointermove', wake, true)
    window.addEventListener('pointerdown', wake, true)
    window.addEventListener('pointerup', release, true)
    window.addEventListener('pointercancel', release, true)
    window.addEventListener('keydown', key, true)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pointermove', wake, true)
      window.removeEventListener('pointerdown', wake, true)
      window.removeEventListener('pointerup', release, true)
      window.removeEventListener('pointercancel', release, true)
      window.removeEventListener('keydown', key, true)
    }
  }, [enabled, idleSeconds])
  return enabled && !!idleSeconds && hidden
}
