import { androidStorage } from './platform/android/storage'
import { clientPref, clientPrefKeys, initializeClientPrefs } from './utils/clientPrefs'
import { installTouchShim } from './platform/android/touchShim'
import { installWebMidi } from './platform/android/webMidi'
import './platform/android/android.css'

document.documentElement.classList.add('praxiano-android')

async function start() {
  installTouchShim()
  installWebMidi()
  initializeClientPrefs(await androidStorage.prefs(clientPrefKeys))
  const { installAndroidBridge } = await import('./platform/android/bridge')
  await installAndroidBridge()
  const { libraryRestored, useStore } = await import('./store')
  await libraryRestored
  const { PORTABLE_SIZES, STANDARD_SIZES, isPortableSize } = await import('./utils/keyLayout')
  const keyboard = useStore.getState()
  const storedSize = Number(clientPref('androidKeyboardSize'))
  const preferred = [...PORTABLE_SIZES, ...STANDARD_SIZES].find(size => size === storedSize)
  if (preferred) {
    if (isPortableSize(preferred)) keyboard.setPortableKeyboards(true)
    keyboard.setKeyboardSize(preferred)
  } else if (Math.min(innerWidth, innerHeight) < 700 && keyboard.portableKeyboards) {
    keyboard.setKeyboardSize(37)
  }
  const [
    { mountApp },
    { default: Transport, AndroidControls: Controls, AndroidOctaveControls: OctaveControls, AndroidLifecycle: Lifecycle },
    { default: Library },
    { default: Tracks },
    { installTouchKeyboard },
  ] = await Promise.all([
    import('./mountApp'),
    import('./platform/android/AndroidTransport'),
    import('./platform/android/AndroidLibrary'),
    import('./platform/android/AndroidTracks'),
    import('./platform/android/touchKeyboard'),
  ])
  mountApp({ Transport, Controls, Library, Tracks, OctaveControls, Lifecycle })
  installTouchKeyboard()
}

void start().catch(error => {
  console.error('Android startup failed', error)
  const root = document.getElementById('root')
  if (root) root.textContent = 'Praxiano could not start. Close and reopen the app to try again.'
})
