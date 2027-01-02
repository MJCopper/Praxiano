import { restoreInstrument } from '../../audio/liveInstrument'
import { create } from 'zustand'
import { useEffect } from 'react'

type Size = 'short' | 'tablet' | 'desktop'
export type Layout = {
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
// Classify the mobile viewport by its shorter edge so rotating a phone
// doesn't enable tablet overlays. Narrow desktop windows keep their controls.
export function phoneViewport(mobile: boolean, width: number, height: number) {
  return mobile && Math.min(width, height) < 600
}
function phone() {
  return typeof document !== 'undefined' && phoneViewport(
    document.documentElement.classList.contains('praxiano-android'), window.innerWidth, window.innerHeight)
}
function size(): Size {
  if (phone()) return 'short'
  return window.innerHeight < 500 || window.innerWidth < 760
    ? 'short'
    : window.innerWidth < 1150
      ? 'tablet'
      : 'desktop'
}
export const usePianoLayout = create<{
  layouts: Record<Size, Layout>
  size: Size
  phone: boolean
}>(() => ({
  layouts: defaults(),
  phone: phone(),
  size: typeof window === 'undefined' ? 'desktop' : size(),
}))
const phoneLayouts = new Map<Layout['labels'], Layout>()
function effectiveLayout(s: ReturnType<typeof usePianoLayout.getState>): Layout {
  const layout = s.layouts[s.size]
  if (!s.phone) return layout
  const { labels } = layout
  let limited = phoneLayouts.get(labels)
  if (!limited) {
    limited = { labels, guides: false, staff: false, idleSeconds: 0, info: 'none' }
    phoneLayouts.set(labels, limited)
  }
  return limited
}
export function currentLayout() {
  return effectiveLayout(usePianoLayout.getState())
}
export function useLayoutChoice() {
  return usePianoLayout(effectiveLayout)
}
export function usePhoneLayout() {
  return usePianoLayout(s => s.phone)
}
let changed = false
export function changeLayout(patch: Partial<Layout>, reset = false) {
  const { layouts, size } = usePianoLayout.getState()
  const next = { ...layouts, [size]: reset ? initial : { ...layouts[size], ...patch } }
  changed = true
  usePianoLayout.setState({ layouts: next })
  void window.electronAPI?.setPrefs?.({ pianoLayout: next })?.catch(console.error)
}
export function useRestoreLayout() {
  useEffect(() => {
    void restoreInstrument().catch(console.error)
    function resize() {
      const next = size()
      const mobilePhone = phone()
      const state = usePianoLayout.getState()
      if (next !== state.size || mobilePhone !== state.phone)
        usePianoLayout.setState({ size: next, phone: mobilePhone })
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
