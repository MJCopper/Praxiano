import { create } from 'zustand'
import { useEffect } from 'react'

// Mobile installs its bridge after loading this module.
export const fullscreenLocked = () => typeof window !== 'undefined' && window.electronAPI?.fullscreenLocked === true

const defaults = { autoHide: true, delay: 3, info: false, startup: false }
export const fullscreenDelays = [1, 2, 3, 5, 10, 20, 30]
export const useFullscreen = create(() => ({ active: false, options: defaults }))

export function setFullscreen(active: boolean) {
  useFullscreen.setState({ active: fullscreenLocked() || active })
}

export function changeFullscreen(patch: Partial<typeof defaults>) {
  const options = { ...useFullscreen.getState().options, ...patch }
  useFullscreen.setState({ options })
  void window.electronAPI.setPrefs({ fullscreenOptions: options }).catch(console.error)
}

export function useFullscreenWindow() {
  const active = useFullscreen(s => fullscreenLocked() || s.active)
  useEffect(() => {
    let live = true
    if (fullscreenLocked()) setFullscreen(true)
    const initial = useFullscreen.getState()
    void window.electronAPI.getPrefs(['fullscreenOptions']).then(prefs => {
      const saved = prefs?.fullscreenOptions
      if (!live || !saved || initial !== useFullscreen.getState()) return
      const options = {
        autoHide: saved.autoHide !== false,
        delay: fullscreenDelays.includes(saved.delay) ? saved.delay : defaults.delay,
        info: saved.info === true,
        startup: saved.startup === true,
      }
      useFullscreen.setState({ options, active: fullscreenLocked() || options.startup })
    }).catch(console.error)
    return () => { live = false }
  }, [])
  useEffect(() => {
    let current = true
    void window.electronAPI.setFullScreen(active).catch(error => {
      if (current && active) setFullscreen(false)
      console.error(error)
    })
    return () => { current = false }
  }, [active])
  return active
}
