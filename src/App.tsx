import { ShortcutHelp } from './components/Workspace/ShortcutHelp'
import { useIdleControls } from './components/Workspace/useIdleControls'
import {PianoBar, DesktopControls} from './components/Workspace/PianoControls'
import {useRestoreLayout,usePianoLayout} from './components/Workspace/pianoLayout'
import {PlayerNavigation} from './components/Workspace/Shell'
import {visit,shortcut} from './components/Workspace/navigation'
import {ReferenceView} from './components/Workspace/ReferenceView'
import {RoutineTimer} from './components/Training/RoutineTimer'
import {PracticeFeedback} from "./components/Practice/PracticeFeedback"
import { useTraining } from './practice/training'
import {MicrophoneSession} from './components/Practice/Microphone'
import { SheetPanel,useSheet } from './components/Practice/SheetPanel'
import { libraryLoaded } from './utils/frameDiagnostics'
import { useLoadTrills } from './practice/trills'
import { useIndexLesson } from './components/Practice/LessonFilter'
import { installLessonCheckpoints } from './practice/checkpoints'
import { installTouchKeyboard } from './platform/android/touchKeyboard'
import { useComputerPianoInput } from './hooks/useComputerPiano'
import { useStoreReviewService } from './hooks/useStoreReview'
import { isAndroidApp, useCompactAndroidLayout } from './platform/android/runtime'
import { useEffect, useState, useCallback, useRef, type ComponentType } from 'react'
import TopBar, { useTitlebarOverlayInset } from './components/Transport/TopBar'
import PracticeTopBar from './components/Practice/PracticeTopBar'
import PracticeStrip from './components/Practice/PracticeStrip'
import ListenPanel from './components/Practice/ListenPanel'
import SessionPanel from './components/Practice/SessionPanel'
import PracticePickSong from './components/Practice/PracticePickSong'
import PracticeTrialCard from './components/Practice/PracticeTrialCard'
import FirstLessonNotice from './components/Practice/FirstLessonNotice'
import ScoreView from './components/Practice/ScoreView'
import './practice/listen'      // Praxiano listens in practice mode
import { useMovedSongs } from './hooks/useMovedSongs'
import './practice/practiceMovesSync'   // Hands apart and Octave in move the notes while practising
import './practice/waiting'     // the song waits for your notes
import './practice/session'     // every take kept, and how it went in words
import './practice/keyFingers'  // your fingering on the keyboard
import './practice/practiceLights'  // a lighted keyboard: the notes you play next
import './practice/devPlay'     // Dev Tools: playing without a keyboard
import { usePractice } from './practice/practiceMode'
import PianoRoll from './components/PianoRoll/PianoRoll'
import Keyboard from './components/Keyboard/Keyboard'
import KeyboardControls from './components/Keyboard/KeyboardControls'
import TrackPanel from './components/TrackPanel/TrackPanel'
import SettingsPanel from './components/SettingsPanel/SettingsPanel'
import { PlayerControlsContext } from './components/Settings/PlayerControls'
import SettingsWindow from './components/Settings/SettingsWindow'
import { useUpdateService } from './hooks/useUpdateCheck'
import { useSoundfontService } from './hooks/useSoundfonts'
import EmptyState from './components/EmptyState'
import { useStore, libraryRestored } from './store'
import SmallKeyboardSpace from './components/Keyboard/SmallKeyboardSpace'
import FloatingKeyboard from './components/Keyboard/FloatingKeyboard'
import ChordExplorer from './components/ChordExplorer'
import ScaleExplorer from './components/ScaleExplorer'
import LockedChordModal from './components/LockedChordModal'
import QueueEndCard from './components/QueueEndCard'
import Tour from './components/Onboarding/Tour'
import { registerQueueOpener, queueStep, type SongOpenResult } from './utils/queueControl'
import MidiEditor from './components/MidiEditor/MidiEditor'
import MixerConsole from './components/Mixer/MixerConsole'
import NoteEditorToolbar from './components/NoteEditor/NoteEditorToolbar'
import { ConfirmDialogHost } from './components/ConfirmDialog'
import Tooltip from './components/Tooltip'
import { confirmDialog, isConfirmOpen } from './utils/confirmController'
import { getCachePath } from './utils/foreignFormatImport'
import { beginSongOpen, isCurrentSongOpen, openSongFromPath } from './utils/songOpen'
import { useMidiFile } from './hooks/useMidiFile'
import { usePlayback, usePlaybackClock } from './hooks/usePlayback'
import { useAudioEngine } from './hooks/useAudioEngine'
import { useMetronome } from './hooks/useMetronome'
import { useChordSequence } from './hooks/useChordSequence'
import { useMidiInput, usesLiveScreenKeys } from './hooks/useMidiInput'
import { runNoteEditorRoundTripTest } from './utils/noteEditorRoundTripTest'
import { runHandAssignmentTest } from './utils/handAssignmentTest'
import { runHandMetadataTest } from './utils/handMetadataTest'
import { runChordVocabularyTest } from './utils/chordVocabularyTest'
import { runBeatGridTest } from './utils/beatGridTest'
import { runTrackChordRoleTest } from './utils/trackChordRoleTest'
import { runChordSequenceBuilderTest } from './utils/chordSequenceBuilderTest'
import { runMidiDiagnosticsTest } from './utils/midiDiagnosticsTest'
import { NES } from './utils/noteEditorState'
import { isTapCapturing, registerTap, cancelTap } from './utils/tapTempoSession'
import { isCountingIn, cancelCountIn } from './utils/countInRunner'
import { stepEvents } from './utils/stepThrough'
import { useCountIn } from './hooks/useCountIn'
import { HandGuide } from './components/Practice/HandGuide'
import { TrainingPanel } from './components/Training/Training'
import { CountInOverlay } from './components/CountInOverlay'
import { isExporting } from './audio/exportAudio'
import { KeyboardRangePrompt } from './components/KeyboardRangePrompt'
import './hooks/keyLightsOutput'  // the song's notes on lighted keyboards
import { isTextEntry } from './utils/keyTarget'
import { t } from './utils/i18n'
import { clientPref, setClientPref } from './utils/clientPrefs'
import { confirmSongAway, willWarnAboutChanges } from './utils/unsavedPrompt'

export interface MobileUi {
  Controls: ComponentType
  Transport: ComponentType<{ chordSlotRef: (node: HTMLDivElement | null) => void }>
  Library: ComponentType
  Tracks: ComponentType
  OctaveControls: ComponentType
  Lifecycle: ComponentType
}

export default function App({ mobile }: { mobile?: MobileUi }) {
  const indexedFiles=useStore(s=>s.libraryFiles.length)
  useEffect(()=>{if(indexedFiles) libraryLoaded()},[indexedFiles])
  useEffect(installLessonCheckpoints, [])
  useStoreReviewService()
  useIndexLesson()
  useLoadTrills()
  // ── Update status + sound-set progress: one listener each for the app's
  // whole life (their off* calls remove every listener on the channel), so
  // they live here, not in the drawer — it unmounts in presentation mode. ──
  useUpdateService()
  useSoundfontService()
  useMovedSongs()   // tags, queue and stars follow songs moved outside Praxiano
  const midi = useStore((s) => s.midi)
  const keyboardMode = useStore(s => mobile ? 'docked' : s.keyboardMode)
  const appTheme = useStore((s) => s.appTheme)
  const presentationMode = useStore((s) => s.presentationMode)
  const practicing = usePractice((s) => s.active)
  const compactMobile = useCompactAndroidLayout()
  const sheet=useSheet()
  const trainingOpen=useTraining(s=>s.open)
  const playerBody = useRef<HTMLDivElement>(null)
  const captionInset = useTitlebarOverlayInset()
  const noteEditorActive = useStore((s) => s.noteEditorActive)
  useRestoreLayout()
  const advanced = usePianoLayout(s=>s.advanced)
  const focus = usePianoLayout(s=>s.focus)
  const tour = useStore(s=>!!s.tourActive)
  const compactBar = !mobile && !advanced && !presentationMode && !noteEditorActive && !tour
  const [chordSlot, setChordSlot] = useState<HTMLDivElement | null>(null)
  const [shortcutHelp, setShortcutHelp] = useState(false)
  const panelOpen = useStore(s => s.settingsWindowOpen || s.settingsPanelOpen || s.trackPanelOpen || s.mixerOpen)
  const idle = useIdleControls((compactBar || !!mobile) && !trainingOpen && !panelOpen && !tour && !noteEditorActive && !presentationMode && !focus)
  const minimal = compactBar && focus && !trainingOpen
  const pdf=!noteEditorActive && sheet.open && !!midi && !trainingOpen
  const divided=pdf && sheet.split && !compactMobile
  const view=usePractice(s=>s.view)
  const reference=midi&&!noteEditorActive&&!pdf&&!trainingOpen&&(view==='keyboard'||view==='letters'||view==='video') ? view : null
  const scoreView = usePractice((s) => !!midi && !noteEditorActive && (s.view === 'score' || (compactMobile && s.view === 'split')) && !s.trial && !pdf && !trainingOpen)
  // Split: the score above, the piano roll below it (by the keyboard), half and half
  const splitView = usePractice((s) => !!midi && !noteEditorActive && s.view === 'split' && !compactMobile && !s.trial && !pdf && !trainingOpen)
  const { openFile } = useMidiFile()
  usePlaybackClock()
  const { play, pause, stop } = usePlayback()
  useAudioEngine()
  useMidiInput()
  useComputerPianoInput()
  useEffect(() => {
    if (isAndroidApp) return
    const dispose = installTouchKeyboard(() => usesLiveScreenKeys(usePractice.getState().active))
    const unsubscribe = usePractice.subscribe((state, previous) => {
      if (previous.active && !state.active) window.dispatchEvent(new Event('praxiano-release-touch'))
    })
    return () => { unsubscribe(); dispose() }
  }, [])
  useMetronome()
  useCountIn()
  useChordSequence()

  // ── Mixer Console — Ctrl+Shift+M toggles open; also wired to the Console drawer icon ──

  // ── Drag-and-drop state ───────────────────────────────────────────────────
  const [isDragOver, setIsDragOver] = useState(false)
  const [dropError, setDropError]   = useState<string | null>(null)
  const dropErrorTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ── Presentation Mode header hover reveal ─────────────────────────────────
  const [headerVisible, setHeaderVisible] = useState(false)
  const hideHeaderTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ── Show a timed error message, clearing any previous timer ──────────────
  const showDropError = useCallback((msg: string) => {
    if (dropErrorTimer.current) clearTimeout(dropErrorTimer.current)
    setDropError(msg)
    dropErrorTimer.current = setTimeout(() => setDropError(null), 2500)
  }, [])

  // ── App zoom hint — "Zoom 125%", shown briefly whenever the level changes,
  // from either the Ctrl +/-/0 shortcuts (main process, before-input-event)
  // or the Settings → Appearance control. Both funnel through the same
  // main-process zoom:changed push, so this is the one place that reacts to
  // either source. Same transient-toast shape as the drop-error message
  // above, just a shorter 1s window since this is informational, not
  // something the user needs to read and act on. ───────────────────────────
  const [zoomHint, setZoomHint] = useState<string | null>(null)
  const zoomHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    const onZoomChanged = ({ percent, capped }: { percent: number; capped: boolean }) => {
      if (zoomHintTimer.current) clearTimeout(zoomHintTimer.current)
      setZoomHint(capped ? t`Zoom ${percent}% (max)` : t`Zoom ${percent}%`)
      zoomHintTimer.current = setTimeout(() => setZoomHint(null), 1000)
    }
    window.electronAPI.onZoomChanged(onZoomChanged)
    return () => window.electronAPI.offZoomChanged(onZoomChanged)
  }, [])

  const loadFileIntoPlayer = useCallback((path: string, request?: number) =>
    openSongFromPath(path, error => showDropError(error instanceof Error ? error.message : t`Could not open this file.`), request),
  [showDropError])

  // ── Load a dropped file by its real OS path ───────────────────────────────
  // Copy external files into the library before opening through the shared loader.
  const loadDroppedFilePath = useCallback(async (filePath: string) => {
    const request = beginSongOpen()
    const libraryFolder = useStore.getState().libraryFolder

    if (!libraryFolder) {
      // No library configured — load directly from wherever the file lives
      await loadFileIntoPlayer(filePath, request)
      return
    }

    const normLib  = libraryFolder.replace(/\\/g, '/').replace(/\/$/, '').toLowerCase()
    const normFile = filePath.replace(/\\/g, '/').toLowerCase()
    const isInside = normFile.startsWith(normLib + '/')

    if (isInside) {
      await loadFileIntoPlayer(filePath, request)
      return
    }

    // File is outside the library — copy in, rescan, then load the copy
    try {
      const destPath = await window.electronAPI.copyMidiToLibrary(filePath, libraryFolder)
      const files    = await window.electronAPI.scanMidiFolder(libraryFolder)
      if (!isCurrentSongOpen(request)) return
      const state = useStore.getState()
      if (state.libraryFolder === libraryFolder) state.setLibraryFiles(files)
      await loadFileIntoPlayer(destPath, request)
    } catch (err) {
      if (!isCurrentSongOpen(request)) return
      console.error('[Praxiano] copyMidiToLibrary failed:', err)
      showDropError(t`Could not copy file into library.`)
    }
  }, [showDropError, loadFileIntoPlayer])

  // ── Open with Praxiano: a song double-clicked in the system ──────────────────
  // Opens where it lives, or, with "Add to Library on double click" on, is
  // copied into the Library first exactly as a dropped file is. The double
  // click was the choice, so no "replace the open file?" question; the unsaved
  // changes warning still comes first. A song from launch waits until the
  // saved Library is back, so it opens with the same settings as any other.
  // ── Practice queue: how a queued song is opened (the usual way, so the unsaved
  // changes warning still comes first) and started; used by ↓ / ↑, the queue's
  // buttons and the end-of-song card (utils/queueControl.ts) ──
  const queueOpenRef = useRef<(path: string, autoplay: boolean) => Promise<SongOpenResult>>(async () => 'failed')
  queueOpenRef.current = async (path: string, autoplay: boolean) => {
    const request = beginSongOpen()
    const result = await loadFileIntoPlayer(path, request)
    const opened = useStore.getState().midi
    if (result === 'opened' && autoplay && opened) setTimeout(() => {
      const state = useStore.getState()
      if (isCurrentSongOpen(request) && state.midi === opened && state.playbackState === 'stopped' && !state.countIn) void play()
    }, 350)
    return result
  }
  useEffect(() => {
    registerQueueOpener((path, autoplay) => queueOpenRef.current(path, autoplay))
    return () => registerQueueOpener(null)
  }, [])
  const replaySong = useCallback(() => {
    const { midi } = useStore.getState()
    if (!midi) return
    stop()
    setTimeout(() => {
      const state = useStore.getState()
      if (state.midi === midi && state.playbackState === 'stopped' && !state.countIn) void play()
    }, 150)
  }, [stop, play])

  const openWithRef = useRef<(filePath: string) => void>(() => {})
  openWithRef.current = (filePath: string) => {
    if (useStore.getState().openWithAddsToLibrary) { void loadDroppedFilePath(filePath); return }
    void loadFileIntoPlayer(filePath).then(result => {
      if (result === 'failed') showDropError(t`Could not open this file.`)
    }).catch(() => showDropError(t`Could not open this file.`))
  }
  useEffect(() => {
    const api = window.electronAPI
    if (!api?.takeOpenWithFile) return
    let mounted = true
    const startupRequest = beginSongOpen()
    api.onOpenWithFile(filePath => { if (mounted) openWithRef.current(filePath) })
    void libraryRestored.then(async () => {
      if (!mounted) return
      const filePath = await api.takeOpenWithFile()
      if (!mounted || !isCurrentSongOpen(startupRequest)) return
      if (filePath) {
        openWithRef.current(filePath)
      } else if (isAndroidApp && !useStore.getState().midi) {
        const lastSong = clientPref('androidLastSong')
        if (lastSong && await openSongFromPath(lastSong) === 'failed' && clientPref('androidLastSong') === lastSong) {
          await setClientPref('androidLastSong', undefined)
        }
      }
      const s=useStore.getState()
      if(mounted&&!filePath&&!s.midi&&s.libraryFiles.length&&!s.settingsWindowOpen&&!s.noteEditorActive&&!useTraining.getState().open&&!usePractice.getState().active&&isCurrentSongOpen(startupRequest)){
        visit('today','',true)
      }
    }).catch(console.error)
    return () => { mounted = false }
  }, [])

  // ── Validate that a DataTransfer item is a supported file format ─────────────
  function isSupportedFile(file: File): boolean {
    return /\.(mid|midi|kar|musicxml|xml|mxl|gp|gp3|gp4|gp5|gpx|cap)$/i.test(file.name)
  }

  // ── dragover: prevent browser default navigation + show highlight ─────────
  // OS file drags trigger the import overlay. Internal drags (TrackPanel/
  // Console/Library row reorders — no 'Files' type) still get preventDefault
  // here so the cursor stays a plain 'move' whenever the pointer crosses a
  // gap between row-level drop targets — without it, Chromium falls back to
  // the native no-drop icon in every such gap, which reads as a blinking
  // red circle during any internal drag.
  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) { e.preventDefault(); return }
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(true)
  }, [])

  // ── dragleave: only clear highlight when leaving the container entirely ────
  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return
    if (e.currentTarget.contains(e.relatedTarget as Node)) return
    setIsDragOver(false)
  }, [])

  // ── drop: validate, then load or confirm ─────────────────────────────────
  const handleDrop = useCallback(async (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(false)

    const file = e.dataTransfer.files[0]
    if (!file) return

    if (!isSupportedFile(file)) {
      showDropError(t`Unsupported file type. Praxiano accepts .mid, .musicxml, .mxl, .gp/.gp5, .cap, and .kar files.`)
      return
    }

    const filePath = window.electronAPI.getPathForFile(file)

    if (useStore.getState().midi !== null && !willWarnAboutChanges()) {
      // A file is already loaded — ask before replacing. With unsaved changes the
      // warning about them is the one question, asked as the song loads
      const fileName = filePath.replace(/\\/g, '/').split('/').pop() ?? filePath
      const label    = fileName.length > 40 ? fileName.slice(0, 37) + '…' : fileName
      const choice   = await confirmDialog({
        message: t`Load "${label}"? This will replace the currently open file.`,
        buttons: [t`Load File`, t`Cancel`],
      })
      if (choice === 0) await loadDroppedFilePath(filePath)
    } else {
      await loadDroppedFilePath(filePath)
    }
  }, [loadDroppedFilePath, showDropError])


  // ── Dev-only: expose Phase 0 round-trip test on window ───────────────────
  useEffect(() => {
    if (import.meta.env.DEV) {
      (window as any).__praxianoNoteEditorRoundTripTest = runNoteEditorRoundTripTest
      ;(window as any).__praxianoHandAssignmentTest = runHandAssignmentTest
      ;(window as any).__praxianoHandMetadataTest = runHandMetadataTest
      ;(window as any).__praxianoChordVocabularyTest = runChordVocabularyTest
      ;(window as any).__praxianoBeatGridTest = runBeatGridTest
      ;(window as any).__praxianoTrackChordRoleTest = runTrackChordRoleTest
      ;(window as any).__praxianoChordSequenceBuilderTest = runChordSequenceBuilderTest
      ;(window as any).__praxianoMidiDiagnosticsTest = runMidiDiagnosticsTest
    }
  }, [])

  // ── Resolve all pending state before closing — single authoritative handler ─
  // main.ts sends app:save-before-close on every close attempt; this handler
  // runs each check in sequence via confirmDialog() and only calls confirmClose()
  // when everything is resolved. Returning without calling confirmClose() leaves
  // the app open (user cancelled one of the dialogs).
  useEffect(() => {
    const handler = async () => {
      // 1. Every change to the song, in one window (the save badge's list)
      if (!(await confirmSongAway(t`Save your changes before Praxiano closes?`, t`Close Without Saving`, t`Save All & Close`))) return

      // 2. Pending imported file (MusicXML/GP converted but not yet saved as .mid)
      const pending = useStore.getState().pendingImportedFile
      if (pending) {
        const libraryFolder = (useStore.getState() as any).libraryFolder as string | null ?? null
        const cachePath = getCachePath(pending.sourcePath, libraryFolder)
        const choice = await confirmDialog({
          message: t`Save imported file "${pending.fileName}" as a MIDI file?`,
          detail: t`The original file is never modified.`,
          buttons: [t`Save as MID`, t`Don't Save`, t`Cancel`],
        })
        if (choice === 2) return  // Cancel — leave app open
        if (choice === 0) {
          await (window.electronAPI as any).writeCachedImport(cachePath, pending.midiBase64)
        }
        useStore.getState().setPendingImportedFile(null)
      }

      // Nothing left pending — tell main process it is safe to close
      window.electronAPI.confirmClose()
    }
    window.electronAPI.onSaveBeforeClose(handler)
    return () => window.electronAPI.offSaveBeforeClose()
  }, [])

  // ── Presentation Mode side effects — OS fullscreen + Note Editor teardown ──
  useEffect(() => {
    window.electronAPI.setFullScreen(presentationMode)
    if (presentationMode) {
      setHeaderVisible(false)
      useStore.getState().setNoteEditorActive(false)
    }
  }, [presentationMode])

  // ── Unsolo edit track when Note Editor exits ─────────────────────────────
  useEffect(() => {
    let prev = useStore.getState().noteEditorActive
    return useStore.subscribe((s) => {
      if (!s.noteEditorActive && prev) useStore.getState().unsoloTrackForEdit()
      prev = s.noteEditorActive
    })
  }, [])

  // ── Enter Presentation Mode with NES dirty-check guard ───────────────────
  // If Note Editor has unsaved changes, prompts Save/Discard/Cancel before
  // entering. Mirrors the pattern in SettingsPanel.handleLoadFile.
  const enterPresentationMode = useCallback(async () => {
    const { noteEditorActive } = useStore.getState()
    if (noteEditorActive && NES.dirty) {
      const choice = await confirmDialog({
        title: t`Unsaved Changes`,
        message: t`Save note editor changes before entering Presentation Mode?`,
        detail: t`Your edits will be preserved in the file.`,
        buttons: [t`Save`, t`Discard`, t`Cancel`],
      })
      if (choice === 2) return
      if (choice === 0) {
        const ok = await NES.onSaveRequest?.()
        if (!ok) return
      }
      NES.dirty = false
    }
    useStore.getState().setPresentationMode(true)
  }, [])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl + , opens/closes Settings from anywhere — even while typing in its search box
      if (e.ctrlKey && e.key === ',') {
        e.preventDefault()
        const s = useStore.getState()
        if (s.settingsWindowOpen) s.closeSettingsWindow(); else s.openSettingsWindow()
        return
      }
      if (isTextEntry(e.target)) return
      // A popup is asking something: the song stays out of it. Space would also press
      // its focused button, and it should take a deliberate click or Enter
      if (isConfirmOpen()) { if (e.key === ' ') e.preventDefault(); return }
      // Settings window open: only Esc (it closes itself) and Ctrl + , get through
      if (useStore.getState().settingsWindowOpen && e.key !== 'Escape' && !(e.ctrlKey && e.key === ',')) return
      if(e.defaultPrevented || document.querySelector('dialog[open]'))return
      if (!isAndroidApp && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey &&
          /^F[1-8]$/.test(e.key) && !useStore.getState().noteEditorActive && !isExporting() && !useStore.getState().tourActive) {
        e.preventDefault()
        if (e.repeat) return
        if (e.key === 'F1') setShortcutHelp(true)
        else if (e.key === 'F8') useStore.getState().openSettingsWindow()
        else {
          const page = shortcut(e.key.slice(1))
          if (page) visit(page)
        }
        return
      }
      const destination=e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&shortcut(e.key)
      if(destination&&!useStore.getState().noteEditorActive&&!isExporting()){
        e.preventDefault()
        visit(destination)
        return
      }
      if(useTraining.getState().open)return
      const { playbackState } = useStore.getState()
      switch (e.key) {
        case 'F11':
          if (isAndroidApp) break
          e.preventDefault()
          if (useStore.getState().presentationMode) useStore.getState().setPresentationMode(false)
          else enterPresentationMode()
          break
        case ' ':
          if (e.target instanceof Element && e.target.closest('button, a[href], [role=button], [role=slider]')) return
          e.preventDefault()
          // During a Tap Tempo session Space is a tap, not play/pause
          if (isTapCapturing()) { if (!e.repeat) registerTap(); break }
          // Space during a count-in stops it (nothing plays)
          if (isCountingIn()) { cancelCountIn(); break }
          // An export pauses the song and keeps it paused until it finishes
          if (isExporting()) break
          // An Explorer that paused the song keeps Space for itself
          if ((useStore.getState().chordExplorerOpen || useStore.getState().scaleExplorerOpen) && useStore.getState().explorerPausesPlayback) break
          if (playbackState === 'playing') pause()
          else play()
          break
        case 'ArrowRight':
        case 'ArrowLeft': {
          // → / ← step to the next / previous played event (Shift: a bar).
          // A focused fader or knob uses the arrows itself (and has already
          // handled this press), so leave those alone.
          if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) break
          if ((e.target as HTMLElement | null)?.closest?.('[role="slider"], input[type="range"], select, [contenteditable="true"]')) break
          const s = useStore.getState()
          if (!s.stepThroughEnabled || !s.midi || s.chordExplorerOpen || s.scaleExplorerOpen || s.lockedChordModalOpen || s.tapSession || isCountingIn()) break
          e.preventDefault()
          stepEvents(e.key === 'ArrowRight' ? 1 : -1, e.shiftKey)
          break
        }
        case 'ArrowDown':
        case 'ArrowUp': {
          // Alt + ↓ / ↑ go to the next / previous song in the practice queue (Option on a
          // Mac). With Alt, so plain arrows keep scrolling a list you've clicked into. A
          // focused fader or knob uses the arrows itself, so leave those alone.
          if (!e.altKey || e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey) break
          if ((e.target as HTMLElement | null)?.closest?.('[role="slider"], input[type="range"], select, [contenteditable="true"]')) break
          const s = useStore.getState()
          if (s.chordExplorerOpen || s.scaleExplorerOpen || s.lockedChordModalOpen || s.tapSession || isCountingIn()) break
          if (queueStep(e.key === 'ArrowDown' ? 1 : -1)) e.preventDefault()
          break
        }
        case 'Escape':
          // The Settings window closes itself on Escape — never stop the song
          if (useStore.getState().settingsWindowOpen) break
          if (isCountingIn()) { cancelCountIn(); break }
          if (useStore.getState().tapSession) { cancelTap(); break }
          if (useStore.getState().presentationMode) { useStore.getState().setPresentationMode(false); break }
          // Chord Explorer, Scale Explorer, and the Locked Chord modal all have
          // their own Escape handler (closes the panel without stopping
          // playback) — none of them call stopPropagation, and this listener
          // (registered at app mount) fires before theirs, so skip stop() here
          // while any is open or it would fire in addition to the close.
          if (useStore.getState().chordExplorerOpen || useStore.getState().scaleExplorerOpen || useStore.getState().lockedChordModalOpen) break
          stop()
          break
        case 'o':
        case 'O':
          if (e.ctrlKey) { e.preventDefault(); openFile() }
          break
        case 'm':
        case 'M':
          if (e.ctrlKey && e.shiftKey) {
            e.preventDefault()
            const s = useStore.getState()
            s.setMixerOpen(!s.mixerOpen)
          }
          break
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [play, pause, stop, openFile, enterPresentationMode])

  // ── Global: a slider lets go of focus when the mouse does ───────────────
  // Otherwise it keeps the keyboard after a drag, and lights up its amber ring
  // at the next key press. A click event can't do this: a drag released off the
  // slider sends its click elsewhere. Reaching a slider with Tab keeps focus.
  useEffect(() => {
    const handleMouseUp = () => {
      const el = document.activeElement
      if (el instanceof HTMLInputElement && el.type === 'range') el.blur()
    }
    document.addEventListener('mouseup', handleMouseUp, true)
    return () => document.removeEventListener('mouseup', handleMouseUp, true)
  }, [])

  // ── Global: blur non-text controls after a real mouse click ─────────────
  // `:focus-visible` (index.css) is spec-correct, not buggy — but it isn't
  // "did THIS keypress activate THIS element," it's "is the page's input
  // modality currently keyboard AND does this element currently have
  // focus." A mouse click leaves a button focused (normal browser
  // behavior); the very next keypress ANYWHERE — including Space for
  // play/pause, which is a global shortcut here and doesn't even depend on
  // focus — flips that modality flag and the stale-focused button suddenly
  // shows its ring, for a keypress that had nothing to do with it. Blurring
  // right after a genuine mouse click removes the stale focus so there's
  // nothing left for a later keypress to light up.
  // `event.detail === 0` is what distinguishes a real pointer click from a
  // synthetic 'click' the browser fires when Enter/Space activates a
  // focused element via the keyboard — that case is skipped so real
  // keyboard activation keeps its ring exactly as intended. Text-entry
  // elements are excluded since clicking into an input must keep it
  // focused to type. ─────────────────────────────────────────────────────
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (e.detail === 0) return
      const el = e.target
      // Element, not HTMLElement — most of this app's buttons render an SVG
      // icon as their visible content, and a click's real target is often
      // that <svg>/<path>, not the <button> itself. SVGElement is NOT an
      // HTMLElement (separate DOM interfaces), so the HTMLElement check
      // silently rejected every icon-button click before ever reaching
      // .closest() — confirmed live via a real CDP-dispatched click on the
      // Play button, which stayed focused because of exactly this. .closest()
      // itself works fine starting from an SVG element in any current browser.
      if (!(el instanceof Element)) return
      const focusable = el.closest<HTMLElement>('button, a[href], [role="button"], [tabindex]')
      if (!focusable) return
      if (focusable.matches('input, textarea, select') || focusable.isContentEditable) return
      focusable.blur()
    }
    document.addEventListener('click', handleClick, true)
    return () => document.removeEventListener('click', handleClick, true)
  }, [])

  return (
    <div data-idle-player={idle || undefined} className={(appTheme === 'warm' ? 'theme-warm ' : '') + (isAndroidApp ? 'android-app' : '')} style={{ width: '100vw', height: '100vh', background: appTheme === 'warm' ? 'var(--bg-warm)' : 'var(--bg-modal-header)', overflow: 'hidden', display: 'flex', flexDirection: 'column', fontFamily: 'var(--font-ui)' }}>

      {/* ── Presentation Mode: TopBar slides in from top on hover ─────────────
          In normal mode TopBar is in-flow; in PM it becomes a fixed overlay. ── */}

      {shortcutHelp && <ShortcutHelp close={() => setShortcutHelp(false)} />}
      {mobile && <mobile.Lifecycle />}
      {!presentationMode && !minimal && !noteEditorActive && (
        <PlayerNavigation body={playerBody} captionInset={mobile ? 0 : captionInset} />
      )}
      {(mobile || compactBar) && practicing && <><PracticePickSong mobile /><ListenPanel /><SessionPanel /><PracticeTrialCard /></>}
      <FirstLessonNotice />
      {advanced && !mobile && !presentationMode && !noteEditorActive && !trainingOpen && <button className="pf-compact" onClick={()=>usePianoLayout.setState({advanced:false})}>{t`Compact toolbar`}</button>}
      {mobile ? <mobile.Transport chordSlotRef={setChordSlot} /> : compactBar ? <PianoBar chordSlotRef={setChordSlot} /> : practicing ? (
        // Practice transport shares the desktop Library, Piano Roll and Tracks.
        <><PracticeTopBar /><PracticePickSong /><ListenPanel /><SessionPanel /><PracticeTrialCard /></>
      ) : presentationMode ? (
        <>
          {/* Hover zone — 8px strip at top edge that reveals the header ────── */}
          <div
            style={{
              position: 'fixed', top: 0, left: 0, right: 0, height: 8,
              zIndex: 10001,
              pointerEvents: headerVisible ? 'none' : 'auto',
            }}
            onMouseEnter={() => {
              if (hideHeaderTimerRef.current) clearTimeout(hideHeaderTimerRef.current)
              setHeaderVisible(true)
            }}
          />
          {/* Sliding TopBar wrapper — translates up when hidden ────────────── */}
          <div
            style={{
              position: 'fixed', top: 0, left: 0, right: 0, zIndex: 10000,
              transform: headerVisible ? 'translateY(0)' : 'translateY(-100%)',
              transition: 'transform 0.25s ease',
            }}
            onMouseEnter={() => {
              if (hideHeaderTimerRef.current) clearTimeout(hideHeaderTimerRef.current)
            }}
            onMouseLeave={() => {
              if (hideHeaderTimerRef.current) clearTimeout(hideHeaderTimerRef.current)
              hideHeaderTimerRef.current = setTimeout(() => setHeaderVisible(false), 400)
            }}
          >
            <TopBar />
            <div style={{ height: 1, background: 'var(--state-hover-bg)' }} />
          </div>
        </>
      ) : (
        <>
          <TopBar />
          {/* ── Full-width separator — sibling to TopBar so it renders below the ─
              Electron native title-bar chrome and spans all columns reliably ── */}
          <div style={{ height: 1, background: 'var(--state-hover-bg)', flexShrink: 0 }} />
        </>
      )}

      <RoutineTimer/>
      {/* ── Drop zone — spans the full area below TopBar including both drawers ── */}
      <div
        ref={playerBody}
        className={mobile ? 'android-player-body' : undefined}
        style={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden', position: 'relative' }}
        onDragEnter={handleDragOver}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {!presentationMode && !minimal && (mobile ? <mobile.Library /> : <SettingsPanel />)}
        <div data-mobile-view={mobile ? (scoreView ? 'score' : splitView ? 'split' : 'roll') : undefined} style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, overflow: 'hidden', position: 'relative' }}>
          {/* (always in this place, so the piano roll below never starts again when the view changes) */}
          <div className="ws-playfield">
          <MicrophoneSession/>
          {practicing && <PracticeFeedback pdf={!!pdf}/>}
          {pdf && <div style={{flex:divided?'0 0 '+sheet.height+'%':1,minHeight:0,overflow:'hidden'}}><SheetPanel/></div>}
          {midi && splitView ? <div data-score-area style={{ flex: 1, minHeight: 0, position: 'relative' }}><ScoreView playback={!practicing} /></div> : null}
          <div data-piano-roll-area style={{ flex: pdf&&!divided?0:1, minHeight: 0, position: 'relative', paddingTop: pdf&&!divided?0:6 }}>
            <PianoRoll effectsOnly={!midi || !!reference || scoreView || (pdf&&!divided)} />
            {!midi && !trainingOpen && !practicing && <EmptyState mobile={!!mobile} />}
            {midi && scoreView && <ScoreView playback={!practicing} />}
            {reference&&<ReferenceView view={reference}/>}
            <CountInOverlay />
            {practicing && !scoreView && <HandGuide />}
            <TrainingPanel />
          </div>
          {keyboardMode === 'floating' && <SmallKeyboardSpace />}
          <div data-training-dock className={mobile ? 'android-keyboard-dock' : undefined} style={mobile ? undefined : { display: 'contents' }}>
            {practicing && !mobile && !compactBar && <PracticeStrip />}
            {mobile && <mobile.OctaveControls />}
            {keyboardMode === 'docked' && <Keyboard chordSlot={compactBar || mobile ? chordSlot : null} />}
            {keyboardMode === 'docked' && !practicing && !mobile && !compactBar && <KeyboardControls />}
          </div>
          </div>
        </div>
        {!minimal && !presentationMode && (mobile ? !practicing && <mobile.Tracks /> : <TrackPanel />)}

        {/* ── Drag-over highlight overlay — pointer-events none so it doesn't ─
            block any child interaction; visible only while dragging ── */}
        {isDragOver && (
          <div style={{
            position: 'absolute', inset: 0,
            border: '2px solid var(--text-amber)',
            borderRadius: 4,
            background: 'var(--accent-amber-tint-bg)',
            pointerEvents: 'none',
            zIndex: 9000,
          }} />
        )}
      </div>

      {keyboardMode === 'floating' && <FloatingKeyboard />}
      <PlayerControlsContext.Provider value={mobile?.Controls ?? DesktopControls}>
        <SettingsWindow />
      </PlayerControlsContext.Provider>
      <ChordExplorer />
      <ScaleExplorer />
      <LockedChordModal />
      <QueueEndCard replay={replaySong} />
      {!isAndroidApp && <Tour />}

      {/* ── Drop error toast — briefly shown for invalid file types. Click-to-
          dismiss alongside the 2.5s auto-clear timeout — if the user's eyes
          were on the file they dropped rather than this bottom-center toast,
          the explanation could otherwise vanish before it's read. ────────── */}
      {dropError && (
        <Tooltip title={t`Dismiss`} description={t`Click anywhere on this message to close it.`}>
        <div
          role="alert"
          onClick={() => {
            if (dropErrorTimer.current) clearTimeout(dropErrorTimer.current)
            setDropError(null)
          }}
          style={{
            position: 'fixed', bottom: 32, left: '50%', transform: 'translateX(-50%)',
            background: 'var(--bg-panel2)', border: '1px solid var(--drag-handle-dot)',
            borderRadius: 6, padding: '8px 18px',
            color: 'var(--text-default)', fontSize: 'var(--text-sm)',
            cursor: 'pointer', zIndex: 9900,
            boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
          }}>
          {dropError}
        </div>
        </Tooltip>
      )}

      {/* ── Zoom level hint — briefly shown on Ctrl +/-/0 or the Settings →
          Appearance control, no click-to-dismiss (it clears itself quickly
          and carries nothing worth pausing to read/dismiss). ─────────────── */}
      {zoomHint && (
        <div
          role="status"
          style={{
            position: 'fixed', bottom: 32, left: '50%', transform: 'translateX(-50%)',
            background: 'var(--bg-panel2)', border: '1px solid var(--drag-handle-dot)',
            borderRadius: 6, padding: '8px 18px',
            color: 'var(--text-default)', fontSize: 'var(--text-sm)',
            pointerEvents: 'none', zIndex: 9900,
            boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
          }}>
          {zoomHint}
        </div>
      )}

      <KeyboardRangePrompt />

      {/* ── Mixer Console — floating modal, toggled via Ctrl+Shift+M or Console drawer icon ── */}
      {!isAndroidApp && <MixerConsole />}

      {/* ── MIDI Playback Editor — floating modal, opened via Track Panel pencil icon ── */}
      {!isAndroidApp && <MidiEditor />}

      {/* ── Note Editor Toolbar — floating draggable toolbar, toggled via pencil icon or Ctrl+Shift+N.
          Mounted only while active (not always-rendered with its own internal early return) — its
          Snap/Quantize/Note-names/Reassign-hands/Tool display state is all local useState seeded
          once from the NES module singleton, and NES.reset() (called on every close) mutates that
          singleton but has no way to push the change into an already-mounted component's state.
          Keeping the component always-mounted meant every one of those toggles silently kept
          whatever it displayed last across a close/reopen — most visibly Reassign Hands: NES.reset()
          correctly zeroed the real NES.reassignHandsMode, but the toolbar kept showing the OLD
          (stale) amber "on" state, so the very next click computed its `next` value off the real
          (already-false) NES value instead of the display's (stale-true) one — silently reading as
          unresponsive on that first click, and meanwhile every reassign-mode code path elsewhere
          (PianoRoll's context menu, hand-coloring) was correctly reading the real off value, so LH/
          RH options never appeared even though the icon looked on. Forcing a real unmount/remount
          on every open makes every local useState re-seed fresh from NES, which is what every
          consumer already assumed. ── */}
      {!isAndroidApp && noteEditorActive && <NoteEditorToolbar />}
      {/* Edit the lesson: Save / Cancel with the song's tempo and key (practice/lessonEdit.ts) */}

      {/* ── Confirm Dialog — themed replace for all native confirm/messageBox popups ── */}
      <ConfirmDialogHost />

    </div>
  )
}
