import { useEffect, type RefObject } from 'react'
import { useStore, playbarOn } from '../store'

/** Viewport Y of the keys when they act as the waterfall hit line. */
export function useKeyboardHitLine(): number | null {
  return useStore(s => playbarOn(s) ? null : s.keyboardTopY)
}

export function useTrackKeyboardTop(keysRef: RefObject<HTMLDivElement | null>, playbarVisible: boolean): void {
  const placement = useStore(s => s.keyboardMode)
  useEffect(() => {
    const keys = keysRef.current
    if (playbarVisible || !keys) return

    let frame: number | null = null
    const publish = (top: number | null) => {
      const store = useStore.getState()
      if (store.keyboardTopY !== top) store.setKeyboardTopY(top)
    }
    const schedule = () => {
      if (frame !== null) return
      frame = requestAnimationFrame(() => {
        frame = null
        publish(Math.round(keys.getBoundingClientRect().top))
      })
    }

    const resize = new ResizeObserver(schedule)
    const floatingPanel = keys.closest('[data-floating-keyboard]')
    // Observe the layout containers as well as the keys. The keys can move
    // when a header, the dock, or the roll changes size independently.
    const roll = floatingPanel ? null : document.querySelector('[data-piano-roll-area]')
    for (const node of [keys, keys.parentElement, keys.parentElement?.parentElement, floatingPanel, roll]) {
      if (node) resize.observe(node)
    }
    // Dragging the floating panel changes its CSS position without resizing it.
    const position = floatingPanel ? new MutationObserver(schedule) : null
    if (floatingPanel) position?.observe(floatingPanel, { attributes: true, attributeFilter: ['style'] })
    const viewport = window.visualViewport
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', schedule, true)
    viewport?.addEventListener('resize', schedule)
    viewport?.addEventListener('scroll', schedule)
    schedule()

    return () => {
      if (frame !== null) cancelAnimationFrame(frame)
      resize.disconnect()
      position?.disconnect()
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule, true)
      viewport?.removeEventListener('resize', schedule)
      viewport?.removeEventListener('scroll', schedule)
      publish(null)
    }
  }, [keysRef, playbarVisible, placement])
}
