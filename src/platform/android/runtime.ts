import { useSyncExternalStore } from 'react'

export const isAndroidApp = typeof document !== 'undefined' && document.documentElement.classList.contains('praxiano-android')

const compact = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(max-width: 920px), (max-height: 480px)')
  : null

function subscribe(listener: () => void) {
  compact?.addEventListener('change', listener)
  return () => compact?.removeEventListener('change', listener)
}

export function useCompactAndroidLayout() {
  return useSyncExternalStore(subscribe, () => isAndroidApp && !!compact?.matches, () => false)
}
