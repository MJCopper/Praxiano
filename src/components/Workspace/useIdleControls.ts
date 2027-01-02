import { useEffect, useState } from 'react'
import { useFullscreen } from './fullscreen'
import { useLayoutChoice } from './pianoLayout'

// Leave transport components mounted so hiding chrome cannot interrupt playback.
export function useIdleControls(enabled: boolean, fullscreen: boolean) {
  const { idleSeconds: normalDelay = 0 } = useLayoutChoice()
  const options = useFullscreen(s => s.options)
  const idleSeconds = fullscreen ? (options.autoHide ? options.delay : 0) : normalDelay
  const [hidden, hide] = useState(false)
  useEffect(() => {
    hide(false)
    if (!enabled || !idleSeconds) return
    let timer: number
    let dragging = false
    let asleep = false
    function schedule() {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (dragging || document.querySelector('dialog[open], [role="dialog"], [role="menu"], [aria-expanded="true"]:is(.pf-bar *, .android-transport *), :is(input, textarea, select):focus, :root:not([data-android-touch]) button:focus-visible')) {
          schedule()
          return
        }
        asleep = true
        hide(true)
      }, idleSeconds * 1000)
    }
    function wake(event: Event) {
      if (event.target instanceof Element && event.target.closest('[data-keyboard-keys], .pf-roll-info .pf-time')) return
      if (fullscreen && asleep && event instanceof PointerEvent) {
        if (event.pointerType === 'mouse') {
          if (event.clientY > 12) return
        } else {
          if (event.type !== 'pointerdown' || !(event.target instanceof Element)) return
          const area = event.target.closest('[data-piano-roll-area]') ?? event.target.closest('.ws-playfield')
          if (!area || event.target.closest('button, input, select, a, [role="button"]')) return
          const bounds = area.getBoundingClientRect()
          if (event.clientY > bounds.top + Math.min(100, bounds.height / 3)) return
          // Revealing controls must not also seek the song.
          event.preventDefault()
          event.stopPropagation()
        }
      }
      asleep = false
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
  }, [enabled, idleSeconds, fullscreen])
  return enabled && !!idleSeconds && hidden
}
