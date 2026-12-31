import { isAndroidApp } from '../../platform/android/runtime'
import { useStore } from '../../store'
import type { KeyboardSize } from '../../types'
import { setClientPref } from '../../utils/clientPrefs'
import { isPortableSize } from '../../utils/keyLayout'

// Only an explicit size choice should replace the Android startup preference.
// MIDI range detection and temporary computer-keyboard views bypass this path.
export function chooseKeyboardSize(size: KeyboardSize) {
  const state = useStore.getState()
  if (isPortableSize(size) && !state.portableKeyboards) state.setPortableKeyboards(true)
  state.setKeyboardSize(size)
  if (isAndroidApp) void setClientPref('androidKeyboardSize', String(size)).catch(console.error)
}

export function choosePortableKeyboards(enabled: boolean) {
  useStore.getState().setPortableKeyboards(enabled)
  if (isAndroidApp && !enabled)
    void setClientPref('androidKeyboardSize', String(useStore.getState().keyboardSize)).catch(console.error)
}
