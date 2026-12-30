import { restoreInstrument } from '../../audio/liveInstrument'
import { create } from 'zustand'
import { useEffect } from 'react'

type Size = 'short' | 'tablet' | 'desktop'
type Layout = {
  guides: boolean
  labels: 'none' | 'notes' | 'fingers' | 'computer'
  info: 'chords' | 'pedals' | 'input' | 'practice' | 'none'
  idleSeconds?: number
  staff: boolean
}
const initial: Layout = {
  guides: true,
  labels: 'none',
  info: 'chords',
  staff: false,
}
const defaults = () => ({ short: initial, tablet: initial, desktop: initial })
function size(): Size {
  return window.innerHeight < 500 || window.innerWidth < 760
    ? 'short'
    : window.innerWidth < 1150
      ? 'tablet'
      : 'desktop'
}
export const usePianoLayout = create<{
  layouts: Record<Size, Layout>
  size: Size
  focus: boolean
  advanced: boolean
}>(() => ({
  layouts: defaults(),
  size: typeof window === 'undefined' ? 'desktop' : size(),
  focus: false,
  advanced: false,
}))
export function currentLayout() {
  const s = usePianoLayout.getState()
  return s.layouts[s.size]
}
export function useLayoutChoice() {
  return usePianoLayout((s) => s.layouts[s.size])
}
let changed = false
export function changeLayout(patch: Partial<Layout>, reset = false) {
  const { layouts, size } = usePianoLayout.getState()
  const next = { ...layouts, [size]: reset ? initial : { ...layouts[size], ...patch } }
  changed = true
  usePianoLayout.setState({ layouts: next, ...(reset ? { focus: false, advanced: false } : {}) })
  void window.electronAPI?.setPrefs?.({ pianoLayout: next })?.catch(console.error)
}
export function useRestoreLayout() {
  useEffect(() => {
    void restoreInstrument().catch(console.error)
    function resize() {
      const next = size()
      if (next !== usePianoLayout.getState().size) usePianoLayout.setState({ size: next, advanced: false })
    }
    window.addEventListener('resize', resize)
    resize()
    void window.electronAPI
      ?.getPrefs?.(['pianoLayout'])
      ?.then((p) => {
        if (changed || !p?.pianoLayout) return
        const layouts = defaults()
        for (const key of Object.keys(layouts) as Size[]) {
          const v = p.pianoLayout[key]
          if (v && typeof v === 'object')
            layouts[key] = {
              guides: v.guides !== false,
              labels: ['notes', 'fingers', 'computer'].includes(v.labels) ? v.labels : 'none',
              idleSeconds: [5,10,20,30].includes(v.idleSeconds) ? v.idleSeconds : 0,
              staff: v.staff === true,
              info: ['chords', 'pedals', 'input', 'practice', 'none'].includes(v.info) ? v.info : 'chords',
            }
        }
        usePianoLayout.setState({ layouts })
      })
      .catch(console.error)
    return () => window.removeEventListener('resize', resize)
  }, [])
}
