import { useSyncExternalStore } from 'react'
import { useFeedback } from './roundFeedback'

// Keep session accounting synchronous. A chord or a batch of misses needs
// just one status display update before the next paint.
const readers = new Set<() => void>()
let off: (() => void) | undefined
let frame: number | undefined
function subscribe(render: () => void) {
  readers.add(render)
  off ??= useFeedback.subscribe((s, prev) => {
    if (s.live === prev.live || frame !== undefined) return
    frame = requestAnimationFrame(() => {
      frame = undefined
      for (const read of readers) read()
    })
  })
  return () => {
    readers.delete(render)
    if (readers.size) return
    off?.()
    off = undefined
    if (frame !== undefined) cancelAnimationFrame(frame)
    frame = undefined
  }
}

type Live = ReturnType<typeof useFeedback.getState>['live']
const current = () => useFeedback.getState().live
export function useLiveFeedback() {
  return useSyncExternalStore(subscribe, current)
}
export function useLiveValue<T>(select: (live: Live) => T) {
  return useSyncExternalStore(subscribe, () => select(current()))
}
