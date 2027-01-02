import { isAndroidApp } from '../../platform/android/runtime'
import { useStore } from '../../store'
import type { KeyboardSize } from '../../types'
import { setClientPref } from '../../utils/clientPrefs'

// Only an explicit size choice should replace the Android startup preference.
// MIDI range detection and temporary computer-keyboard views bypass this path.
export function chooseKeyboardSize(size: KeyboardSize) {
  const state = useStore.getState()
  state.setKeyboardSize(size)
  if (isAndroidApp) void setClientPref('androidKeyboardSize', String(size)).catch(console.error)
}
