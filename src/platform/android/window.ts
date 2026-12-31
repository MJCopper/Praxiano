import { fullscreenLocked, useFullscreen } from '../../components/Workspace/fullscreen'
import { registerPlugin, SystemBars } from '@capacitor/core'
import { create } from 'zustand'

import { setClientPref } from '../../utils/clientPrefs'
const windowControls = registerPlugin<{
  setLandscape(options: { enabled: boolean }): Promise<void>
  setKeepScreenOn(options: { enabled: boolean }): Promise<void>
}>('PraxianoWindow')

type Orientation = 'system' | 'landscape'

export const useAndroidWindow = create<{
  orientation: Orientation
}>(() => ({
  orientation: 'system',
}))

export function setAndroidOrientation(orientation: Orientation) {
  void setClientPref('androidOrientation', orientation).catch(console.error)
  useAndroidWindow.setState({ orientation })
}

export function applyAndroidOrientation(landscape: boolean) {
  return windowControls.setLandscape({ enabled: landscape })
}

export function setAndroidKeepScreenOn(enabled: boolean) {
  return windowControls.setKeepScreenOn({ enabled })
}

let dialogs = 0
let queue = Promise.resolve()

export function syncAndroidBars() {
  queue = queue.catch(console.error).then(() => {
    if (fullscreenLocked()) return SystemBars.hide()
    const editingText = document.activeElement?.matches('input:not([type="range"]), textarea, [contenteditable="true"]')
    return useFullscreen.getState().active && !dialogs && !editingText && !document.hidden
      ? SystemBars.hide()
      : SystemBars.show()
  })
  return queue
}

export async function withAndroidSystemBars<T>(action: () => Promise<T>): Promise<T> {
  dialogs++
  try {
    await syncAndroidBars()
    return await action()
  } finally {
    dialogs--
    void syncAndroidBars().catch(console.error)
  }
}
