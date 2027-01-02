import { useRangeCue } from '../../practice/rangePlan'
import { fullscreenLocked, setFullscreen, useFullscreen } from '../../components/Workspace/fullscreen'
import { PianoBar } from '../../components/Workspace/PianoControls'
import { PianoEngine } from '../../piano/PianoEngine'
import { PlayerMenu } from '../../components/Workspace/PlayerMenu'
import { goBack, libraryBack, toggleLibrary } from '../../components/Workspace/navigation'
import { useTraining } from '../../practice/training'
import { ToolbarLabel } from '../../components/Transport/ToolbarLabel'
import { isPortableSize } from '../../utils/keyLayout'
import { setClientPref } from '../../utils/clientPrefs'
import { memo, useEffect, useState } from 'react'
import { App as AndroidApp } from '@capacitor/app'
import { Bluetooth, Library } from 'lucide-react'
import { t } from '../../utils/i18n'
import { useStore } from '../../store'
import { PraxianoMidi } from './webMidi'
import { reviewing } from '../../practice/reviewState'
import { useSession } from '../../practice/session'
import { closeSession } from '../../components/Practice/SessionPanel'
import { useProgress } from '../../components/Practice/PracticeProgress'
import { applyAndroidOrientation, setAndroidOrientation, syncAndroidBars, useAndroidWindow, withAndroidSystemBars } from './window'

export function AndroidLifecycle() {
  const fullscreen = useFullscreen(s => s.active)
  const orientation = useAndroidWindow(s => s.orientation)
  useEffect(() => {
    document.documentElement.classList.toggle('android-immersive', fullscreen)
    window.dispatchEvent(new Event('praxiano-release-touch'))
  }, [fullscreen])
  useEffect(() => {
    void applyAndroidOrientation(orientation === 'landscape').catch(console.error)
  }, [orientation])
  useEffect(() => {
    const { pausePlayback } = PianoEngine
    let mounted = true
    let scanRequest = 0
    const refreshLibrary = async () => {
      const request = ++scanRequest
      const { libraryFolder } = useStore.getState()
      if (!libraryFolder) return
      const entries = await window.electronAPI.scanMidiFolder(libraryFolder)
      const state = useStore.getState()
      if (mounted && request === scanRequest && state.libraryFolder === libraryFolder) state.setLibraryFiles(entries)
    }
    const unsubscribe = useStore.subscribe((state, before) => {
      if (state.midi === before.midi) return
      const path = (state.midi as { _filePath?: string } | null)?._filePath
      if (path) void setClientPref('androidLastSong', path).catch(console.error)
    })
    const back = AndroidApp.addListener('backButton', () => {
      const state = useStore.getState()
      const dialog=document.querySelector<HTMLDialogElement>('dialog[open]')
      if (dialog) {
        if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close()
      }
      else if (state.settingsWindowOpen) {
        const settings = document.querySelector('[data-android-settings]')
        if (!settings || settings.dispatchEvent(new Event('cancel', { cancelable: true })))
          state.closeSettingsWindow()
      }
      else if (useProgress.getState().open || reviewing() || useSession.getState().cardOpen) closeSession()
      else if (state.trackPanelOpen) state.setTrackPanelOpen(false)
      else if (state.settingsPanelOpen) {
        const menu = document.querySelector('.library-actions[role="menu"]')
        const parent = document.querySelector<HTMLButtonElement>('.android-library-parent')
        if (menu) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))
        else if (parent) parent.click()
        else libraryBack()
      }
      else if (!fullscreenLocked() && useFullscreen.getState().active) setFullscreen(false)
      else if (useTraining.getState().open) goBack()
      else if (PianoEngine.transport().practice) PianoEngine.playMode()
      else void AndroidApp.minimizeApp()
    })
    const onLibraryChanged = () => { void refreshLibrary().catch(console.error) }
    const refreshBars = () => { void syncAndroidBars().catch(console.error) }
    const active = AndroidApp.addListener('appStateChange', ({ isActive }) => { if (isActive) refreshBars() })
    document.addEventListener('focusin', refreshBars)
    document.addEventListener('focusout', refreshBars)
    window.addEventListener('praxiano-background', pausePlayback)
    window.addEventListener('praxiano-library-changed', onLibraryChanged)
    return () => {
      mounted = false
      void active.then(listener => listener.remove()).catch(console.error)
      document.removeEventListener('focusin', refreshBars)
      document.removeEventListener('focusout', refreshBars)
      unsubscribe()
      void back.then(listener => listener.remove()).catch(console.error)
      window.removeEventListener('praxiano-background', pausePlayback)
      window.removeEventListener('praxiano-library-changed', onLibraryChanged)
    }
  }, [])
  return null
}

export function AndroidOctaveControls() {
  const octave = useStore(s => s.keyboardOctave)
  const size = useStore(s => s.keyboardSize)
  const shifting = useRangeCue(s => s.cue?.mode === 'auto' || s.cue?.mode === 'guided')
  if (shifting || !isPortableSize(size)) return null
  return (
    <span className="android-octave-controls">
      <button aria-label={t`Lower octave`} onClick={() => useStore.getState().setKeyboardOctave(octave - 1)}>Oct−</button>
      <button aria-label={t`Higher octave`} onClick={() => useStore.getState().setKeyboardOctave(octave + 1)}>Oct+</button>
    </span>
  )
}

function AndroidTransport() {
  const library = useStore(s => s.settingsPanelOpen)
  const closePanel = () => useStore.getState().setTrackPanelOpen(false)
  const browsing = useTraining(s => s.open)
  if (browsing) return null
  return (
    <PianoBar mobile={{
      leading: <>
        <PlayerMenu closePanel={closePanel} openMixer={() => {
          useStore.getState().setSettingsPanelOpen(false)
          useStore.getState().setTrackPanelOpen(true)
        }} />
        <button data-library-toggle data-hint={library ? t`Close library` : t`Open library`} aria-label={t`Library`} aria-expanded={library} onClick={toggleLibrary}><Library size={19} /><ToolbarLabel>{t`Library`}</ToolbarLabel></button>
      </>,
      onClosed: () => {
        closePanel()
        void setClientPref('androidLastSong', undefined).catch(console.error)
      },
    }} />
  )
}

function Orientation() {
  const orientation = useAndroidWindow(s => s.orientation)
  return <label className="visual-field">{t`Orientation`}
    <select value={orientation} onChange={event => setAndroidOrientation(event.target.value === 'landscape' ? 'landscape' : 'system')}>
      <option value="system">{t`Follow system`}</option>
      <option value="landscape">{t`Landscape`}</option>
    </select>
  </label>
}

function BluetoothMidi() {
  const [message, setMessage] = useState('')
  return <>
    <button type="button" onClick={() => {
      setMessage('')
      void withAndroidSystemBars(() => PraxianoMidi.showBluetoothPairing()).catch(error => setMessage(String(error?.message ?? error)))
    }}><Bluetooth size={18} /> {t`Bluetooth MIDI`}</button>
    {message && <div role="status">{message} <button onClick={() => setMessage('')}>{t`Dismiss`}</button></div>}
  </>
}

export const mobileSettings = { Orientation, BluetoothMidi }

export default memo(AndroidTransport)
