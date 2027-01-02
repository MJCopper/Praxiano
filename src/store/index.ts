import { clearAllKeys } from './playbackKeys'
import { readVisualPreset, type VisualPreset } from '../utils/visualPresets'
import { applyPlan, validPlan, type HandPlans } from '../practice/handPlan'
import { rangeModes, type RangeMode } from '../practice/rangePlan'
import { graphicsModes, type GraphicsMode } from '../utils/graphicsQuality'
import { clampPlaybarDistance } from '../utils/rollGeometry'
import { moveLessons } from './lessonIndex'
import { DEFAULT_SCORE_OPTIONS, readScoreOptions, type ScoreOptions } from '../notation/scoreOptions'
import { create } from 'zustand'
import type {
  ParsedMidi, ParsedTrack, PlaybackState, TrackState,
  KeyboardSize, KeyboardMode, NoteNaming, SargamScript, Accidentals, ChordEvent, TranscriptEntry, LibraryFile, SoundfontId,
  ChordNamingStyle, ChordTrackingMode, ChordFollowSubMode, ChordReadingMode, TapSession, SettingsGroupId,
} from '../types'
import type { DetectedKey } from '../utils/keyDetection'
import type { ForeignFormat } from '../utils/foreignFormatImport'
import type { ProgressionVoicing } from '../utils/voiceLeading'
import { checkTranslations } from '../i18n/updates'
import { songKey as computeSongKey } from '../utils/songIdentity'
import { applyTempoCorrection, sanitizeCorrections, correctionToSong, correctionToFile, type SongTempoCorrection } from '../utils/tempoCorrection'
import { prepareSong } from '../utils/prepareSong'
import { TRUST_VERSION, type TrustResult } from '../utils/tempoTrust'
import { velocityDropRatio, suggestCompressorPreset } from '../utils/velocityAnalysis'
import { focusRole } from '../utils/keyboardGroups'
import type { TrackBaseline } from '../utils/unsavedChanges'
import { addTag, renameTag, deleteTag, setSongsTag, remapSongTags, restoreTagState, type TagState } from '../utils/libraryTags'
import { restoreFrame, type Frame } from '../utils/settingsFrame'
import { explorerScaleInRange } from '../utils/explorerScale'
import { DEFAULT_QUEUE_VIEWS, restoreQueueViews, type QueueViews } from '../utils/queueView'
import { addToQueue, removeFromQueue, removeManyFromQueue, moveInQueue, followOpenSong, remapQueue, restoreQueue, EMPTY_QUEUE, QUEUE_END_ACTIONS, type QueueState, type QueueEndAction } from '../utils/practiceQueue'
import { clampLibraryWidth, LIBRARY_MIN_WIDTH } from '../utils/libraryWidth'
import { PIANO_RANGES, viewOfRange, isPortableSize, clampOctave, type KeyView } from '../utils/keyLayout'
import { remapHistoryPaths } from '../practice/history'
import { syncMutedOnRoll } from '../utils/trackShown'

// ── Focus mode: every track's mute + eye from just before Focus went on, so
// the second click puts back exactly what you had. Null while Focus is off.
let _focusSnapshot: Map<number, { muted: boolean; visible: boolean }> | null = null
// ── Practice mode: every track's mute, eye and solo from just before it
// started, put back exactly when it ends (practice/practiceMode.ts) ──
type PracticeMix = ReadonlyMap<number, Pick<TrackState, 'muted' | 'visible' | 'solo'>>

// Only these groups light up the piano keyboard
const KEYBOARD_DISPLAY_GROUPS = new Set(['piano', 'chromatic', 'organ'])

/** flow: the steps this song goes through, by id (1 piano part, 2 hands, 3 listen,
 *  4 ready), shown numbered 1, 2, 3… in that order; set when the arranger opens
 *  on a song, kept through its saves and the trips to the Note Editor (17. 12.) */
export interface LessonArrangerUi { open: boolean; from: 'practice' | 'editor' | 'library'; back: boolean; folded: boolean; listening: boolean; flow: number[] | null }

interface PraxianoStore {
  midi: ParsedMidi | null
  setMidi: (midi: ParsedMidi | null, detectedKey?: DetectedKey) => void
  barStarts: number[]

  playbackState: PlaybackState
  currentTime: number
  bpm: number
  originalBpm: number
  loopStart: number | null
  loopEnd: number | null
  loopRegionActive: boolean

  setPlaybackState: (state: PlaybackState) => void
  setBpm: (bpm: number) => void
  resetBpm: () => void
  setLoopRegionActive: (v: boolean) => void
  setLoopRegion: (start: number, end: number) => void
  clearLoopRegion: () => void

  tracks: TrackState[]
  updateTrack: (index: number, patch: Partial<TrackState>) => void
  muteGroup: (group: string, muted: boolean) => void

  keyboardSize: KeyboardSize
  keyboardOctave: number
  setKeyboardOctave: (octave: number) => void
  keyView: KeyView
  keyViewLo: number
  keyViewHi: number
  keyboardMode: KeyboardMode

  setKeyboardSize: (size: KeyboardSize) => void
  setKeyboardMode: (mode: KeyboardMode) => void

  noteNaming: NoteNaming
  accidentals: Accidentals
  zoomLevel: number
  showBarNumbers: boolean
  setNoteNaming: (naming: NoteNaming) => void
  // Sargam: where Sa sits ('auto' = the song's key as heard, or a pitch class 0–11 set by hand) and the script
  sargam: { sa: 'auto' | number; script: SargamScript }
  setSargam: (p: Partial<{ sa: 'auto' | number; script: SargamScript }>) => void
  setAccidentals: (accidentals: Accidentals) => void
  setZoomLevel: (zoom: number) => void
  setShowBarNumbers: (v: boolean) => void

  // ── Chord tracking (what the playback display/lock-a-chord follows) and
  // naming style (abbreviation vs symbol) — chordFollowTrackIndex is
  // deliberately NOT persisted, see restoreLibraryPrefs/useChordSequence. ──
  chordTrackingMode: ChordTrackingMode
  chordFollowSubMode: ChordFollowSubMode
  chordFollowGroup: string | null
  chordFollowTrackIndex: number | null
  chordNamingStyle: ChordNamingStyle
  /** 'safe' (default, unchanged engine) vs 'progressive' (opt-in, trusts a
   *  real chord grab to show brief extensions Safe is too conservative to
   *  show). Settings › Chords & Notation › "Chord reading". See
   *  docs/Chord Engine Dual-Mode Plan.md. */
  chordReadingMode: ChordReadingMode
  // ── How the Chord / Scale Explorer voice the chords of a progression when
  // auditioning it — shared by both explorers, see utils/voiceLeading.ts. ──
  progressionVoicing: ProgressionVoicing
  setChordTrackingMode: (mode: ChordTrackingMode) => void
  setChordFollowSubMode: (mode: ChordFollowSubMode) => void
  setChordFollowGroup: (group: string | null) => void
  setChordFollowTrackIndex: (index: number | null) => void
  setChordNamingStyle: (style: ChordNamingStyle) => void
  setChordReadingMode: (mode: ChordReadingMode) => void
  setProgressionVoicing: (v: ProgressionVoicing) => void

  detectedKey: DetectedKey | null
  setDetectedKey: (key: DetectedKey | null) => void
  setTranspose: (semitones: number) => void

  metronomeEnabled: boolean
  setMetronomeEnabled: (enabled: boolean) => void

  midiDeviceConnected: boolean
  midiDeviceName: string
  setMidiDevice: (connected: boolean, name?: string) => void

  trackPanelOpen: boolean
  settingsPanelOpen: boolean
  setTrackPanelOpen: (open: boolean) => void
  setSettingsPanelOpen: (open: boolean) => void
  chordExplorerOpen: boolean
  chordExplorerMinimized: boolean
  setChordExplorerOpen: (open: boolean) => void
  // ── One-shot signal: "open Chord Explorer pre-seeded with this chord" —
  // set by the playback chord-display context menu, consumed once by
  // ChordExplorer.tsx on open, then cleared. `voicing` (when present) is the
  // exact MIDI voicing under the paused playhead — the real inversion and
  // register from the file, which the Explorer restores verbatim instead of
  // its canonical root-position octave-4 rebuild. `inversionCount` is that
  // voicing's inversion number, for the on-keyboard chord-name label. ───────
  pendingChordExplorerSeed:
    | { rootPitchClass: number; intervals: string[]; voicing?: number[]; inversionCount?: number }
    | null
  setPendingChordExplorerSeed: (
    v: { rootPitchClass: number; intervals: string[]; voicing?: number[]; inversionCount?: number } | null,
  ) => void
  scaleExplorerOpen: boolean
  scaleExplorerMinimized: boolean
  setScaleExplorerOpen: (open: boolean) => void
  // ── Mirrors LockedChordModal's own local `modalOpen` state — exists only
  // so App.tsx's global Escape handler can exclude it the same way it
  // already excludes chordExplorerOpen/scaleExplorerOpen (both listeners
  // are on `window`; App.tsx's fires first, so it must know to skip stop()).
  lockedChordModalOpen: boolean
  setLockedChordModalOpen: (open: boolean) => void
  mixerOpen: boolean
  setMixerOpen: (open: boolean) => void
  // Snapshot of each track as loaded from the file — diffed against live
  // `tracks` values to detect unsaved changes (Mixer close, closing Praxiano).
  mixerBaseline: TrackBaseline
  midiEditorOpen: boolean
  setMidiEditorOpen: (open: boolean) => void
  // The Lesson arranger (components/LessonArranger): the Playback Editor's other
  // body. Open across the song's reload after every save; closing the window closes it.
  /** from: where it was opened; back: come back to the arranger when the Note
   *  Editor closes (Fix); folded: shrunk to the place-by-place bar over the roll;
   *  listening: step 3, shrunk to the Listen strip (practice/listenThrough.ts) */
  lessonArranger: LessonArrangerUi
  setLessonArranger: (patch: Partial<LessonArrangerUi>) => void
  // Places whose hands you've said are right, per song (songKey → each place's
  // start in ms): kept, so "4 of 15" is still there tomorrow (7. 12.)
  handPlans: HandPlans
  handsHeard: Record<string, number[]>
  setHandsHeard: (key: string, starts: number[]) => void
  // Lessons Praxiano arranged whose one-time notice (check the hands, how to fix
  // one) you've seen in practice mode: "mode|original path" (16. 12.)
  lessonNoticeSeen: string[]
  setLessonNoticeSeen: (keys: string[]) => void
  pendingImportedFile: {
    sourcePath: string;
    format: ForeignFormat;
    midiBase64: string;
    fileName: string;
  } | null
  setPendingImportedFile: (
    value: {
      sourcePath: string;
      format: ForeignFormat;
      midiBase64: string;
      fileName: string;
    } | null
  ) => void
  practiceWaitOnEntry: boolean
  practiceAutoStartWait: boolean
  practiceAutoLeftHand: boolean
  practiceSummaryEnabled: boolean          // practice mode: a few words on how it went, after playing
  scoreOptions: ScoreOptions               // practice mode: how the score is written and looks (Settings › Chords & Notation)
  setScoreOptions: (patch: Partial<ScoreOptions>) => void
  setPracticeSummaryEnabled: (v: boolean) => void
  // ── Tempo/Key save — off by default. When on, changing BPM/transpose from
  // the loaded file's own values offers a "Save changes" button in the
  // header that bakes them into a new versioned file (see TopBar.tsx). ────
  saveTempoKeyChangesEnabled: boolean
  setSaveTempoKeyChangesEnabled: (v: boolean) => void
  // ── Tap Tempo — per-song beat-grid corrections (see utils/tempoCorrection.ts).
  // Keyed by songKey (content hash) so a correction follows the file through
  // renames/moves. Only the beat layer changes; audio/notes/bpm never do. ──
  songKey: string | null
  tempoCorrections: Record<string, SongTempoCorrection>
  setTempoCorrections: (c: Record<string, SongTempoCorrection>) => void
  setSongCorrection: (key: string, c: SongTempoCorrection | null) => void
  reapplyCorrection: () => void
  setBeatGrid: (midi: ParsedMidi) => void
  // 'beat' = tap every beat; 'bar' = tap only the 1 of each bar
  tapTempoMode: 'beat' | 'bar'
  setTapTempoMode: (v: 'beat' | 'bar') => void
  metronomeVolume: number
  setMetronomeVolume: (v: number) => void
  // ── Count-in (metronome right-click / Settings) — N bars of clicks before
  // every user-started Play; see utils/countInRunner.ts. countIn is the
  // session-only state of a count-in in progress (for the on-screen count).
  countInEnabled: boolean
  // ── Skip empty bars at the start (Settings › Playback; utils/prepareSong.ts):
  // songs open at their first musical bar; keepDrumCountIn keeps one or two
  // bars of plain drum clicks before it. Applied when a song is loaded.
  skipEmptyBars: boolean
  setSkipEmptyBars: (v: boolean) => void
  keepDrumCountIn: boolean
  setKeepDrumCountIn: (v: boolean) => void
  setCountInEnabled: (v: boolean) => void
  // ── Settings window (session only) — which group it shows; opened from
  // navigation or the keyboard shortcut.
  settingsWindowOpen: boolean
  settingsWindowGroup: SettingsGroupId
  settingsWindowTab: string | null          // a tab to open on (its key), if any
  openSettingsWindow: (group?: SettingsGroupId, tab?: string) => void
  closeSettingsWindow: () => void
  // Remember whether the user has already seen sample loading.
  samplesIntroduced: boolean
  setSamplesIntroduced: (v: boolean) => void
  countInBars: number
  setCountInBars: (n: number) => void
  countIn: { startPerf: number; clicks: { rel: number; n: number }[]; total: number } | null
  setCountIn: (c: { startPerf: number; clicks: { rel: number; n: number }[]; total: number } | null) => void
  tapSession: TapSession | null
  setTapSession: (s: TapSession | null) => void
  // ── Tempo warnings (Settings, off by default) — songs whose bar lines miss
  // the music's steady beat (see utils/tempoTrust.ts). Results cached by song
  // key; the Library index maps a path (+ size/mtime) to its song key so
  // unchanged files are never re-read. ──────────────────────────────────
  tempoWarningsEnabled: boolean
  setTempoWarningsEnabled: (v: boolean) => void
  tempoWarningDismissed: Record<string, true>
  dismissTempoWarning: (key: string) => void
  clearTempoWarningDismissals: () => void
  tempoTrustCache: Record<string, TrustResult & { v: number }>
  libraryTrustIndex: Record<string, { size: number; mtime: number; songKey: string }>
  setTrustEntry: (path: string | null, stat: { size: number; mtime: number } | null, key: string, result: TrustResult) => void
  currentTrust: TrustResult | null
  setCurrentTrust: (r: TrustResult | null) => void
  noteEditorActive: boolean
  setNoteEditorActive: (v: boolean) => void
  noteEditorToolbarX: number
  noteEditorToolbarY: number
  setNoteEditorToolbarPos: (x: number, y: number) => void
  // Where the Explorers were last dragged to; null until they are
  explorerPositions: { chord: { x: number; y: number } | null; scale: { x: number; y: number } | null }
  setExplorerPosition: (which: 'chord' | 'scale', pos: { x: number; y: number }) => void
  // How big the Explorers are drawn when set by their corner (85–100 %)
  explorerScales: { chord: number; scale: number }
  setExplorerScale: (which: 'chord' | 'scale', scale: number) => void
  // Where the Settings window was last placed and how big (screen px); null until it's moved or resized
  settingsWindowFrame: Frame | null
  setSettingsWindowFrame: (f: Frame | null) => void
  // How the top bar shows the tempo: beats per minute, or speed in percent of the song's own
  tempoDisplay: 'bpm' | 'percent'
  setTempoDisplay: (v: 'bpm' | 'percent') => void
  noteEditorSoloTrackIndex: number | null
  preSoloTrackVisibility: boolean[] | null
  // Checking the hands place by place in the Lesson arranger (utils/handCheck.ts):
  // which track and which place. Session only.
  handCheck: { track: number; index: number } | null
  // bumped when "The hands are right" changes the passages
  handCheckRev: number
  // `also`: tracks edited together with it (the song's two piano tracks, practice/pianoSet.ts)
  soloTrackForEdit: (index: number, opts?: { keepPlayhead?: boolean; also?: number[] }) => void
  // every track the Note Editor is editing (index first, then `also`); null when none
  noteEditorSoloTracks: number[] | null
  unsoloTrackForEdit: () => void
  // Velocity lane — manual toggle; only meaningful while a track is soloed
  // for edit (noteEditorSoloTrackIndex !== null), see PianoRoll.tsx.
  velocityPanelOpen: boolean
  setVelocityPanelOpen: (v: boolean) => void
  vuDisplayMode: 'bars' | 'wave'
  setVuDisplayMode: (mode: 'bars' | 'wave') => void
  explorerKeys: Set<number>
  explorerKeyColors: Map<number, string>
  setExplorerKeys: (keys: Set<number>, colors: Map<number, string>) => void
  clearExplorerKeys: () => void
  // ── Scale/Chord Explorer — highlight the chord/scale's true root pitch
  // class (any octave) in pink instead of blending into the uniform amber.
  // On by default. ──────────────────────────────────────────────────────
  colorRootNoteEnabled: boolean
  setColorRootNoteEnabled: (v: boolean) => void
  // ── Scale/Chord Explorer — shared octave shift for everything the
  // explorers play (0 = roots start in C3–B3). Session-only, not saved. ──
  explorerOctave: number
  setExplorerOctave: (v: number) => void
  displayedChord: string | null
  setDisplayedChord: (chord: string | null) => void
  clearDisplayedChord: () => void

  lockedKeys: Set<number>
  lockedColors: Map<number, string>
  setLockedKeys: (keys: Set<number>, colors: Map<number, string>) => void
  clearLockedKeys: () => void
  // ── Original chord identity preserved across inversion cycling ────────────
  originalLockedChordName: string | null
  setOriginalLockedChordName: (name: string | null) => void
  lockedInversionCount: number
  setLockedInversionCount: (n: number) => void
  lockedChordNoteCount: number
  setLockedChordNoteCount: (n: number) => void

  // ── Explorer chord display — name + inversion tracking for above-keyboard ─
  explorerChordDisplay: { name: string; invCount: number; noteCount: number } | null
  setExplorerChordDisplay: (d: { name: string; invCount: number; noteCount: number } | null) => void
  clearExplorerChordDisplay: () => void

  masterVolume: number
  setMasterVolume: (v: number) => void

  // ── Master compressor/limiter (Samples engine only) — protects against the
  // gain-staging headroom issue (SAMPLES_BOOST × masterVolume can exceed
  // unity) rather than relying on the user to keep the fader low enough.
  // Preset index into COMPRESSOR_PRESETS (useSamplesEngine.ts), not a raw
  // ratio — each position bundles threshold/ratio/attack/release together
  // so the positions actually sound distinct from each other. ─────────────
  masterCompEnabled: boolean
  setMasterCompEnabled: (v: boolean) => void
  masterCompPreset: number
  setMasterCompPreset: (v: number) => void

  // ── Auto-Level on load — off by default (a new file's playback shouldn't
  // change unexpectedly for existing users). When on, setMidi() analyzes the
  // newly-loaded file's velocity fluctuation (src/utils/velocityAnalysis.ts)
  // and, if it dips enough to be worth it, enables the compressor and bumps
  // its preset up to at least what the analysis suggests — never down, so
  // it only ever adds correction, never undoes a stronger preset the user
  // already had set for a reason. ──────────────────────────────────────────
  autoLevelOnLoad: boolean
  setAutoLevelOnLoad: (v: boolean) => void

  audioEngine: 'gm' | 'samples' | 'native' | 'external'
  soundfontDriver: 'samples' | 'native'
  setAudioEngine: (engine: 'gm' | 'samples' | 'native' | 'external') => void

  chordPrompterEnabled: boolean
  chordPrompterOpen: boolean
  chordSequence: ChordEvent[]
  setChordPrompterEnabled: (v: boolean) => void
  setChordPrompterOpen: (v: boolean) => void
  setChordSequence: (seq: ChordEvent[]) => void


  translationUpdates: 'download' | 'wait'
  setTranslationUpdates: (v: 'download' | 'wait') => void
  lyricSongs: ReadonlySet<string>
  // Library tags (Settings › Tags; see utils/libraryTags.ts)
  libraryTags: string[]
  songTags: Record<string, string[]>
  pinnedTags: string[]
  addLibraryTag: (name: string) => boolean
  renameLibraryTag: (from: string, to: string) => boolean
  deleteLibraryTag: (tag: string) => void
  setSongsTag: (paths: string[], tag: string, on: boolean) => void
  setPinnedTags: (pinned: string[]) => void
  // Practice queue (see utils/practiceQueue.ts)
  queue: QueueState
  queueAdd: (paths: string[]) => void
  queueRemove: (path: string) => void
  queueMove: (from: number, to: number) => void
  queueClear: () => void
  /** takes out these songs only (Clear in a view clears what it shows) */
  queueRemoveMany: (paths: string[]) => void
  /** a song's new version takes its place (and its position) in the playlist */
  queueReplace: (oldPath: string, newPath: string) => void
  queueEndAction: QueueEndAction
  // which songs of the one playlist each mode shows (utils/queueView.ts)
  queueViews: QueueViews
  setQueueView: <M extends keyof QueueViews>(mode: M, view: QueueViews[M]) => void
  setQueueEndAction: (a: QueueEndAction) => void
  songEndedAt: number         // set when a song plays to its end (not on Stop), for the queue
  libraryWidth: number        // the Library tab's chosen width (dragging the panel's edge; utils/libraryWidth.ts)
  setLibraryWidth: (w: number) => void

  // ── Blinks the Library refresh icon after any resave (foreign-import save,
  // MidiEditor save, Note Editor save) — cleared once the user clicks refresh.
  // Stays as the fallback path (see notifyLibrarySaved below) for whenever
  // the automatic rescan can't run (no library folder open, or it fails). ──
  libraryNeedsRefresh: boolean
  setLibraryNeedsRefresh: (v: boolean) => void

  // ── Path of the file to briefly amber-highlight in the Library after an
  // automatic post-save rescan — cleared on its own after a few seconds. ──
  libraryHighlightPath: string | null
  // ── Single entry point every save/import call site uses instead of
  // setLibraryNeedsRefresh directly: rescans the library folder right away
  // so the new file is immediately visible, and amber-highlights it. Falls
  // back to just flagging libraryNeedsRefresh (leaving the manual refresh
  // button as the way to pick it up) when there's no library folder open or
  // the rescan itself fails. ─────────────────────────────────────────────
  notifyLibrarySaved: (newFilePath: string) => Promise<void>


  libraryFolder: string | null
  libraryFiles: LibraryFile[]
  libraryFavourites: Set<string>
  setLibraryFiles: (files: LibraryFile[]) => void
  setLibraryFolderAndFiles: (folder: string | null, files: LibraryFile[]) => void
  toggleFavourite: (path: string) => void
  setFavourites: (paths: string[], starred: boolean) => void
  hiddenLibraryFiles: string[]
  // Library rows as "Song — Artist", sorted by song. Display only: files keep their names
  librarySongFirst: boolean
  setLibrarySongFirst: (v: boolean) => void
  remapLibraryPaths: (pairs: { oldPath: string; newPath: string }[]) => void
  lastFolderOf: Map<string, string | null>
  setLastFolderOf: (map: Map<string, string | null>) => void

  // ── Focus on/off for the loaded song (see focusRole, utils/keyboardGroups.ts) ──
  setTrackMuteFilter: (filtered: boolean) => void
  focusActive: boolean
  // ── Practice mode's tracks: the piano alone, your part silent but shown,
  // the band muted and hidden; off puts every track back (practice/practiceMode.ts)
  practiceMix: PracticeMix | null
  setPracticeTracks: (on: boolean, hands?: Record<number, 'L' | 'R'>) => void
  // practice mode: show a band keyboard's notes on the piano roll (TrackState.practiceOnRoll)
  setPracticeOnRoll: (index: number, on: boolean) => void
  // the hand you practise is silent (unless you hear it too); the other is heard
  setPracticeSound: (hand: 'L' | 'B' | 'R', hearMine: boolean | 'guide') => void
  // Mute is sound only; what shows on the roll and keyboard is the eye (visible)
  setTrackMuted: (index: number, muted: boolean) => void

  // ── Reflect piano roll on keyboard (paused/scrubbing only) — a testing aid
  // so chord-hunting doesn't need a manual "Show on keyboard" every time.
  // While on and playback isn't running, the keyboard continuously lights
  // whatever notes are sounding at the playhead from tracks flagged "Lit on
  // keyboard" (track.showOnKeyboard) — same tracks real playback already
  // lights, just also live while paused. Never touches actual playback
  // lighting (untouched, still purely engine-driven). Off by default.
  reflectPianoRollOnKeyboard: boolean
  setReflectPianoRollOnKeyboard: (v: boolean) => void

  // ── Precise scrub time (millisecond position readout) — a debugging aid for
  // matching the position slider against an externally-timestamped reference
  // (e.g. a bar-by-bar chord table pasted from a spreadsheet). When on, the
  // existing coarse mm:ss readout to the left of the slider switches to
  // mm:ss.mmm instead, at all times a file is loaded (playing, paused, or
  // mid-drag) — not just while dragging. Off by default.
  showPreciseScrubTime: boolean
  setShowPreciseScrubTime: (v: boolean) => void

  // ── Hidable playbar (Phase 1) — off (hidden) means the piano roll's hit
  // line tracks the live keyboard position instead of a fixed line; default
  // true keeps today's behavior byte-for-byte unchanged.
  playbarVisible: boolean
  setPlaybarVisible: (v: boolean) => void
  playbarDistance: number
  dimBelowPlaybar: boolean
  setPlaybarDistance: (v: number) => void
  setDimBelowPlaybar: (v: boolean) => void
  // Viewport-space Y of the keyboard's top edge, kept live by whichever
  // Keyboard instance is mounted (docked or floating) while playbarVisible
  // is false. Null until measured, or whenever playbarVisible is true (no
  // measurement loop runs — zero overhead when the feature is off).
  keyboardTopY: number | null
  setKeyboardTopY: (y: number | null) => void
  // Height of the small (25 / 32 / 37 / 49-key) floating keyboard window while one
  // is open, for the room the piano roll leaves under its Playbar
  // (components/Keyboard/SmallKeyboardSpace.tsx); null otherwise
  floatKeyboardH: number | null
  setFloatKeyboardH: (h: number | null) => void
  // Practice mode decides the playbar for itself (practice/practiceMode.ts):
  // never in Split (the notes fall straight onto the keyboard), its own switch
  // in the piano roll view. Null outside practice mode: playbarVisible rules.
  practicePlaybar: boolean                 // the switch, kept with the settings
  setPracticePlaybar: (v: boolean) => void
  practiceFingering: boolean               // finger numbers on the piano roll in practice mode
  fingerHints: boolean                     // suggested fingering where you haven't set your own (practice/fingerHints.ts)
  setFingerHints: (v: boolean) => void
  handsApart: boolean                      // practice mode: where the hands meet, notes moved an octave apart while practising (practice/handsApart.ts); the song never changes
  setHandsApart: (v: boolean) => void
  rangeMode: RangeMode
  setRangeMode: (mode: RangeMode) => void
  /** the same song with other notes (Hands apart): tracks, mix, place, loop and tempo all stay */
  swapSongNotes: (midi: ParsedMidi) => void
  handSize: 'small' | 'medium' | 'large'   // for suggested fingering: how far the hand reaches
  footerChord: 'toPlay' | 'youPlay'        // practice mode's footer: the chord to play next, or the one in the keys you hold
  setFooterChord: (v: 'toPlay' | 'youPlay') => void
  toPlayShows: 'chords' | 'notes'          // practice mode's TO PLAY: the song's chords, or every note of your part
  setToPlayShows: (v: 'chords' | 'notes') => void
  setHandSize: (v: 'small' | 'medium' | 'large') => void
  setPracticeFingering: (v: boolean) => void
  playbarOverride: boolean | null

  // Visual quality and preset used across playback modes.
  graphicsQuality: GraphicsMode
  showFrameStats: boolean
  hitEffectsEnabled: boolean
  setHitEffectsEnabled: (v: boolean) => void
  visualPreset: VisualPreset

  // ── Active soundfont (Samples engine) — 'generaluser-gs' is always bundled;
  // the other two are downloaded on demand via window.electronAPI.
  selectedSoundfont: SoundfontId
  setSelectedSoundfont: (id: SoundfontId) => void

  showOctaveLabels: boolean
  setShowOctaveLabels: (v: boolean) => void
  // ── Scales Explorer shows the Starmap instead of the Circle of Fifths ──
  showNoteNamesOnKeyboard: boolean
  setShowNoteNamesOnKeyboard: (v: boolean) => void

  // ── Auto-collapse left/right drawers (library/settings + tracks) while
  // playing, restore them on pause/stop/new-file-load. _preAutoCollapse*
  // remembers what was actually open before auto-collapse hid it, so we
  // only reopen what the user had open, not force both open unconditionally.
  autoCollapseDrawers: boolean
  // Step Through: → / ← step note by note, plus arrows in the keyboard footer
  stepThroughEnabled: boolean
  setStepThroughEnabled: (v: boolean) => void
  // Opening the Chords or Scales Explorer pauses the song (Settings › Playback)
  explorerPausesPlayback: boolean
  setExplorerPausesPlayback: (v: boolean) => void
  // Settings › Playback › Muted tracks stay on the roll (off by default: muting takes a track off the roll as
  // always; on: a muted track's notes stay on the roll only). TEMPORARY, asked for by players until practice
  // mode (2.0) ships: review whether to keep it at the 2.0 release
  mutedOnRoll: boolean
  setMutedOnRoll: (v: boolean) => void
  setAutoCollapseDrawers: (v: boolean) => void

  // ── Tracks panel's per-track color line doubles as a mini VU meter during
  // playback when this is on; always shows the plain static color when off. ──
  trackVuColorEnabled: boolean
  // Shown / keyboard lights / mute saved with the song (badge, Save all). Off:
  // they last for the session only (the Playback Editor still saves its own).
  saveTrackChangesEnabled: boolean
  setTrackVuColorEnabled: (v: boolean) => void
  setSaveTrackChangesEnabled: (v: boolean) => void


  // ── Accessibility — an "L"/"R" letter badge on hand-colored keys, for
  // colorblind users who can't rely on the blue/pink alone. ────────────────
  showHandLetters: boolean
  setShowHandLetters: (v: boolean) => void


  // ── Max fingers per hand — drives the hand-assignment engine's hard cap on
  // how many notes of a wide chord one hand can take (RH from the top, LH
  // absorbing the rest); independently selectable, 4 (default) or 5. ─────────
  rhMaxFingers: 4 | 5
  setRhMaxFingers: (n: 4 | 5) => void
  lhMaxFingers: 4 | 5
  setLhMaxFingers: (n: 4 | 5) => void

  transcriptHistory: TranscriptEntry[]
  addTranscriptEntry: (entry: TranscriptEntry) => void

  resetAll: () => void
}

// ── makeTrackState — builds initial TrackState for a parsed track ────────────
// All tracks start unmuted; selective filtering is applied via the quick-toggle button.
function makeTrackState(track: ParsedTrack): TrackState {
  const showOnKeyboard = KEYBOARD_DISPLAY_GROUPS.has(track.group ?? '') && !track.isDrum

  return {
    index: track.index,
    name: track.name,
    gmName: track.gmName,
    trackName: track.gmName,  // user label — defaults to GM name, overridden on load if file has PRAXIANO_TRACK_NAME
    program: track.program,
    group: track.group,
    isDrum: track.isDrum,
    color: track.color,
    colorSource: 'default' as const,
    muted: false,
    solo: false,
    visible: true,
    showOnKeyboard,
    volume: (track as any)._cc7 ?? 1,
    pan: (track as any)._cc10 != null ? ((track as any)._cc10 - 0.5) * 2 : 0,
    chorus: (track as any)._cc93 ?? 0,
    reverb: (track as any)._cc91 ?? 0,
  }
}

/** Mute and eye as the player set them, for saving: Focus mode's own mutes and
 *  hidden tracks are only for the moment, so its snapshot of before counts. */
export function playerTrackFlags(t: { index: number; muted: boolean; visible: boolean }): { muted: boolean; visible: boolean } {
  const s = useStore.getState()
  // practice mode's arrangement is only for the session too
  const practiced = s.practiceMix?.get(t.index)
  if (practiced) return { muted: practiced.muted, visible: practiced.visible }
  const before = s.focusActive ? _focusSnapshot?.get(t.index) : undefined
  if (before) return before
  // The Note Editor's hand view hides the other tracks only for the moment;
  // the eye the player chose is kept aside until it ends
  if (s.noteEditorSoloTrackIndex !== null && s.preSoloTrackVisibility) {
    const pos = s.tracks.findIndex(x => x.index === t.index)
    const v = pos >= 0 ? s.preSoloTrackVisibility[pos] : undefined
    if (v !== undefined) return { muted: t.muted, visible: v }
  }
  return { muted: t.muted, visible: t.visible }
}

/** Is the playbar shown? Practice mode's own rule, else the setting */
// Portable layouts keep their visible playbar.
export const playbarOn = (s: { playbarVisible: boolean; playbarOverride: boolean | null; keyboardSize: number }) =>
  isPortableSize(s.keyboardSize) || (s.playbarOverride ?? s.playbarVisible)

export const useStore = create<PraxianoStore>((set, get) => ({
  midi: null,
  barStarts: [],
  setMidi: (midi, detectedKey) => {
    // ── Tap Tempo: a load/unload ends any live session, restoring the
    // metronome a preview may have forced on ─────────────────────────────
    const prevSession = get().tapSession
    const sessionReset = prevSession ? { tapSession: null, metronomeEnabled: prevSession.prevMetronome } : {}
    if (!midi) { set({ midi: null, practiceMix: null, tracks: [], mixerBaseline: {}, currentTime: 0, playbackState: 'stopped', trackPanelOpen: false, barStarts: [], chordSequence: [], chordPrompterOpen: false, loopStart: null, loopEnd: null, loopRegionActive: false, songKey: null, currentTrust: null, countIn: null, ...sessionReset }); return }
    // ── …and applies this song's stored beat-grid correction, if any. The
    // song is known by the file's own bytes, whether or not its empty bars
    // are skipped (prepareSong.ts); corrections are kept in the file's own
    // seconds and shifted to the song's. ─────────────────────────────────
    const raw = midi._origRaw ?? midi._raw
    const key = raw ? computeSongKey(raw) : null
    const corr = key ? get().tempoCorrections[key] : undefined
    midi = prepareSong(midi, { skip: get().skipEmptyBars, keepCountIn: get().keepDrumCountIn, correction: corr ?? null })
    if (key && get().handPlans[key]) midi = applyPlan(midi, get().handPlans[key])
    if (corr) midi = applyTempoCorrection(midi, correctionToSong(corr, midi._leadSec ?? 0))
    // ── Apply PRAXIANO_TRACK_NAME / PRAXIANO_TRACK_COLOR overrides from header meta ──
    const praxianoNames = (midi as any)._praxianoTrackNames as Record<number, string> | undefined
    const praxianoColors = (midi as any)._praxianoTrackColors as Record<number, string> | undefined
    const praxianoVisible = (midi as any)._praxianoTrackVisible as Record<number, boolean> | undefined
    const praxianoKeyboard = (midi as any)._praxianoTrackKeyboard as Record<number, boolean> | undefined
    const praxianoMuted = (midi as any)._praxianoTrackMuted as Record<number, boolean> | undefined
    const newTracks = midi.tracks.map((t, i) => {
      const ts = makeTrackState(t)
      if (praxianoNames?.[i]) ts.trackName = praxianoNames[i]
      if (praxianoColors?.[i]) { ts.color = praxianoColors[i]; ts.colorSource = 'custom' }
      if (praxianoVisible?.[i] !== undefined) ts.visible = praxianoVisible[i]
      if (praxianoKeyboard?.[i] !== undefined) ts.showOnKeyboard = praxianoKeyboard[i]
      if (praxianoMuted?.[i] !== undefined) ts.muted = praxianoMuted[i]
      return ts
    })
    const mixerBaseline: PraxianoStore['mixerBaseline'] = {}
    for (const ts of newTracks) {
      mixerBaseline[ts.index] = {
        volume: ts.volume, pan: ts.pan, chorus: ts.chorus, reverb: ts.reverb,
        muted: ts.muted, visible: ts.visible, showOnKeyboard: ts.showOnKeyboard,
      }
    }
    _focusSnapshot = null
    set({
      ...sessionReset,
      focusActive: false,
      practiceMix: null,
      midi,
      ...(detectedKey === undefined ? {} : { detectedKey }),
      songKey: key,
      currentTrust: null,
      countIn: null,
      tracks: newTracks,
      mixerBaseline,
      currentTime: 0,
      playbackState: 'stopped',
      bpm: midi.bpm,
      originalBpm: midi.bpm,
      barStarts: (midi as any)._barStarts ?? [],
      loopStart: null,
      loopEnd: null,
      loopRegionActive: false,
    })

    // ── Auto-Level on load (Settings → Audio) — analyze this file's velocity
    // fluctuation and, if it dips enough to be worth it, make sure the
    // compressor is on and bumped to at least the suggested preset. Never
    // lowers an existing stronger preset — this only ever adds correction,
    // it never undoes a choice the user already made for a reason. ─────────
    if (get().autoLevelOnLoad) {
      const suggested = suggestCompressorPreset(velocityDropRatio(midi.tracks))
      if (suggested !== null) {
        if (!get().masterCompEnabled) set({ masterCompEnabled: true })
        if (get().masterCompPreset < suggested) set({ masterCompPreset: suggested })
      }
    }
  },

  playbackState: 'stopped',
  currentTime: 0,
  bpm: 120,
  originalBpm: 120,
  loopStart: null,
  loopEnd: null,
  loopRegionActive: false,

  setPlaybackState: (playbackState) => set({ playbackState }),
  setBpm: (bpm) => set({ bpm }),
  resetBpm: () => set((s) => ({ bpm: s.originalBpm })),
  // ── Loop region setters ───────────────────────────────────────────────────
  setLoopRegionActive: (loopRegionActive) => set({ loopRegionActive }),
  setLoopRegion: (start, end) => set({ loopStart: start, loopEnd: end }),
  clearLoopRegion: () => set({ loopStart: null, loopEnd: null, loopRegionActive: false }),

  tracks: [],
  updateTrack: (index, patch) =>
    set((s) => ({ tracks: s.tracks.map((t) => (t.index === index ? { ...t, ...patch } : t)) })),
  muteGroup: (group, muted) =>
    set((s) => ({ tracks: s.tracks.map((t) => t.group === group ? { ...t, muted } : t) })),

  keyboardSize: 76,
  keyboardOctave: 0,
  keyView: viewOfRange(PIANO_RANGES[76].min, PIANO_RANGES[76].max),
  keyViewLo: PIANO_RANGES[76].min,
  keyViewHi: PIANO_RANGES[76].max,
  keyboardMode: 'docked',

  setKeyboardSize: (keyboardSize) => set((s) => {
    if (keyboardSize === s.keyboardSize) return {}
    return { keyboardSize, keyboardOctave: 0 }
  }),
  setKeyboardOctave: (octave) => set((s) => ({ keyboardOctave: clampOctave(s.keyboardSize, octave) })),
  setKeyboardMode: (keyboardMode) => set({ keyboardMode }),

  noteNaming: 'english',
  accidentals: 'flat',
  zoomLevel: 1,
  showBarNumbers: true,
  setNoteNaming: (noteNaming) => set({ noteNaming }),
  sargam: { sa: 'auto', script: 'latin' },
  setSargam: (p) => set(s => ({ sargam: { ...s.sargam, ...p } })),
  setAccidentals: (accidentals) => set({ accidentals }),
  setZoomLevel: (zoomLevel) => set({ zoomLevel }),
  setShowBarNumbers: (showBarNumbers) => set({ showBarNumbers }),

  // 'auto' (follow the detected chord instrument) is the default — see
  // docs/superpowers/specs/2026-08-31-chord-detection-redesign-design.md.
  chordTrackingMode: 'auto',
  chordFollowSubMode: 'group',
  chordFollowGroup: null,
  chordFollowTrackIndex: null,
  chordNamingStyle: 'abbreviation',
  chordReadingMode: 'safe',
  // 'climbing' = the natural ascending-inversions reading; see voiceLeading.ts.
  progressionVoicing: 'climbing',
  setChordTrackingMode: (chordTrackingMode) => set({ chordTrackingMode }),
  setChordFollowSubMode: (chordFollowSubMode) => set({ chordFollowSubMode }),
  setChordFollowGroup: (chordFollowGroup) => set({ chordFollowGroup }),
  setChordFollowTrackIndex: (chordFollowTrackIndex) => set({ chordFollowTrackIndex }),
  setChordNamingStyle: (chordNamingStyle) => set({ chordNamingStyle }),
  setChordReadingMode: (chordReadingMode) => set({ chordReadingMode }),
  setProgressionVoicing: (progressionVoicing) => set({ progressionVoicing }),

  detectedKey: null,
  setDetectedKey: (detectedKey) => set({ detectedKey }),
  setTranspose: (semitones) => set((s) => ({
    detectedKey: s.detectedKey ? { ...s.detectedKey, transpose: s.detectedKey.transpose + semitones } : null
  })),

  metronomeEnabled: false,
  setMetronomeEnabled: (metronomeEnabled) => set({ metronomeEnabled }),

  midiDeviceConnected: false,
  midiDeviceName: '',
  setMidiDevice: (midiDeviceConnected, midiDeviceName = '') => set({ midiDeviceConnected, midiDeviceName }),

  trackPanelOpen: false,
  settingsPanelOpen: false,
  setTrackPanelOpen: (trackPanelOpen) => set({ trackPanelOpen }),
  setSettingsPanelOpen: (settingsPanelOpen) => set({ settingsPanelOpen }),
  chordExplorerOpen: false,
  chordExplorerMinimized: false,
  pendingChordExplorerSeed: null,
  setPendingChordExplorerSeed: (pendingChordExplorerSeed) => set({ pendingChordExplorerSeed }),
  scaleExplorerOpen: false,
  scaleExplorerMinimized: false,
  lockedChordModalOpen: false,
  setLockedChordModalOpen: (lockedChordModalOpen) => set({ lockedChordModalOpen }),
  mixerOpen: false,
  mixerBaseline: {},
  vuDisplayMode: 'bars',
  explorerKeys: new Set(),
  explorerKeyColors: new Map(),
  colorRootNoteEnabled: true,
  setColorRootNoteEnabled: (colorRootNoteEnabled) => set({ colorRootNoteEnabled }),
  explorerOctave: 0,
  setExplorerOctave: (explorerOctave) => set({ explorerOctave }),
  // ── Opening always clears the minimized flag so restore-from-minimize works,
  // and lets go of a locked chord: both light the keyboard in amber, so they
  // never show at once (LockedChordModal closes itself too) ──
  setChordExplorerOpen: (chordExplorerOpen) =>
    chordExplorerOpen ? (get().clearLockedKeys(), set({ chordExplorerOpen, chordExplorerMinimized: false })) : set({ chordExplorerOpen }),
  setScaleExplorerOpen: (scaleExplorerOpen) =>
    scaleExplorerOpen ? (get().clearLockedKeys(), set({ scaleExplorerOpen, scaleExplorerMinimized: false })) : set({ scaleExplorerOpen }),
  setMixerOpen: (mixerOpen) => set({ mixerOpen }),
  midiEditorOpen: false,
  setMidiEditorOpen: (midiEditorOpen) => set(s => ({ midiEditorOpen, ...(midiEditorOpen ? {} : { lessonArranger: { ...s.lessonArranger, open: false, folded: false, listening: false, flow: s.lessonArranger.back ? s.lessonArranger.flow : null } }) })),
  lessonArranger: { open: false, from: 'editor', back: false, folded: false, listening: false, flow: null },
  setLessonArranger: (patch) => set(s => ({ lessonArranger: { ...s.lessonArranger, ...patch } })),
  handPlans: {},
  handsHeard: {},
  setHandsHeard: (key, starts) => set(s => {
    const next = { ...s.handsHeard }
    if (starts.length) next[key] = starts; else delete next[key]
    return { handsHeard: next }
  }),
  lessonNoticeSeen: [],
  setLessonNoticeSeen: (lessonNoticeSeen) => set({ lessonNoticeSeen }),
  // ── Pending imported file — session-only, not persisted ──────────────────
  // Set when a foreign format (MusicXML, GP) is converted in-memory but not
  // yet saved to disk as a .mid cache file. Cleared on save or discard.
  pendingImportedFile: null,
  setPendingImportedFile: (value) => set({ pendingImportedFile: value }),
  setVuDisplayMode: (vuDisplayMode) => set({ vuDisplayMode }),
  setExplorerKeys: (explorerKeys, explorerKeyColors) => set({ explorerKeys, explorerKeyColors }),

  clearExplorerKeys: () => set({ explorerKeys: new Set(), explorerKeyColors: new Map() }),
  displayedChord: null,
  setDisplayedChord: (displayedChord) => set(s => s.displayedChord === displayedChord ? s : { displayedChord }),
  clearDisplayedChord: () => set(s => s.displayedChord === null ? s : { displayedChord: null }),

  lockedKeys: new Set(),
  lockedColors: new Map(),
  setLockedKeys: (lockedKeys, lockedColors) => set({ lockedKeys, lockedColors }),
  // ── Clears keys + resets all locked chord identity state ─────────────────
  clearLockedKeys: () => set({
    lockedKeys: new Set(), lockedColors: new Map(),
    originalLockedChordName: null, lockedInversionCount: 0, lockedChordNoteCount: 0,
  }),
  originalLockedChordName: null,
  setOriginalLockedChordName: (originalLockedChordName) => set({ originalLockedChordName }),
  lockedInversionCount: 0,
  setLockedInversionCount: (lockedInversionCount) => set({ lockedInversionCount }),
  lockedChordNoteCount: 0,
  setLockedChordNoteCount: (lockedChordNoteCount) => set({ lockedChordNoteCount }),

  explorerChordDisplay: null,
  setExplorerChordDisplay: (explorerChordDisplay) => set({ explorerChordDisplay }),
  clearExplorerChordDisplay: () => set({ explorerChordDisplay: null }),

  masterVolume: 0.8,
  setMasterVolume: (masterVolume) => set({ masterVolume: Math.max(0, Math.min(1, masterVolume)) }),

  // Default on, at the "Gentle" preset (index 1) — protects against the
  // gain-staging clipping bug out of the box rather than requiring opt-in.
  masterCompEnabled: true,
  setMasterCompEnabled: (masterCompEnabled) => set({ masterCompEnabled }),
  masterCompPreset: 1,
  setMasterCompPreset: (masterCompPreset) => set({ masterCompPreset: Math.max(0, Math.min(4, Math.round(masterCompPreset))) }),

  autoLevelOnLoad: false,
  setAutoLevelOnLoad: (autoLevelOnLoad) => set({ autoLevelOnLoad }),

  resetAll: () => {
    clearAllKeys()
    ;(window as any).__praxianoPlayer?.stop?.()
    set({
      midi: null, practiceMix: null, tracks: [], barStarts: [], mixerBaseline: {}, songKey: null, countIn: null,
      metronomeEnabled: get().tapSession?.prevMetronome ?? get().metronomeEnabled,
      tapSession: null,
      bpm: 120, originalBpm: 120, detectedKey: null,
      explorerKeys: new Set(), explorerKeyColors: new Map(),
      lockedKeys: new Set(), lockedColors: new Map(),
      originalLockedChordName: null, lockedInversionCount: 0, lockedChordNoteCount: 0,
      explorerChordDisplay: null,
      displayedChord: null,
      chordExplorerOpen: false, scaleExplorerOpen: false, playbackState: 'stopped',
      currentTime: 0, trackPanelOpen: false, settingsPanelOpen: false,
      chordSequence: [], chordPrompterOpen: false,
      loopStart: null, loopEnd: null, loopRegionActive: false,
      currentTrust: null,
    })
  },

  audioEngine: 'samples',
  soundfontDriver: 'samples',
  setAudioEngine: (audioEngine) => set(audioEngine === 'native' || audioEngine === 'samples'
    ? { audioEngine, soundfontDriver: audioEngine } : { audioEngine }),

  practiceWaitOnEntry: true,
  practiceAutoStartWait: true,
  practiceAutoLeftHand: false,
  practiceSummaryEnabled: true,
  scoreOptions: DEFAULT_SCORE_OPTIONS,
  setScoreOptions: (patch) => set((s) => ({ scoreOptions: { ...s.scoreOptions, ...patch } })),
  setPracticeSummaryEnabled: (practiceSummaryEnabled) => set({ practiceSummaryEnabled }),
  saveTempoKeyChangesEnabled: false,
  setSaveTempoKeyChangesEnabled: (saveTempoKeyChangesEnabled) => set({ saveTempoKeyChangesEnabled }),
  songKey: null,
  tempoCorrections: {},
  setTempoCorrections: (tempoCorrections) => { set({ tempoCorrections }); get().reapplyCorrection() },
  setSongCorrection: (key, c) => {
    const next = { ...get().tempoCorrections }
    // the open song's correction arrives in song time: stored in the file's own
    const lead = key === get().songKey ? (get().midi?._leadSec ?? 0) : 0
    if (c && c.segments.length > 0) next[key] = lead ? correctionToFile(c, lead, get().tempoCorrections[key]) : c; else delete next[key]
    set({ tempoCorrections: next })
    if (key === get().songKey) get().reapplyCorrection()
  },
  reapplyCorrection: () => {
    const { midi, songKey: key, tempoCorrections } = get()
    if (!midi || !key) return
    const c = tempoCorrections[key]
    get().setBeatGrid(applyTempoCorrection(midi, c ? correctionToSong(c, midi._leadSec ?? 0) : null))
  },
  setBeatGrid: (midi) => set({ midi, barStarts: (midi as any)._barStarts ?? [] }),
  tapTempoMode: 'beat',
  setTapTempoMode: (tapTempoMode) => set({ tapTempoMode }),
  metronomeVolume: 1,
  setMetronomeVolume: (v) => set({ metronomeVolume: Math.min(1.5, Math.max(0, v)) }),
  countInEnabled: false,
  setCountInEnabled: (countInEnabled) => set({ countInEnabled }),
  skipEmptyBars: false,
  setSkipEmptyBars: (skipEmptyBars) => set({ skipEmptyBars }),
  keepDrumCountIn: true,
  setKeepDrumCountIn: (keepDrumCountIn) => set({ keepDrumCountIn }),
  settingsWindowOpen: false,
  settingsWindowGroup: 'audio',
  settingsWindowTab: null,
  openSettingsWindow: (group, tab) => set((s) => ({ settingsWindowOpen: true, settingsWindowGroup: group ?? s.settingsWindowGroup, settingsWindowTab: tab ?? null })),
  closeSettingsWindow: () => set({ settingsWindowOpen: false }),
  samplesIntroduced: false,
  setSamplesIntroduced: (samplesIntroduced) => set({ samplesIntroduced }),
  countInBars: 1,
  setCountInBars: (n) => set({ countInBars: Math.max(1, Math.min(4, Math.round(n))) }),
  countIn: null,
  setCountIn: (countIn) => set({ countIn }),
  tapSession: null,
  setTapSession: (tapSession) => set({ tapSession }),
  tempoWarningsEnabled: false,
  setTempoWarningsEnabled: (tempoWarningsEnabled) => set({ tempoWarningsEnabled }),
  tempoWarningDismissed: {},
  dismissTempoWarning: (key) => set((s) => ({ tempoWarningDismissed: { ...s.tempoWarningDismissed, [key]: true } })),
  clearTempoWarningDismissals: () => set({ tempoWarningDismissed: {} }),
  tempoTrustCache: {},
  libraryTrustIndex: {},
  setTrustEntry: (path, stat, key, result) => set((s) => ({
    tempoTrustCache: { ...s.tempoTrustCache, [key]: { ...result, v: TRUST_VERSION } },
    ...(path && stat ? { libraryTrustIndex: { ...s.libraryTrustIndex, [path]: { size: stat.size, mtime: stat.mtime, songKey: key } } } : {}),
  })),
  currentTrust: null,
  setCurrentTrust: (currentTrust) => set({ currentTrust }),
  noteEditorActive: false,
  setNoteEditorActive: (noteEditorActive) => set(noteEditorActive ? { noteEditorActive } : { noteEditorActive, velocityPanelOpen: false }),
  noteEditorToolbarX: 24,
  noteEditorToolbarY: 80,
  setNoteEditorToolbarPos: (noteEditorToolbarX, noteEditorToolbarY) => set({ noteEditorToolbarX, noteEditorToolbarY }),
  explorerPositions: { chord: null, scale: null },
  setExplorerPosition: (which, pos) => set(s => ({ explorerPositions: { ...s.explorerPositions, [which]: pos } })),
  explorerScales: { chord: 1, scale: 1 },
  setExplorerScale: (which, scale) => set(s => ({ explorerScales: { ...s.explorerScales, [which]: explorerScaleInRange(scale) } })),
  settingsWindowFrame: null,
  tempoDisplay: 'bpm',
  setTempoDisplay: tempoDisplay => set({ tempoDisplay }),
  setSettingsWindowFrame: (settingsWindowFrame) => set({ settingsWindowFrame }),

  // ── Note Editor: track solo ───────────────────────
  noteEditorSoloTrackIndex: null,
  preSoloTrackVisibility: null,
  handCheck: null,
  handCheckRev: 0,
  soloTrackForEdit: (index, opts) => {
    const s = get()
    if (s.noteEditorSoloTrackIndex === index) {
      // ── Un-solo: restore pre-solo visibility ────────────────────────────
      const restored = s.preSoloTrackVisibility
        ? s.tracks.map((t, i) => ({ ...t, visible: s.preSoloTrackVisibility![i] ?? true }))
        : s.tracks
      set({ tracks: restored, noteEditorSoloTrackIndex: null, noteEditorSoloTracks: null, preSoloTrackVisibility: null })
    } else {
      // ── Solo: snapshot visibility, hide all tracks except target ────────
      // (and the tracks edited with it). A track already soloed keeps the
      // snapshot taken before it, so the player's own eye comes back.
      const set_      = [index, ...(opts?.also ?? []).filter(i => i !== index)]
      const preSolo   = s.preSoloTrackVisibility ?? s.tracks.map(t => t.visible)
      const soloed    = s.tracks.map(t => ({ ...t, visible: set_.includes(t.index) }))
      set({ tracks: soloed, noteEditorSoloTrackIndex: index, noteEditorSoloTracks: set_, preSoloTrackVisibility: preSolo })

      // ── Jump playback to just before this track's first note — otherwise
      // soloing a track whose notes start much later than the current
      // playhead (or sit outside the currently-visible pitch range) shows an
      // apparently-empty piano roll until playback catches up on its own.
      // Skipped when keepPlayhead is set: toggling Reassign-Hands mode solos
      // the piano track as a side effect, and yanking the playhead to bar 1
      // loses the exact spot the user had paused at to fix a note. ─────────
      if (!opts?.keepPlayhead) {
        const rawTrack = (s.midi as any)?.tracks?.find((t: any) => t.index === index)
        const firstNoteTime = rawTrack?.notes?.[0]?.time
        if (typeof firstNoteTime === 'number') {
          set({ currentTime: Math.max(0, firstNoteTime - 2) })
        }
      }
    }
  },
  unsoloTrackForEdit: () => {
    const s = get()
    if (s.noteEditorSoloTrackIndex === null) return
    const restored = s.preSoloTrackVisibility
      ? s.tracks.map((t, i) => ({ ...t, visible: s.preSoloTrackVisibility![i] ?? true }))
      : s.tracks
    set({ tracks: restored, noteEditorSoloTrackIndex: null, noteEditorSoloTracks: null, preSoloTrackVisibility: null })
  },
  noteEditorSoloTracks: null,
  velocityPanelOpen: false,
  setVelocityPanelOpen: (velocityPanelOpen) => set({ velocityPanelOpen }),

  chordPrompterEnabled: false,
  chordPrompterOpen: false,
  chordSequence: [],
  setChordPrompterEnabled: (chordPrompterEnabled) => set({ chordPrompterEnabled }),
  setChordPrompterOpen: (chordPrompterOpen) => set({ chordPrompterOpen }),
  setChordSequence: (chordSequence) => set({ chordSequence }),


  // ── Demo folder visibility — persisted, default visible ───────────────────
  translationUpdates: 'download',
  setTranslationUpdates: (translationUpdates) => set({ translationUpdates }),
  lyricSongs: new Set<string>(),
  libraryTags: [],
  songTags: {},
  pinnedTags: [],
  addLibraryTag: (name) => {
    const s = useStore.getState()
    const next = addTag({ tags: s.libraryTags, songTags: s.songTags, pinned: s.pinnedTags }, name)
    if (next) set({ libraryTags: next.tags, pinnedTags: next.pinned })
    return !!next
  },
  renameLibraryTag: (from, to) => {
    const s = useStore.getState()
    const next = renameTag({ tags: s.libraryTags, songTags: s.songTags, pinned: s.pinnedTags }, from, to)
    if (next) set({ libraryTags: next.tags, songTags: next.songTags, pinnedTags: next.pinned })
    return !!next
  },
  deleteLibraryTag: (tag) => set((s) => {
    const next = deleteTag({ tags: s.libraryTags, songTags: s.songTags, pinned: s.pinnedTags }, tag)
    return { libraryTags: next.tags, songTags: next.songTags, pinnedTags: next.pinned }
  }),
  setSongsTag: (paths, tag, on) => set((s) => ({ songTags: setSongsTag(s.songTags, paths, tag, on) })),
  setPinnedTags: (pinnedTags) => set({ pinnedTags }),
  queue: EMPTY_QUEUE,
  queueAdd: (paths) => set((s) => ({ queue: addToQueue(s.queue, paths) })),
  queueRemove: (path) => set((s) => ({ queue: removeFromQueue(s.queue, path) })),
  queueMove: (from, to) => set((s) => ({ queue: moveInQueue(s.queue, from, to) })),
  queueClear: () => set({ queue: EMPTY_QUEUE }),
  queueRemoveMany: (paths) => set((s) => ({ queue: removeManyFromQueue(s.queue, paths) })),
  queueReplace: (oldPath, newPath) => set((s) => ({ queue: remapQueue(s.queue, [{ oldPath, newPath }]) })),
  queueEndAction: 'ask',
  queueViews: DEFAULT_QUEUE_VIEWS,
  setQueueView: (mode, view) => set(s => ({ queueViews: { ...s.queueViews, [mode]: view } })),
  setQueueEndAction: (queueEndAction) => set({ queueEndAction }),
  songEndedAt: 0,
  libraryWidth: LIBRARY_MIN_WIDTH,
  setLibraryWidth: (w) => set({ libraryWidth: clampLibraryWidth(w) }),

  libraryNeedsRefresh: false,
  setLibraryNeedsRefresh: (libraryNeedsRefresh) => set({ libraryNeedsRefresh }),

  libraryHighlightPath: null,
  notifyLibrarySaved: async (newFilePath) => {
    set({ libraryNeedsRefresh: true })
    const { libraryFolder } = get()
    if (!libraryFolder) return // no library open — manual refresh (once one is) is the only option anyway
    try {
      const files = await window.electronAPI.scanMidiFolder(libraryFolder)
      if (get().libraryFolder !== libraryFolder) return
      // Highlight the actual scanned row, not the path the save handler returned —
      // those can differ by drive-letter case or separator style (the file lands
      // in a pre-existing differently-cased Praxiano/ folder, say), and an exact
      // string compare in the list renderer would then match no row at all,
      // leaving the just-saved version with no amber flash and no pinned bar.
      const norm = (p: string) => p.replace(/\\/g, '/').toLowerCase()
      const match = files.find(f => norm(f.path) === norm(newFilePath))
      const highlightPath = match?.path ?? newFilePath
      set({ libraryFiles: files, libraryNeedsRefresh: false, libraryHighlightPath: highlightPath })
      setTimeout(() => {
        if (get().libraryHighlightPath === highlightPath) set({ libraryHighlightPath: null })
      }, 2500)
    } catch {
      // Rescan failed — leave libraryNeedsRefresh true so the manual button/blink stays the fallback.
    }
  },

  // ── Focus — on: hear keys, bass & drums, see only the keys; off: every
  // track's mute and eye exactly as they were before ────────────────────────
  focusActive: false,
  setTrackMuteFilter: (filtered) => set((s) => {
    if (filtered) {
      if (!s.focusActive) _focusSnapshot = new Map(s.tracks.map(t => [t.index, { muted: t.muted, visible: t.visible }]))
      return { focusActive: true, tracks: s.tracks.map(t => { const r = focusRole(t); return { ...t, muted: r === 'off', visible: r === 'keys' } }) }
    }
    const snap = _focusSnapshot
    _focusSnapshot = null
    return { focusActive: false, tracks: s.tracks.map(t => ({ ...t, ...(snap?.get(t.index) ?? { muted: false, visible: true }) })) }
  }),
  setTrackMuted: (index, muted) =>
    set((s) => ({ tracks: s.tracks.map((t) => (t.index === index ? { ...t, muted } : t)) })),
  practiceMix: null,
  setPracticeOnRoll: (index, on) => set((s) => ({ tracks: s.tracks.map(t => (t.index === index && !t.practicePart ? { ...t, practiceOnRoll: on } : t)) })),
  setPracticeTracks: (on, hands = {}) => set((s) => {
    if (on) {
      const practiceMix = s.practiceMix ?? new Map(s.tracks.map(t => [t.index, { muted: t.muted, visible: t.visible, solo: t.solo }]))
      return { practiceMix, tracks: s.tracks.map(t => hands[t.index]
        ? { ...t, practicePart: true, practiceGuide: undefined, practiceHand: hands[t.index], muted: true, visible: true, solo: false }
        : { ...t, practicePart: undefined, practiceGuide: undefined, practiceHand: undefined, practiceOnRoll: false, muted: true, visible: false, solo: false }) }
    }
    const snap = s.practiceMix
    if (!snap) return s
    return { practiceMix: null, tracks: s.tracks.map(t => {
      const { practicePart: _p, practiceGuide: _g, practiceHand: _h, practiceOnRoll: _r, ...rest } = t
      return { ...rest, ...(snap?.get(t.index) ?? {}) }
    }) }
  }),
  setPracticeSound: (hand, hearMine) => set((s) => {
    if (!s.practiceMix) return s
    // Only changed mutes or guide levels should reschedule audio and invalidate the roll.
    let tracks = s.tracks
    s.tracks.forEach((track, index) => {
      if (!track.practicePart) return
      const mine = hand === 'B' || track.practiceHand === hand
      const muted = mine && !hearMine
      const practiceGuide = mine && hearMine === 'guide' ? true : undefined
      if (track.muted === muted && track.practiceGuide === practiceGuide) return
      if (tracks === s.tracks) tracks = s.tracks.slice()
      tracks[index] = { ...track, muted, practiceGuide }
    })
    return tracks === s.tracks ? s : { tracks }
  }),

  // ── Hand labels — show LEFT/RIGHT HAND labels on the keyboard ────────────

  reflectPianoRollOnKeyboard: false,
  setReflectPianoRollOnKeyboard: (reflectPianoRollOnKeyboard) => set({ reflectPianoRollOnKeyboard }),

  showPreciseScrubTime: false,
  setShowPreciseScrubTime: (showPreciseScrubTime) => set({ showPreciseScrubTime }),

  playbarVisible: true,
  setPlaybarVisible: (playbarVisible) => set({ playbarVisible }),
  playbarDistance: 0,
  dimBelowPlaybar: true,
  setPlaybarDistance: (playbarDistance) => set({ playbarDistance: clampPlaybarDistance(playbarDistance) }),
  setDimBelowPlaybar: (dimBelowPlaybar) => set({ dimBelowPlaybar }),
  practicePlaybar: true,
  setPracticePlaybar: (practicePlaybar) => set({ practicePlaybar }),
  practiceFingering: true,
  setPracticeFingering: (practiceFingering) => set({ practiceFingering }),
  fingerHints: true,
  setFingerHints: (fingerHints) => set({ fingerHints }),
  handsApart: false,
  setHandsApart: (handsApart) => set({ handsApart }),
  rangeMode: 'auto',
  setRangeMode: rangeMode => set({ rangeMode }),
  swapSongNotes: (next) => {
    // the song's stored beat correction, as setMidi applies it (the song is already prepared)
    const raw = next._origRaw ?? next._raw
    const key = raw ? computeSongKey(raw) : null
    const corr = key ? get().tempoCorrections[key] : undefined
    if (corr) next = applyTempoCorrection(next, correctionToSong(corr, next._leadSec ?? 0))
    set({ midi: next, barStarts: (next as any)._barStarts ?? get().barStarts })
  },
  handSize: 'medium',
  footerChord: 'toPlay',
  setFooterChord: (footerChord) => set({ footerChord }),
  toPlayShows: 'chords',
  setToPlayShows: (toPlayShows) => set({ toPlayShows }),
  setHandSize: (handSize) => set({ handSize }),
  playbarOverride: null,
  keyboardTopY: null,
  floatKeyboardH: null,
  setFloatKeyboardH: (floatKeyboardH) => set({ floatKeyboardH }),
  setKeyboardTopY: (keyboardTopY) => set({ keyboardTopY }),

  graphicsQuality: 'Automatic',
  showFrameStats: false,
  hitEffectsEnabled: true,
  setHitEffectsEnabled: (hitEffectsEnabled) => set({ hitEffectsEnabled }),
  visualPreset: 'cinematic',


  selectedSoundfont: 'generaluser-gs',
  setSelectedSoundfont: (selectedSoundfont) => set({ selectedSoundfont }),

  // ── Keyboard label visibility — octave numbers and note name labels ────────
  showOctaveLabels: true,
  setShowOctaveLabels: (showOctaveLabels) => set({ showOctaveLabels }),
  showNoteNamesOnKeyboard: true,
  setShowNoteNamesOnKeyboard: (showNoteNamesOnKeyboard) => set({ showNoteNamesOnKeyboard }),

  autoCollapseDrawers: false,
  stepThroughEnabled: true,
  setStepThroughEnabled: (stepThroughEnabled) => set({ stepThroughEnabled }),
  explorerPausesPlayback: true,
  setExplorerPausesPlayback: (explorerPausesPlayback) => set({ explorerPausesPlayback }),
  mutedOnRoll: false,
  setMutedOnRoll: (mutedOnRoll) => { syncMutedOnRoll(mutedOnRoll); set({ mutedOnRoll }) },
  setAutoCollapseDrawers: (autoCollapseDrawers) => set({ autoCollapseDrawers }),

  trackVuColorEnabled: true,
  saveTrackChangesEnabled: true,
  setTrackVuColorEnabled: (trackVuColorEnabled) => set({ trackVuColorEnabled }),
  setSaveTrackChangesEnabled: (saveTrackChangesEnabled) => set({ saveTrackChangesEnabled }),

  showHandLetters: false,
  setShowHandLetters: (showHandLetters) => set({ showHandLetters }),


  rhMaxFingers: 4 as 4 | 5,
  setRhMaxFingers: (rhMaxFingers) => set({ rhMaxFingers }),
  lhMaxFingers: 4 as 4 | 5,
  setLhMaxFingers: (lhMaxFingers) => set({ lhMaxFingers }),

  // ── Transcript history — max 20 entries, oldest dropped when full ─────────
  transcriptHistory: [],
  addTranscriptEntry: (entry) => {
    const next = [entry, ...get().transcriptHistory].slice(0, 20)
    set({ transcriptHistory: next })
    window.electronAPI?.setPrefs?.({ transcriptHistory: next }).catch(() => {})
  },

  libraryFolder: null,
  libraryFiles: [],
  libraryFavourites: new Set(),
  setLibraryFiles: (libraryFiles) => set({ libraryFiles }),
  setLibraryFolderAndFiles: (libraryFolder, libraryFiles) => set({ libraryFolder, libraryFiles }),
  toggleFavourite: (path) => set((s) => {
    const next = new Set(s.libraryFavourites)
    if (next.has(path)) next.delete(path); else next.add(path)
    return { libraryFavourites: next }
  }),
  // ── Bulk favourite/unfavourite — used by "star all files in this folder" ──
  setFavourites: (paths, starred) => set((s) => {
    const next = new Set(s.libraryFavourites)
    for (const p of paths) { if (starred) next.add(p); else next.delete(p) }
    return { libraryFavourites: next }
  }),
  // ── Per-session "undo last move" map — lives in the store (not component
  // state) so it survives LibraryPanel unmounting when Settings tabs switch.
  // Never persisted; resets on app restart. ─────────────────────────────────
  lastFolderOf: new Map(),
  setLastFolderOf: (lastFolderOf) => set({ lastFolderOf }),
  // ── Persisted client-side exclusion list — file stays on disk, just hidden ─
  hiddenLibraryFiles: [],
  librarySongFirst: false,
  setLibrarySongFirst: (librarySongFirst) => set({ librarySongFirst }),
  // ── Applies old→new path pairs after a folder move/rename, so a starred or
  // hidden file doesn't silently lose that state when its path changes. ──────
  remapLibraryPaths: (pairs) => set((s) => {
    if (pairs.length === 0) return {}
    const map = new Map(pairs.map(p => [p.oldPath, p.newPath]))
    remapHistoryPaths(map)
    moveLessons(map)
    const moved = s.midi?._filePath && map.get(s.midi._filePath)
    if (s.midi && moved) {
      // A file move changes its location, while playback keeps the same song object.
      s.midi._filePath = moved
      s.midi.fileName = moved.split(/[/\\]/).at(-1) ?? s.midi.fileName
    }
    const nextFavourites = new Set(
      Array.from(s.libraryFavourites, p => map.get(p) ?? p),
    )
    const nextHidden = [...new Set(s.hiddenLibraryFiles.map(p => map.get(p) ?? p))]
    return { libraryFavourites: nextFavourites, hiddenLibraryFiles: nextHidden, songTags: remapSongTags(s.songTags, pairs), queue: remapQueue(s.queue, pairs) }
  }),
}))

// ── Samples "first time" flag on restore — anyone already on Samples has
// used it, so they never get the first-time Settings window. ─────────────
export function applySamplesIntroducedPref(
  prefs: { audioEngine?: unknown; samplesIntroduced?: unknown },
  store: { setSamplesIntroduced: (v: boolean) => void },
) {
  if (typeof prefs.samplesIntroduced === 'boolean') store.setSamplesIntroduced(prefs.samplesIntroduced)
  if (prefs.audioEngine === 'samples') store.setSamplesIntroduced(true)
}

// ── Restore persisted library on startup ──────────────────────────────────────
// SoundFont startup needs the saved output, but should not wait for a folder scan.
let audioReady: () => void
export const audioPrefsRestored = new Promise<void>(resolve => { audioReady = resolve })

// Suppress writes only during synchronous restore steps. User changes while
// the library is scanning must still be saved.
let restoringPrefs = false
async function restoreLibraryPrefs() {
  // Analysis workers import shared store helpers without a renderer bridge.
  if (typeof window === 'undefined') return
  try {
    const prefs = await window.electronAPI?.getPrefs?.()
    if (!prefs) return
    const store = useStore.getState()
    restoringPrefs = true
    // Restore the bank before starting either driver, including imported files.
    const bank = prefs.selectedSoundfont
    if (bank === 'fluidr3-gm' || bank === 'musescore-general' ||
        (typeof bank === 'string' && /^custom:[^/\\]+\.sf[23]$/i.test(bank))) store.setSelectedSoundfont(bank)
    if (prefs.soundfontDriver === 'native' && navigator.userAgent.includes('Windows'))
      useStore.setState({ soundfontDriver: 'native' })
    if (prefs.audioEngine === 'gm' || prefs.audioEngine === 'external') store.setAudioEngine(prefs.audioEngine)
    if (prefs.audioEngine === 'samples') store.setAudioEngine('samples')
    // Native (beta) is Windows-only; elsewhere fall back to Samples
    if (prefs.audioEngine === 'native') store.setAudioEngine(navigator.userAgent.includes('Windows') ? 'native' : 'samples')
    applySamplesIntroducedPref(prefs, store)
    audioReady()
    if (prefs.libraryFolder) {
      restoringPrefs = false
      const files = await window.electronAPI.scanMidiFolder(prefs.libraryFolder)
      restoringPrefs = true
      store.setLibraryFolderAndFiles(prefs.libraryFolder, files)
    }
    if (Array.isArray(prefs.libraryFavourites)) {
      store.setFavourites(prefs.libraryFavourites.filter((path: unknown) => typeof path === 'string'), true)
    }
    if (Array.isArray(prefs.hiddenLibraryFiles)) {
      useStore.setState({ hiddenLibraryFiles: prefs.hiddenLibraryFiles })
    }
    if (typeof prefs.librarySongFirst === 'boolean') {
      useStore.setState({ librarySongFirst: prefs.librarySongFirst })
    }
    if (prefs.noteNaming) store.setNoteNaming(prefs.noteNaming)
    if (prefs.sargam && typeof prefs.sargam === 'object') {
      const sa = prefs.sargam.sa, script = prefs.sargam.script
      store.setSargam({
        ...(sa === 'auto' || (Number.isInteger(sa) && sa >= 0 && sa <= 11) ? { sa } : {}),
        ...(script === 'latin' || script === 'devanagari' ? { script } : {}),
      })
    }
    if (prefs.accidentals) store.setAccidentals(prefs.accidentals)
    if (prefs.chordTrackingMode === 'auto' || prefs.chordTrackingMode === 'harmony' || prefs.chordTrackingMode === 'follow') {
      store.setChordTrackingMode(prefs.chordTrackingMode)
    } else if (prefs.chordTrackingMode === 'classic') {
      store.setChordTrackingMode('auto') // Classic removed 2026-08-31
    }
    if (prefs.chordFollowSubMode === 'group' || prefs.chordFollowSubMode === 'track') store.setChordFollowSubMode(prefs.chordFollowSubMode)
    if (typeof prefs.chordFollowGroup === 'string' || prefs.chordFollowGroup === null) store.setChordFollowGroup(prefs.chordFollowGroup)
    if (prefs.chordNamingStyle === 'abbreviation' || prefs.chordNamingStyle === 'symbol') store.setChordNamingStyle(prefs.chordNamingStyle)
    if (prefs.chordReadingMode === 'safe' || prefs.chordReadingMode === 'progressive') store.setChordReadingMode(prefs.chordReadingMode)
    if (prefs.progressionVoicing === 'roots' || prefs.progressionVoicing === 'climbing' || prefs.progressionVoicing === 'smooth') store.setProgressionVoicing(prefs.progressionVoicing)
    if (typeof prefs.masterVolume === 'number') store.setMasterVolume(prefs.masterVolume)
    if (typeof prefs.masterCompEnabled === 'boolean') store.setMasterCompEnabled(prefs.masterCompEnabled)
    if (typeof prefs.masterCompPreset === 'number') store.setMasterCompPreset(prefs.masterCompPreset)
    if (typeof prefs.autoLevelOnLoad === 'boolean') store.setAutoLevelOnLoad(prefs.autoLevelOnLoad)
    if (typeof prefs.showBarNumbers === 'boolean') store.setShowBarNumbers(prefs.showBarNumbers)
    if (typeof prefs.practiceWaitOnEntry === 'boolean') useStore.setState({ practiceWaitOnEntry: prefs.practiceWaitOnEntry })
    if (typeof prefs.practiceAutoStartWait === 'boolean') useStore.setState({ practiceAutoStartWait: prefs.practiceAutoStartWait })
    if (typeof prefs.practiceAutoLeftHand === 'boolean') useStore.setState({ practiceAutoLeftHand: prefs.practiceAutoLeftHand })
    if (typeof prefs.practiceSummaryEnabled === 'boolean') store.setPracticeSummaryEnabled(prefs.practiceSummaryEnabled)
    if (prefs.scoreOptions) useStore.setState({ scoreOptions: readScoreOptions(prefs.scoreOptions) })
    if (typeof prefs.practicePlaybar === 'boolean') store.setPracticePlaybar(prefs.practicePlaybar)
    if (typeof prefs.practiceFingering === 'boolean') store.setPracticeFingering(prefs.practiceFingering)
    if (typeof prefs.fingerHints === 'boolean') store.setFingerHints(prefs.fingerHints)
    if (typeof prefs.handsApart === 'boolean') store.setHandsApart(prefs.handsApart)
    const rangeMode = rangeModes.find(mode => mode === prefs.rangeMode)
    if (rangeMode || prefs.octaveIn === true) store.setRangeMode(rangeMode ?? 'fold')
    if (prefs.handSize === 'small' || prefs.handSize === 'medium' || prefs.handSize === 'large') store.setHandSize(prefs.handSize)
    if (prefs.footerChord === 'toPlay' || prefs.footerChord === 'youPlay') store.setFooterChord(prefs.footerChord)
    if (prefs.toPlayShows === 'chords' || prefs.toPlayShows === 'notes') store.setToPlayShows(prefs.toPlayShows)
    if (typeof prefs.saveTempoKeyChangesEnabled === 'boolean') store.setSaveTempoKeyChangesEnabled(prefs.saveTempoKeyChangesEnabled)
    if (typeof prefs.showPreciseScrubTime === 'boolean') store.setShowPreciseScrubTime(prefs.showPreciseScrubTime)
    if (prefs.tapTempoMode === 'beat' || prefs.tapTempoMode === 'bar') store.setTapTempoMode(prefs.tapTempoMode)
    if (typeof prefs.metronomeVolume === 'number') store.setMetronomeVolume(prefs.metronomeVolume)
    if (typeof prefs.countInEnabled === 'boolean') store.setCountInEnabled(prefs.countInEnabled)
    if (typeof prefs.skipEmptyBars === 'boolean') store.setSkipEmptyBars(prefs.skipEmptyBars)
    if (typeof prefs.keepDrumCountIn === 'boolean') store.setKeepDrumCountIn(prefs.keepDrumCountIn)
    if (typeof prefs.countInBars === 'number') store.setCountInBars(prefs.countInBars)
    if (prefs.tempoCorrections) store.setTempoCorrections(sanitizeCorrections(prefs.tempoCorrections))
    if (typeof prefs.tempoWarningsEnabled === 'boolean') store.setTempoWarningsEnabled(prefs.tempoWarningsEnabled)
    {
      const obj = (x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, any> : {})
      const dismissed = Object.fromEntries(Object.keys(obj(prefs.tempoWarningDismissed)).map(k => [k, true as const]))
      const cache = Object.fromEntries(Object.entries(obj(prefs.tempoTrustCache)).filter(([, v]) => v && typeof v.flagged === 'boolean' && typeof v.v === 'number'))
      const index = Object.fromEntries(Object.entries(obj(prefs.libraryTrustIndex)).filter(([, v]) => v && typeof v.songKey === 'string' && typeof v.size === 'number' && typeof v.mtime === 'number'))
      const handPlans = Object.fromEntries(Object.entries(obj(prefs.handPlans)).filter(([,v]) => validPlan(v))) as HandPlans
      const heard = Object.fromEntries(Object.entries(obj(prefs.handsHeard)).filter(([, v]) => Array.isArray(v) && v.every(x => typeof x === 'number')))
      const noticeSeen = Array.isArray(prefs.lessonNoticeSeen) ? prefs.lessonNoticeSeen.filter((x: unknown): x is string => typeof x === 'string') : []
      useStore.setState({ tempoWarningDismissed: dismissed, tempoTrustCache: cache, libraryTrustIndex: index, handPlans, handsHeard: heard, lessonNoticeSeen: noticeSeen })
    }
    if (typeof prefs.noteEditorToolbarX === 'number' && typeof prefs.noteEditorToolbarY === 'number') store.setNoteEditorToolbarPos(prefs.noteEditorToolbarX, prefs.noteEditorToolbarY)
    for (const which of ['chord', 'scale'] as const) {
      const p = prefs.explorerPositions?.[which]
      if (typeof p?.x === 'number' && typeof p?.y === 'number') store.setExplorerPosition(which, { x: p.x, y: p.y })
      if (prefs.explorerScales?.[which] !== undefined) store.setExplorerScale(which, prefs.explorerScales[which])
    }
    store.setSettingsWindowFrame(restoreFrame(prefs.settingsWindowFrame))
    if (prefs.tempoDisplay === 'bpm' || prefs.tempoDisplay === 'percent') useStore.setState({ tempoDisplay: prefs.tempoDisplay })
    if (typeof prefs.chordPrompterEnabled === 'boolean') store.setChordPrompterEnabled(prefs.chordPrompterEnabled)
    if (prefs.translationUpdates === 'download' || prefs.translationUpdates === 'wait') store.setTranslationUpdates(prefs.translationUpdates)
    {
      const tags: TagState = restoreTagState({ libraryTags: prefs.libraryTags, songTags: prefs.songTags, pinnedTags: prefs.pinnedTags })
      useStore.setState({ libraryTags: tags.tags, songTags: tags.songTags, pinnedTags: tags.pinned })
    }
    if (QUEUE_END_ACTIONS.includes(prefs.queueEndAction)) useStore.setState({ queueEndAction: prefs.queueEndAction })
    useStore.setState({ queue: restoreQueue({ queuePaths: prefs.queuePaths, queueIndex: prefs.queueIndex }), queueViews: restoreQueueViews(prefs.queueViews) })
    if (typeof prefs.libraryWidth === 'number') useStore.setState({ libraryWidth: clampLibraryWidth(prefs.libraryWidth) })
    if (typeof prefs.reflectPianoRollOnKeyboard === 'boolean') store.setReflectPianoRollOnKeyboard(prefs.reflectPianoRollOnKeyboard)
    if (typeof prefs.showHandLetters === 'boolean') store.setShowHandLetters(prefs.showHandLetters)
    if (prefs.rhMaxFingers === 4 || prefs.rhMaxFingers === 5) store.setRhMaxFingers(prefs.rhMaxFingers)
    if (prefs.lhMaxFingers === 4 || prefs.lhMaxFingers === 5) store.setLhMaxFingers(prefs.lhMaxFingers)
    if (typeof prefs.showOctaveLabels === 'boolean') store.setShowOctaveLabels(prefs.showOctaveLabels)
    if (typeof prefs.showNoteNamesOnKeyboard === 'boolean') store.setShowNoteNamesOnKeyboard(prefs.showNoteNamesOnKeyboard)
    if (typeof prefs.autoCollapseDrawers === 'boolean') store.setAutoCollapseDrawers(prefs.autoCollapseDrawers)
    if (typeof prefs.stepThroughEnabled === 'boolean') store.setStepThroughEnabled(prefs.stepThroughEnabled)
    if (typeof prefs.explorerPausesPlayback === 'boolean') store.setExplorerPausesPlayback(prefs.explorerPausesPlayback)
    if (typeof prefs.mutedOnRoll === 'boolean') store.setMutedOnRoll(prefs.mutedOnRoll)
    if (typeof prefs.trackVuColorEnabled === 'boolean') store.setTrackVuColorEnabled(prefs.trackVuColorEnabled)
    if (typeof prefs.saveTrackChangesEnabled === 'boolean') store.setSaveTrackChangesEnabled(prefs.saveTrackChangesEnabled)
    if (prefs.keyboardMode === 'docked' || prefs.keyboardMode === 'floating') store.setKeyboardMode(prefs.keyboardMode)
    if (Array.isArray(prefs.transcriptHistory)) useStore.setState({ transcriptHistory: prefs.transcriptHistory })
    if (typeof prefs.playbarVisible === 'boolean') store.setPlaybarVisible(prefs.playbarVisible)
    if (typeof prefs.playbarDistance === 'number') store.setPlaybarDistance(prefs.playbarDistance)
    if (typeof prefs.dimBelowPlaybar === 'boolean') store.setDimBelowPlaybar(prefs.dimBelowPlaybar)
    if (graphicsModes.includes(prefs.graphicsQuality)) useStore.setState({ graphicsQuality: prefs.graphicsQuality })
    if (typeof prefs.showFrameStats === 'boolean') useStore.setState({ showFrameStats: prefs.showFrameStats })
    if (typeof prefs.hitEffectsEnabled === 'boolean') store.setHitEffectsEnabled(prefs.hitEffectsEnabled)
    useStore.setState({ visualPreset: readVisualPreset(prefs) })
    // New translations are fetched in the background; nothing waits on it
    void checkTranslations({}).catch(() => {})
  } catch (e) {
    console.error('[Praxiano] restoreLibraryPrefs:', e)
  } finally {
    restoringPrefs = false
  }
}
// Settles once the saved Library and settings are back, so a file opened at
// launch (double-clicked in the system) loads with them in place
export const libraryRestored: Promise<void> = new Promise(done => {
  setTimeout(() => { void restoreLibraryPrefs().finally(() => { audioReady(); done() }) }, 500)
})

// Subscribe after restoration so loading preferences never writes them back.
// Compare Zustand's previous state directly. Holding a snapshot until the next
// tag edit could otherwise retain an entire closed song.
let _unsubLibrary: (() => void) | undefined
let _libraryDisposed = false
let _tagsTimer: ReturnType<typeof setTimeout> | undefined
let _queueTimer: ReturnType<typeof setTimeout> | undefined
let _layoutTimer: ReturnType<typeof setTimeout> | undefined
void libraryRestored.then(() => {
  if (_libraryDisposed) return
  _unsubLibrary = useStore.subscribe((state, previous) => {
    if (state.libraryTags !== previous.libraryTags || state.songTags !== previous.songTags || state.pinnedTags !== previous.pinnedTags) {
      clearTimeout(_tagsTimer)
      _tagsTimer = setTimeout(() => {
        const { libraryTags, songTags, pinnedTags } = useStore.getState()
        window.electronAPI?.setPrefs?.({ libraryTags, songTags, pinnedTags })?.catch?.(() => {})
      }, 1000)
    }
    if (state.settingsWindowFrame !== previous.settingsWindowFrame || state.libraryWidth !== previous.libraryWidth) {
      clearTimeout(_layoutTimer)
      _layoutTimer = setTimeout(() => {
        const { settingsWindowFrame, libraryWidth } = useStore.getState()
        window.electronAPI?.setPrefs?.({ settingsWindowFrame, libraryWidth })?.catch?.(() => {})
      }, 600)
    }
    // Opening a queued song from anywhere should also move the queue cursor.
    if (state.midi !== previous.midi && state.queue.paths.length) {
      const queue = followOpenSong(state.queue, (state.midi as any)?._filePath)
      if (queue !== state.queue) {
        useStore.setState({ queue }) // the nested update schedules persistence
        return
      }
    }
    if (state.queue !== previous.queue || state.queueEndAction !== previous.queueEndAction || state.queueViews !== previous.queueViews) {
      clearTimeout(_queueTimer)
      _queueTimer = setTimeout(() => {
        const { queue, queueEndAction, queueViews } = useStore.getState()
        window.electronAPI?.setPrefs?.({ queueEndAction, queuePaths: queue.paths, queueIndex: queue.index, queueViews })?.catch?.(() => {})
      }, 1000)
    }
  })
})

// ── Persist library-list state — favourites + hidden exclusions ───────────────
// Debounced 1 s; gated on libraryFolder so it only fires once a library is set.
let _favTimer: ReturnType<typeof setTimeout> | null = null
const _unsubFav = useStore.subscribe((state, previous) => {
  if (restoringPrefs || !state.libraryFolder) return
  if (state.libraryFolder === previous.libraryFolder
    && state.libraryFavourites === previous.libraryFavourites
    && state.hiddenLibraryFiles === previous.hiddenLibraryFiles
    && state.librarySongFirst === previous.librarySongFirst) return
  if (_favTimer) clearTimeout(_favTimer)
  _favTimer = setTimeout(() => {
    window.electronAPI?.setPrefs?.({
      libraryFavourites: Array.from(state.libraryFavourites),
      hiddenLibraryFiles: state.hiddenLibraryFiles,
      librarySongFirst: state.librarySongFirst,
    }).catch(() => {})
  }, 1000)
})

// ── Persist tempo-warning results — batched (2 s after the last change), not
// one full prefs rewrite per Library song while the background scan runs. ──
let _trustTimer: ReturnType<typeof setTimeout> | null = null
const _unsubTrust = useStore.subscribe((state, previous) => {
  if (restoringPrefs) return
  if (state.tempoTrustCache === previous.tempoTrustCache && state.libraryTrustIndex === previous.libraryTrustIndex) return
  if (_trustTimer) clearTimeout(_trustTimer)
  _trustTimer = setTimeout(() => {
    const s = useStore.getState()
    window.electronAPI?.setPrefs?.({ tempoTrustCache: s.tempoTrustCache, libraryTrustIndex: s.libraryTrustIndex })?.catch?.(() => {})
  }, 2000)
})

// SQLite accepts partial updates. Keep large per-song maps out of routine
// volume, display and playback changes. Only allocate a patch on a change.
const preferenceKeys = [
  'noteNaming', 'sargam', 'accidentals', 'masterVolume', 'masterCompEnabled', 'masterCompPreset',
  'autoLevelOnLoad', 'audioEngine', 'soundfontDriver', 'showBarNumbers', 'practiceWaitOnEntry',
  'practiceAutoStartWait', 'practiceAutoLeftHand', 'practiceSummaryEnabled', 'scoreOptions',
  'practicePlaybar', 'practiceFingering', 'fingerHints', 'handsApart', 'rangeMode', 'handSize',
  'toPlayShows', 'footerChord', 'saveTempoKeyChangesEnabled', 'showPreciseScrubTime',
  'tapTempoMode', 'tempoWarningsEnabled', 'tempoWarningDismissed', 'handPlans', 'handsHeard',
  'lessonNoticeSeen', 'metronomeVolume', 'countInEnabled', 'skipEmptyBars', 'keepDrumCountIn',
  'samplesIntroduced', 'countInBars', 'tempoCorrections', 'noteEditorToolbarX',
  'noteEditorToolbarY', 'explorerPositions', 'explorerScales', 'chordPrompterEnabled',
  'translationUpdates', 'reflectPianoRollOnKeyboard', 'showHandLetters', 'rhMaxFingers',
  'lhMaxFingers', 'showOctaveLabels', 'showNoteNamesOnKeyboard', 'autoCollapseDrawers',
  'stepThroughEnabled', 'explorerPausesPlayback', 'mutedOnRoll', 'trackVuColorEnabled',
  'saveTrackChangesEnabled', 'keyboardMode', 'playbarVisible', 'playbarDistance',
  'dimBelowPlaybar', 'graphicsQuality', 'showFrameStats', 'hitEffectsEnabled', 'visualPreset',
  'selectedSoundfont', 'chordTrackingMode', 'chordFollowSubMode', 'chordFollowGroup',
  'chordNamingStyle', 'chordReadingMode', 'progressionVoicing', 'tempoDisplay',
] as const satisfies readonly (keyof PraxianoStore)[]

let pendingPrefs: Record<string, unknown> | undefined
function flushPrefs() {
  const patch = pendingPrefs
  pendingPrefs = undefined
  if (patch) window.electronAPI?.setPrefs?.(patch)?.catch(() => {})
}

const _unsubPrefs = useStore.subscribe((state, previous) => {
  if (restoringPrefs || typeof window === 'undefined' || !window.electronAPI?.setPrefs) return
  for (const key of preferenceKeys) {
    if (state[key] === previous[key]) continue
    if (!pendingPrefs) {
      pendingPrefs = {}
      queueMicrotask(flushPrefs)
    }
    pendingPrefs[key] = state[key]
    if (key === 'rangeMode') pendingPrefs.octaveIn = false
  }
})

// ── Auto-collapse drawers on playback — closes both the Tracks panel and
// the Settings/Library panel while playing, restores whichever were
// actually open on pause, stop, or a new file loading. ─────────────────────
let _prevPlaybackStateForCollapse: PlaybackState | null = null
let _prevMidiForCollapse: unknown = null
let _drawersAutoCollapsed = false
let _preCollapseTrackPanelOpen = false
let _preCollapseSettingsPanelOpen = false
// Seek operations (wheel-scrub, skip buttons) force a brief real
// playing->paused->playing transition to get the audio engine to rebuild at
// the new position — without this debounce, every one of those ~20ms blips
// would restore the panels and immediately re-collapse them, visibly
// flashing open. Only actually restore if playback is still non-playing
// after the debounce window.
let _restoreTimer: ReturnType<typeof setTimeout> | null = null
const RESTORE_DEBOUNCE_MS = 150
const _unsubCollapse = useStore.subscribe((state) => {
  if (!state.autoCollapseDrawers) { _drawersAutoCollapsed = false; return }

  // Identity of the loaded FILE, not the midi object — a Tap Tempo grid swap
  // (setBeatGrid) makes a new midi object for the same file mid-playback
  const fileId = state.midi ? ((state.midi as any)._origRaw ?? (state.midi as any)._raw ?? state.midi) : null
  if (fileId !== _prevMidiForCollapse) {
    _prevMidiForCollapse = fileId
    if (_drawersAutoCollapsed) {
      if (_restoreTimer) { clearTimeout(_restoreTimer); _restoreTimer = null }
      _drawersAutoCollapsed = false
      if (_preCollapseTrackPanelOpen) state.setTrackPanelOpen(true)
      if (_preCollapseSettingsPanelOpen) state.setSettingsPanelOpen(true)
    }
  }

  if (state.playbackState !== _prevPlaybackStateForCollapse) {
    const wasPlaying = _prevPlaybackStateForCollapse === 'playing'
    const isPlaying = state.playbackState === 'playing'
    _prevPlaybackStateForCollapse = state.playbackState

    if (isPlaying) {
      if (_restoreTimer) { clearTimeout(_restoreTimer); _restoreTimer = null }
      if (!_drawersAutoCollapsed) {
        _preCollapseTrackPanelOpen = state.trackPanelOpen
        _preCollapseSettingsPanelOpen = state.settingsPanelOpen
        _drawersAutoCollapsed = true
        if (state.trackPanelOpen) state.setTrackPanelOpen(false)
        if (state.settingsPanelOpen) state.setSettingsPanelOpen(false)
      }
    } else if (wasPlaying && _drawersAutoCollapsed) {
      if (_restoreTimer) clearTimeout(_restoreTimer)
      _restoreTimer = setTimeout(() => {
        _restoreTimer = null
        if (useStore.getState().playbackState === 'playing') return // was just a blip
        _drawersAutoCollapsed = false
        if (_preCollapseTrackPanelOpen) useStore.getState().setTrackPanelOpen(true)
        if (_preCollapseSettingsPanelOpen) useStore.getState().setSettingsPanelOpen(true)
      }, RESTORE_DEBOUNCE_MS)
    }
  }
})

// ── HMR safety — this module registers module-scope useStore.subscribe()
// listeners above. Vite hot-reloading this file re-runs all of that top-level
// code without tearing down the previous run's subscriptions first, so
// repeated edits during a dev session accumulate duplicate listeners, each
// with its own stale closure state (e.g. _drawersAutoCollapsed out of sync
// with a newer copy) — fighting each other and visibly flickering panel
// open/close state. Disposing the old module's subscriptions before Vite
// swaps it in prevents that pile-up. ──────────────────────────────────────────
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    _libraryDisposed = true
    _unsubLibrary?.()
    clearTimeout(_tagsTimer)
    clearTimeout(_queueTimer)
    clearTimeout(_layoutTimer)
    if (_favTimer) clearTimeout(_favTimer)
    _unsubFav()
    _unsubTrust()
    if (_trustTimer) clearTimeout(_trustTimer)
    _unsubPrefs()
    flushPrefs()
    _unsubCollapse()
    if (_restoreTimer) clearTimeout(_restoreTimer)
  })
}

/** The open song's Tap Tempo correction in song time (stored in the file's own
 *  seconds; a song opened with its empty bars skipped runs earlier) */
export function currentCorrection(s: Pick<PraxianoStore, 'songKey' | 'tempoCorrections' | 'midi'>): SongTempoCorrection | null {
  const c = s.songKey ? s.tempoCorrections[s.songKey] : undefined
  if (!c) return null
  const lead = s.midi?._leadSec ?? 0
  return lead ? correctionToSong(c, lead) : c
}
