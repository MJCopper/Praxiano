import { SyncIndicator } from '../../sync/SyncPanel'
import { FreePlayButton } from '../../components/Workspace/FreePlayButton'
import { PianoMenu } from '../../components/Keyboard/KeyboardControls'
import {SongPosition} from '../../components/Workspace/SongPosition'
import {PlayerMenu} from '../../components/Workspace/PlayerMenu'
import { usePlayerView } from '../../components/Workspace/ViewPicker'
import { selectView } from '../../components/Workspace/playerViews'
import { goBack } from '../../components/Workspace/navigation'
import { useTraining } from '../../practice/training'
import { ToolbarLabel } from '../../components/Transport/ToolbarLabel'
import { BpmValue, LongPressArrow } from '../../components/Transport/TopBar'
import { PORTABLE_SIZES, STANDARD_SIZES, isPortableSize } from '../../utils/keyLayout'
import { setClientPref } from '../../utils/clientPrefs'
import { memo, useEffect, useState } from 'react'
import { App as AndroidApp } from '@capacitor/app'
import { Bluetooth, Library, Pause, Play, Repeat, SkipBack, Maximize, Minimize, ListMusic, ChevronUp, ChevronDown, Hourglass, Hand } from 'lucide-react'
import { t } from '../../utils/i18n'
import { stepDisplayedBpm, typedBpm } from '../../utils/bpmStep'
import { playbackEventAt } from '../../utils/midiParser'
import { usePlayback } from '../../hooks/usePlayback'
import { automaticLeftAvailable, toggleAutoLeft, leavePractice, usePractice } from '../../practice/practiceMode'
import { useStore } from '../../store'
import { PraxianoMidi } from './webMidi'
import PracticeStrip from '../../components/Practice/PracticeStrip'
import PracticeTopBar from '../../components/Practice/PracticeTopBar'
import { useWaiting } from '../../practice/listen'
import { endHold } from '../../practice/waiting'
import { reviewing } from '../../practice/reviewState'
import { togglePassage } from '../../practice/review'
import { cancelCountIn, isCountingIn } from '../../utils/countInRunner'
import { useSession } from '../../practice/session'
import { closeSession } from '../../components/Practice/SessionPanel'
import { useProgress } from '../../components/Practice/PracticeProgress'
import { applyAndroidOrientation, setAndroidFullscreen, setAndroidKeepScreenOn, setAndroidOrientation, syncAndroidBars, useAndroidWindow, withAndroidSystemBars } from './window'

export function AndroidLifecycle() {
  const { pause } = usePlayback()
  const fullscreen = useAndroidWindow(s => s.fullscreen)
  const orientation = useAndroidWindow(s => s.orientation)
  const practicing = usePractice(s => s.active)
  const playingOrCountingIn = useStore(s => !!s.midi && (s.playbackState === 'playing' || s.countIn !== null))
  const waitingForNote = useWaiting(s => s.holding)
  const keepScreenOn = playingOrCountingIn || (practicing && waitingForNote)
  useEffect(() => {
    let active = true
    const sync = () => { void setAndroidKeepScreenOn(keepScreenOn && active && !document.hidden).catch(console.error) }
    const listener = AndroidApp.addListener('appStateChange', ({ isActive }) => { active = isActive; sync() })
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => {
      document.removeEventListener('visibilitychange', sync)
      void listener.then(handle => handle.remove()).catch(console.error)
      if (keepScreenOn) void setAndroidKeepScreenOn(false).catch(console.error)
    }
  }, [keepScreenOn])
  useEffect(() => {
    document.documentElement.classList.toggle('android-immersive', fullscreen)
    window.dispatchEvent(new Event('praxiano-release-touch'))
    void syncAndroidBars().catch(console.error)
  }, [fullscreen])
  useEffect(() => {
    void applyAndroidOrientation(orientation === 'landscape').catch(console.error)
  }, [orientation])
  useEffect(() => {
    const pausePlayback = () => {
      if (useStore.getState().playbackState === 'playing') pause()
    }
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
      const dialog=document.querySelector<HTMLDialogElement>('dialog.ws-player-menu[open]')
      if(dialog)dialog.close()
      else if (state.settingsWindowOpen) state.closeSettingsWindow()
      else if (useProgress.getState().open || reviewing() || useSession.getState().cardOpen) closeSession()
      else if (useAndroidWindow.getState().panel) useAndroidWindow.setState({ panel: null })
      else if (state.settingsPanelOpen) state.setSettingsPanelOpen(false)
      else if (useTraining.getState().open) goBack()
      else if (useAndroidWindow.getState().fullscreen) setAndroidFullscreen(false)
      else if (usePractice.getState().active) leavePractice()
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
  }, [pause])
  return null
}

export function AndroidOctaveControls() {
  const octave = useStore(s => s.keyboardOctave)
  const size = useStore(s => s.keyboardSize)
  if (!isPortableSize(size)) return null
  return (
    <span className="android-octave-controls">
      <button aria-label={t`Lower octave`} onClick={() => useStore.getState().setKeyboardOctave(octave - 1)}>Oct−</button>
      <button aria-label={t`Higher octave`} onClick={() => useStore.getState().setKeyboardOctave(octave + 1)}>Oct+</button>
    </span>
  )
}

function AndroidTransport({ chordSlotRef }: { chordSlotRef: (node: HTMLDivElement | null) => void }) {
  const { play, pause } = usePlayback()
  const midi = useStore(s => s.midi)
  const playing = useStore(s => s.playbackState === 'playing')
  const library = useStore(s => s.settingsPanelOpen)
  const fullscreen = useAndroidWindow(s => s.fullscreen)
  const practicing = usePractice(s => s.active)
  const way = usePractice(s => s.way)
  const waitOn = usePractice(s => s.waitOn)
  const savedAutoLeft = useStore(s => s.practiceAutoLeftHand)
  const guidedHand = usePractice(p => p.guidedHand)
  const autoLeft = guidedHand === null ? savedAutoLeft : guidedHand === 'R'
  const canAutoLeft = useStore(s => automaticLeftAvailable(s.tracks))
  const waitEnabled = way === 'wait' || (way === 'practise' && waitOn)
  const { current, views } = usePlayerView()
  const nextView = current === 'roll' ? 'score' : 'roll'
  const { icon: ViewIcon, name: viewName } = views[nextView]
  const trial = usePractice(s => s.trial)
  const songReady = usePractice(s => s.songReady)
  const holding = useWaiting(s => s.holding)
  const togglePlayback = () => {
    if (isCountingIn()) { cancelCountIn(); return }
    if (practicing && holding) { endHold(false); return }
    if (practicing && reviewing()) { togglePassage(); return }
    if (playing) pause()
    else void play()
  }
  const closePanel = () => useAndroidWindow.setState({ panel: null })
  const toggleLibrary = () => {
    closePanel()
    useStore.getState().setSettingsPanelOpen(!library)
  }
  const toggleWait = () => usePractice.setState({
    way: 'practise',
    waitOn: !waitEnabled, lesson: null, guidedHand: null,
  })

  const browsing=useTraining(s=>s.open)
  if(browsing)return null
  return (
    <div className="android-transport">
      <div className="android-transport-actions">
        <PlayerMenu closePanel={closePanel} />
        <SyncIndicator compact />
        <button aria-label={t`Library`} aria-expanded={library} onClick={toggleLibrary}><Library size={19} /><ToolbarLabel>{t`Library`}</ToolbarLabel></button>
        <FreePlayButton onClosed={() => {
          closePanel()
          void setClientPref('androidLastSong', undefined).catch(console.error)
        }} />
        {midi && <button aria-label={playing || holding ? t`Pause` : t`Play`} disabled={!midi || (practicing && !songReady)} onClick={togglePlayback}>
          {playing || holding ? <Pause size={21} /> : <Play size={21} />}
          <ToolbarLabel>{playing || holding ? t`Pause` : t`Play`}</ToolbarLabel>
        </button>}
        {practicing ? (<>
          <button aria-label={t`Wait for next note`} aria-pressed={waitEnabled} disabled={!songReady}
            title={holding ? t`Waiting for the correct note or chord` : t`Wait for the correct note or chord`}
            onClick={toggleWait}><Hourglass size={19} /><ToolbarLabel>{t`Wait`}</ToolbarLabel></button>
          {waitEnabled && (
            <button aria-label={t`Auto left hand`} aria-pressed={autoLeft && canAutoLeft} disabled={!songReady || !canAutoLeft}
              title={canAutoLeft ? t`Praxiano plays the left hand with sustain` : t`Requires left- and right-hand practice parts`}
              onClick={toggleAutoLeft}><Hand size={19} /><ToolbarLabel>{t`Auto left`}</ToolbarLabel></button>
          )}
        </>) : null}
        {midi && !trial && (!practicing || songReady) && (
          <button aria-label={viewName} onClick={() => selectView(nextView)}>
            <ViewIcon size={19} /><ToolbarLabel>{viewName}</ToolbarLabel>
          </button>
        )}
        {!practicing && <><PianoMenu mobile /><div className="pf-chord" ref={chordSlotRef} /></>}
        <button aria-label={fullscreen ? t`Exit fullscreen` : t`Fullscreen`} data-android-fullscreen aria-pressed={fullscreen}
          onClick={() => { useStore.getState().setSettingsPanelOpen(false); setAndroidFullscreen(!fullscreen) }}>
          {fullscreen ? <Minimize size={19} /> : <Maximize size={19} />}
          <ToolbarLabel>{t`Fullscreen`}</ToolbarLabel>
        </button>
      </div>
      {midi && <SongPosition mobile key={midi.fileName} />}
    </div>
  )
}

export function AndroidControls() {
  const { seek } = usePlayback()
  const closePanel = () => useStore.getState().closeSettingsWindow()
  const midi = useStore(s => s.midi)
  const keyboardSize = useStore(s => s.keyboardSize)
  const bpm = useStore(s => s.bpm)
  const originalBpm = useStore(s => s.originalBpm)
  const fileBpm = useStore(s => playbackEventAt(
    (s.midi as { _tempoMap?: { bpm: number; time: number }[] } | null)?._tempoMap, s.currentTime,
  )?.bpm ?? (s.originalBpm || s.bpm))
  const displayedBpm = Math.round(fileBpm * (originalBpm > 0 ? bpm / originalBpm : 1))
  const stepTempo = (direction: 1 | -1) => {
    const state = useStore.getState()
    state.setBpm(stepDisplayedBpm(state.bpm, state.originalBpm, fileBpm, direction))
  }
  const loop = useStore(s => s.loopEnabled)
  const orientation = useAndroidWindow(s => s.orientation)
  const practicing = usePractice(s => s.active)
  const [message, setMessage] = useState('')
  return (
    <div className="android-settings-controls">
          {practicing ? <><PracticeTopBar mobileControls /><PracticeStrip mobileControls onStepStart={closePanel} /></> : (
            <div className="android-controls-grid">
              <button className="toolbar-icon-action" disabled={!midi} onClick={() => seek(0)}><SkipBack size={18} /><ToolbarLabel>{t`Start`}</ToolbarLabel></button>
              <div className="android-tempo-control">
                <div style={{ display: 'grid', gap: 1, color: 'var(--text-muted)' }}>
                  <ToolbarLabel>{t`BPM`}</ToolbarLabel>
                  <ToolbarLabel>{t`TEMPO`}</ToolbarLabel>
                </div>
                <BpmValue shown={midi ? String(displayedBpm) : '—'} changed={bpm !== originalBpm}
                  label={t`Tempo in BPM`} disabled={!midi} editOnClick onType={text => {
                    const next = typedBpm(text, originalBpm, fileBpm)
                    if (next !== null) useStore.getState().setBpm(next)
                  }} />
                <div className="toolbar-step-group">
                  <LongPressArrow title={t`BPM +1`} disabled={!midi || bpm >= 300}
                    onStep={() => stepTempo(1)}><ChevronUp size={10} /></LongPressArrow>
                  <LongPressArrow title={t`BPM -1`} disabled={!midi || bpm <= 20}
                    onStep={() => stepTempo(-1)}><ChevronDown size={10} /></LongPressArrow>
                </div>
              </div>
              <button className="toolbar-icon-action" aria-pressed={loop} disabled={!midi} onClick={() => useStore.getState().setLoop(!loop)}><Repeat size={18} /><ToolbarLabel>{t`Loop`}</ToolbarLabel></button>
              <button className="toolbar-icon-action" disabled={!midi} onClick={() => { closePanel(); useStore.getState().setSettingsPanelOpen(false); useAndroidWindow.setState({ panel: 'tracks' }) }}><ListMusic size={18} /><ToolbarLabel>{t`Tracks`}</ToolbarLabel></button>
            </div>
          )}
          <div className="android-controls-grid">
            <label>{t`Keyboard size`}<select value={keyboardSize} onChange={event => {
              const size = [...PORTABLE_SIZES, ...STANDARD_SIZES].find(size => size === Number(event.target.value))
              if (!size) return
              const keyboard = useStore.getState()
              if (isPortableSize(size)) keyboard.setPortableKeyboards(true)
              keyboard.setKeyboardSize(size)
              void setClientPref('androidKeyboardSize', String(size)).catch(console.error)
            }}>
              {[...PORTABLE_SIZES, ...STANDARD_SIZES].map(size => <option key={size} value={size}>{t`${size} keys`}</option>)}
            </select></label>
            <label>{t`Orientation`}<select value={orientation} onChange={event => setAndroidOrientation(event.target.value === 'landscape' ? 'landscape' : 'system')}>
              <option value="system">{t`Follow system`}</option>
              <option value="landscape">{t`Landscape`}</option>
            </select></label>
            <button onClick={() => {
              setMessage('')
              void withAndroidSystemBars(() => PraxianoMidi.showBluetoothPairing()).catch(error => setMessage(String(error?.message ?? error)))
            }}><Bluetooth size={18} /> {t`Bluetooth MIDI`}</button>
          </div>
      {message && <div className="android-player-message" role="status">{message}<button onClick={() => setMessage('')}>{t`Dismiss`}</button></div>}
    </div>
  )
}

export default memo(AndroidTransport)
