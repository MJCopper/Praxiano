import { t } from '../../utils/i18n'
import type { SettingsGroupId } from '../../types'

// ── Every setting's words, once. The Settings window shows `description`;
// Setup (the drawer) shows `summary` under each name; search reads name + description +
// keywords. Controls live in defs/*.tsx, keyed by the same ids. A summary or
// description may mark **bold** words (SettingCard.tsx richText). ─────────

// `tabs`: a big group can split its cards into tabs in the Settings window
// (two cards across instead of three, so each has room). Search ignores tabs.
export interface GroupTab {
  name: string
  ids: SettingId[]
  key?: string              // to open the window on this tab (openSettingsWindow(group, key))
  columns?: 2 | 3           // cards across (default 2); 3 = one row of equal-height cards
  wide?: SettingId[]        // full-width cards under the others
  stack?: SettingId[][]     // explicit columns, top to bottom; every column ends at the same line
  aside?: string            // id of a small live readout at the right of the tab row (defs/midi.tsx TAB_ASIDES)
}
// `stack`: explicit columns for an untabbed group (top to bottom); every column ends at the same line
// `looseFirst`: with `stack`, the first column grows on its own when its card opens up
// `wide`: full-width cards under the others (as on a tab)
export interface GroupInfo { id: SettingsGroupId; name: string; intro: string; tabs?: GroupTab[]; stack?: SettingId[][]; looseFirst?: boolean; wide?: SettingId[] }

export type SettingId =
  | 'musicalInfo' | 'vstInstrument' | 'soundEngine' | 'soundFonts' | 'autoLevel'
  | 'sync'
  | 'saveTrackChanges' | 'tempoWarnings' | 'skipEmptyBars' | 'maxFingers'
  | 'scoreWriting' | 'scoreChords' | 'scoreTriplets' | 'scoreSwing' | 'scoreVoices' | 'scorePedal'
  | 'learningPreferences' | 'practiceWaitOnEntry' | 'practiceAutoStartWait' | 'practiceSummary' | 'practiceFingering' | 'scoreFingering' | 'fingerHints' | 'handsApart' | 'octaveIn' | 'handSize' | 'toPlayShows' | 'stepThrough' | 'chordPrompter' | 'closePanels' | 'handTags' | 'trackVu'
  | 'displaySystem' | 'accidentals' | 'chordTracking' | 'chordReading' | 'chordNaming'
  | 'computerKeyboard' | 'keyRange' | 'showOctaves' | 'showNoteNames' | 'reflectPianoRoll' | 'explorerPause' | 'mutedOnRoll' | 'tempoDisplay'
  | 'rollZoom' | 'barNumbers' | 'playbar' | 'graphicsQuality' | 'performanceMeter' | 'visualEffects'
  | 'fullscreen' | 'appZoom'
  | 'midiKeyboards' | 'midiReconnect' | 'liveResponse' | 'latencyOffset' | 'gmOutput' | 'touchResponse' | 'duplicateFilter'
  | 'pedalsControls' | 'delayCheck' | 'midiTools'
  | 'resetSettings' | 'devReset' | 'devFreshWindow'
  | 'keyLights' | 'devKeyboard' | 'devKeyRange' | 'devKeyLights' | 'devExplorers' | 'devClosingWarning' | 'devQueue' | 'devOpenWith' | 'devNewVersion' | 'devPracticeKeys' | 'devPianist' | 'devListen' | 'devPracticeHistory' | 'devScore' | 'devHands' | 'devShareHands' | 'devArranger' | 'devLessonArranger' | 'devChoppedNotes'

export interface SettingInfo {
  id: SettingId
  group: SettingsGroupId
  name: string
  summary: string        // one-line description shown under the name in Setup (the drawer)
  description: string    // Settings window card text (plain; a def may render a richer version)
  keywords?: string      // extra search words
}

export const GROUPS: GroupInfo[] = [
  { id: 'audio', stack: [['soundEngine', 'vstInstrument']], name: t`Audio`, intro: t`Set your audio preferences` },
  { id: 'midi', name: t`MIDI Keyboard`, intro: t`Manage your keyboards`,
    tabs: [
      { key: 'devices', name: t`Keyboards`, ids: ['midiKeyboards', 'midiReconnect'], aside: 'noKeyboards' },
      { key: 'latency', name: t`Sound & Latency`, ids: ['delayCheck', 'liveResponse', 'gmOutput'], aside: 'keyToSpeaker' },
      { key: 'touch', name: t`Touch & pedals`, ids: ['touchResponse', 'pedalsControls'] },
      { key: 'lights', name: t`Key lights`, ids: ['keyLights'] },
      { key: 'advanced', name: t`Advanced MIDI`, ids: ['latencyOffset', 'duplicateFilter'] },
    ] },
  { id: 'keyboard', name: t`Virtual Keyboard`, intro: t`Set up the keyboard` },
  { id: 'playback-editing', name: t`Playback`, intro: t`Shape playback`,
    stack: [['skipEmptyBars', 'tempoDisplay', 'tempoWarnings'], ['closePanels', 'mutedOnRoll', 'explorerPause', 'saveTrackChanges']] },
  { id: 'practice', name: t`Practice`, intro: t`Tools for practising`,
    tabs: [
      { key: 'practice-mode', name: t`Practice mode`, ids: ['practiceWaitOnEntry', 'practiceAutoStartWait', 'practiceSummary', 'toPlayShows', 'handsApart'] },
      { key: 'learning', name: t`Learning`, ids: ['learningPreferences'] },
      { key: 'guidance', name: t`Keyboard guidance`, ids: ['octaveIn', 'handTags', 'reflectPianoRoll'] },
      { key: 'fingering', name: t`Fingering`, ids: ['fingerHints', 'handSize', 'maxFingers', 'practiceFingering', 'scoreFingering'] },
      { key: 'tools', name: t`Practice tools`, ids: ['stepThrough', 'chordPrompter'] },
    ] },
  { id: 'notation', name: t`Chords & Notation`, intro: t`Read chords and notes`,
    stack: [['displaySystem', 'accidentals'], ['chordTracking', 'chordReading', 'chordNaming'], ['scoreWriting', 'scoreChords', 'scoreTriplets', 'scoreSwing', 'scoreVoices', 'scorePedal']] },
  { id: 'piano-roll', name: t`Visuals`, intro: t`Adjust the display and waterfall`,
    stack: [['visualEffects', 'playbar'], ['fullscreen', 'appZoom'], ['rollZoom', 'barNumbers', 'trackVu', 'musicalInfo']] },
  { id: 'sync', name: t`Sync`, intro: t`Connect your devices`, stack:[['sync']] },
  { id: 'advanced', name: t`Advanced`, intro: t`Performance and troubleshooting`,
    stack: [['graphicsQuality', 'performanceMeter'], ['midiTools', 'resetSettings']] },
  // Dev mode only (simAvailable) — its words are plain strings, kept out of the translations
  { id: 'devtools', name: 'Dev Tools', intro: 'Test tools, dev mode only',
    // dev mode only: grouped so a test tool is found by what it tests
    tabs: [
      { key: 'dev-keyboards', name: 'MIDI keyboards', ids: ['devKeyboard', 'devKeyRange', 'devKeyLights', 'devExplorers'] },
      { key: 'dev-practice', name: 'Practice mode', ids: ['devPracticeKeys', 'devPianist', 'devListen', 'devPracticeHistory', 'devScore', 'devHands', 'devShareHands', 'devArranger', 'devLessonArranger', 'devQueue'] },
      { key: 'dev-start', name: 'Starting over', ids: ['devFreshWindow', 'devReset'] },
      { key: 'dev-other', name: 'Other', ids: ['devClosingWarning', 'devOpenWith', 'devNewVersion', 'devChoppedNotes'] },
    ] },
]

export const SETTINGS: SettingInfo[] = [
  { id: 'musicalInfo', group: 'piano-roll', name: t`Musical information`, summary: t`Choose what you see while playing.`,
    description: t`Set keyboard information, waterfall labels, octave guides and live notation for this screen size.`,
    keywords: 'piano roll overlay staff labels notes keyboard octave guides live notation focus hide controls idle timeout' },
  // ── Audio
  { id: 'vstInstrument', group: 'audio', name: t`VST3 instrument`, summary: t`Select a Windows instrument plug-in.`,
    description: t`Scan for installed instruments, choose a channel and adjust the host settings. Activating the instrument changes the current audio output.`,
    keywords: 'vst vst3 plugin instrument scan channel host latency' },
  { id: 'soundEngine', group: 'audio', name: t`Sound engine`, summary: t`Choose where Praxiano sends your notes.`,
    description: t`Choose Basic for built-in sounds, SoundFont for sampled instruments or MIDI for a connected instrument. Windows also supports VST3.`,
    keywords: 'basic vst vst3 plugin instrument external midi loopmidi gm general midi studio samples native standard audio driver synth latency output delay exclusive shared low latency mode engine sound card soundfont sf2 sf3 download import fluid musescore generaluser' },
  { id: 'soundFonts', group: 'audio', name: t`SoundFonts`, summary: t`Select or import a sound set.`,
    description: t`Select an installed sound set, download another or import your own. All SoundFont drivers use this selection.`,
    keywords: 'soundfont sf2 sf3 download import fluid musescore generaluser' },
  { id: 'autoLevel', group: 'audio', name: t`Auto-Level on Load`, summary: t`Balances loud and quiet passages automatically.`,
    description: t`Automatically balances loud and quiet passages in a MIDI file using the Compressor's makeup gain.`,
    keywords: 'compressor volume loudness level' },
  // ── Library
  { id: 'sync', group:'sync', name:t`Personal sync`, summary:t`Keep songs and practice progress on your devices.`,
    description:t`Connect to your private Praxiano server. Preview changes before the first sync. Close an active song to receive its progress. Disconnecting keeps your local library.`, keywords:'API token docker backup server sync'},
  // ── Playback & Editing
  { id: 'tempoWarnings', group: 'playback-editing', name: t`Tempo warnings`, summary: t`Mark songs whose bar lines miss the music's beat.`,
    description: t`Marks songs whose bar lines and metronome don't match the music's steady beat — the ones Tap Tempo can fix. Shown in Menu → Playback Controls and the Library.`,
    keywords: 'tempo warning dot bpm' },
  { id: 'skipEmptyBars', group: 'playback-editing', name: t`Skip empty bars at the start`, summary: t`Start every song where the music starts.`,
    description: t`Songs that begin with silent bars open with the music on bar 1: the piano roll, bar numbers, playback, loops and step-through all start there. Your files are never changed — switch it off to see a song exactly as written. Keep drum count-ins keeps one or two bars of plain drum clicks before the music.`,
    keywords: 'empty bars silence lead-in intro start trim count-in skip' },
  { id: 'saveTrackChanges', group: 'playback-editing', name: t`Save track changes`, summary: t`Saves your Tracks panel changes with the song.`,
    description: t`The changes you make in the Tracks panel (showing or hiding tracks, keyboard lights, mute) are saved with the song: they're counted in the Edits badge and saved with your other edits.\n\nTurn it off to keep them for this session only: they aren't saved with the song, and it opens as before next time. The Playback Editor always saves what you set there.`,
    keywords: 'save track mute eye show hide lights keyboard session remember' },
  // ── Practice
  { id: 'practiceWaitOnEntry', group: 'practice', name: t`Start Practice in Wait mode`, summary: t`Set the Wait switch when you enter Practice.`,
    description: t`Start with Wait on each time you enter Practice. You can change Wait from the Practice toolbar during a session.`,
    keywords: 'practice wait default on entry' },
  { id: 'practiceAutoStartWait', group: 'practice', name: t`Auto-start songs in Wait mode`, summary: t`Get ready for the first note as soon as you select a song.`,
    description: t`When Wait is on, Practice starts waiting when you enter with a song open, select another song, or finish preparing a lesson from Practice.`,
    keywords: 'practice wait automatic start play next song library' },
  { id: 'learningPreferences', group: 'practice', name: t`Learning preferences`, summary: t`Choose lesson suggestions and mastery goals.`,
    description: t`Choose a starting level, preferred categories and targets for mastering an arrangement.`,
    keywords: 'learning guided steps recommendations lesson suggestions mastery goals accuracy speed passes categories' },
  { id: 'practiceSummary', group: 'practice', name: t`Session overview`, summary: t`A few words on how it went, after playing in practice mode.`,
    description: t`Turn on to see how it went, and what to do next, each time you stop in practice mode. Your numbers are kept either way, for Review and Progress.`,
    keywords: 'practice summary how it went report feedback progress numbers csv' },
  // ── Practice mode's score
  { id: 'scoreWriting', group: 'notation', name: t`How it's written`, summary: t`Every note as written, or rounded to read easily.`,
    description: t`As written puts every note where it falls, to the sixteenth, with triplets where the music moves in three. Simplified rounds the timing to eighths, easier to read for a song played in by hand. Praxiano chooses picks one for each song.`,
    keywords: 'score notation written simplified rounded timing quantize sixteenth eighth' },
  { id: 'scoreChords', group: 'notation', name: t`Chord names`, summary: t`The chords above the treble staff.`,
    description: t`Shows the chord names on one line above the treble staff. Main chords leaves out the passing ones; when names would crowd, the shorter ones off the beat always give way to the main harmony.`,
    keywords: 'score chords chord names symbols harmony lead sheet' },
  { id: 'scoreTriplets', group: 'notation', name: t`Triplets`, summary: t`Notes falling in three written as triplets.`,
    description: t`Turn on to write a beat whose notes fall in three as a triplet. Off, they're rounded to the nearest sixteenth or eighth.`,
    keywords: 'score triplets three tuplet' },
  { id: 'scoreSwing', group: 'notation', name: t`Swing written straight`, summary: t`Swung eighths written as plain eighths.`,
    description: t`Turn on to write a swung song in plain eighths, the way it's usually printed, with a note above the music. Off, the long-short eighths are written as they're played.`,
    keywords: 'score swing jazz straight eighths shuffle' },
  { id: 'scoreVoices', group: 'notation', name: t`Held notes as a second voice`, summary: t`A note held under moving ones gets its own stems.`,
    description: t`Turn on to write a note held under moving notes above it as a second voice, stems down. Off, every hand is one line of chords.`,
    keywords: 'score voices voice held notes stems polyphony' },
  { id: 'scorePedal', group: 'notation', name: t`Pedal marks`, summary: t`The sustain pedal under the bass staff.`,
    description: t`Turn on to show the sustain pedal from the song under the bass staff: Ped. where it starts, a notch at each change.`,
    keywords: 'score pedal sustain ped damper' },
  { id: 'toPlayShows', group: 'practice', name: t`To play`, summary: t`The chord to play next: the song's chords, or every note.`,
    description: t`What TO PLAY shows in practice mode. Chords: the song's chord where your next notes are, as the chord display reads it, steady even in fast passages. Every note: the exact notes of your part, a chord's name or a single note's, changing with every note. Right-click the chord in practice mode to see the chord you play instead, or to show its inversions on the keyboard.`,
    keywords: 'practice to play chord next notes footer' },
  { id: 'handsApart', group: 'practice', name: t`Hands apart`, summary: t`In a piano part Praxiano arranged, the hands never bump into each other.`,
    description: t`Turn on to keep your hands out of each other's way in a piano part Praxiano arranged. Where they would meet on the same keys, one of them plays an octave away.
Only while you practise: the song itself, its other versions and anything you save stay as they are. The same switch is in practice mode, under Hands.`,
    keywords: 'practice hands apart meet same key octave overlap collide easier rebuilt' },
  { id: 'octaveIn', group: 'practice', name: t`Notes beyond your keyboard`, summary: t`Adapt, skip or accompany notes outside your range.`,
    description: t`Choose how to handle notes outside your keyboard. In Wait, shift the whole keyboard automatically or follow the octave prompts. If a chord cannot fit, Praxiano plays the remaining notes. Your MIDI file stays unchanged.`,
    keywords: 'practice keyboard short range keys octave beyond reach low high 61 49 37 32 25 automatic guided shift skip accompaniment' },
  { id: 'fingerHints', group: 'practice', name: t`Suggested fingering`, summary: t`Finger numbers worked out by Praxiano where you haven't set your own.`,
    description: t`Turn on to have Praxiano suggest a finger for every note you haven't fingered yourself, from the rules piano teachers use (stay in position, the thumb under in scales, the usual chord shapes, the thumb off black keys). 1 is the thumb and 5 the little finger, in both hands.
It's only a suggestion: it can't know your hand or how the music is phrased, and it may not be the best technique for every passage. A teacher's fingering is better; your own numbers always win. Suggestions show hollow on the keyboard and grey on the score, and aren't saved with the song.`,
    keywords: 'practice fingering suggested suggest automatic fingers numbers thumb help' },
  { id: 'maxFingers', group: 'practice', name: t`Max fingers`, summary: t`How many notes of a wide chord each hand takes.`,
    description: t`How many notes of a wide chord each hand takes when Praxiano works out the hands, before the rest goes to the other hand. The left hand counts from the bottom of the chord, the right from the top.`,
    keywords: 'left right hand fingers split chord max hand assignment colours' },
  { id: 'handSize', group: 'practice', name: t`Hand size`, summary: t`How far your hand reaches, for suggested fingering.`,
    description: t`How far your hand stretches from thumb to little finger. Small: up to a 7th comfortably, an octave at most. Medium: an octave, a 9th at most. Large: a 9th, a 10th at most. Chords wider than your hand get no suggestion.`,
    keywords: 'hand size span stretch small medium large fingering' },
  { id: 'practiceFingering', group: 'practice', name: t`Finger numbers on the keyboard`, summary: t`Your finger number on each key as you play it.`,
    description: t`Show finger numbers on the keys during Practice. The thumb is 1. Hollow numbers are suggestions.`,
    keywords: 'practice fingering fingers numbers thumb keyboard keys' },
  { id: 'scoreFingering', group: 'practice', name: t`Finger numbers on the score`, summary: t`Your finger numbers above and below the notes.`,
    description: t`Show right-hand fingering above the notes and left-hand fingering below them.`,
    keywords: 'score fingering fingers numbers' },
  { id: 'stepThrough', group: 'practice', name: t`Step Through`, summary: t`Step through a song note by note with\n==←== and ==→==.`,
    description: t`Each press of ← or → (or the arrows in the keyboard bar) steps back or forward to the next note or chord, plays it, lights it and moves the playhead there. Shift jumps a whole bar.`,
    keywords: 'step through arrows next previous note chord solo transcribe learn slow' },
  { id: 'chordPrompter', group: 'practice', name: t`Chord Prompter`, summary: t`Past, current and upcoming chords during playback.`,
    description: t`Shows past, current and upcoming chords during playback. Click the prompter icon above the keyboard to show it.`,
    keywords: 'chords prompter upcoming' },
  { id: 'closePanels', group: 'playback-editing', name: t`Close panels on playback`, summary: t`Hide side panels while playing.`,
    description: t`Automatically hides the side panels during playback to give the piano roll more room. Use Fullscreen to hide navigation as well.`,
    keywords: 'drawer collapse panels presentation fullscreen' },
  { id: 'handTags', group: 'practice', name: t`Hand tags`, summary: t`Small L/R letters on hand-coloured keys.`,
    description: t`Prints a small L/R badge on hand-coloured keys, for colourblind players who can't rely on blue and orange alone.`,
    keywords: 'left right colorblind colourblind letters' },
  { id: 'trackVu', group: 'piano-roll', name: t`Track color VU meters`, summary: t`Track colour lines pulse with each track's level.`,
    description: t`Each track's colour line in the Tracks panel pulses with its playback level, without opening the Mixer Console.`,
    keywords: 'vu meter level mixer' },
  // ── Notation & Chords
  { id: 'chordTracking', group: 'notation', name: t`Chord tracking`, summary: t`Which instruments the chord display listens to.`,
    description: t`What the live chord display and the Lock-A-Chord window follow during playback: Auto (the chord instruments), Harmony (everything but drums) or Follow (one instrument or group you choose).`,
    keywords: 'auto harmony follow chord detection' },
  { id: 'chordReading', group: 'notation', name: t`Chord reading`, summary: t`How much detail to show from a brief chord.`,
    description: t`How much detail the chord display is willing to show from a brief chord.`,
    keywords: 'safe progressive chord detail' },
  { id: 'chordNaming', group: 'notation', name: t`Chord naming`, summary: t`Chord names as abbreviations or symbols.`,
    description: t`How chord qualities are written, everywhere a chord name appears: abbreviations (Cm7, Gaug) or symbols (G+, F°7).`,
    keywords: 'symbols abbreviations chord names' },
  { id: 'displaySystem', group: 'notation', name: t`Display system`, summary: t`How note names are written everywhere in Praxiano.`,
    description: t`Your preferred note-naming system for notation and labels: UK/US (C D E F G A B), EU (C D E F G A H), Solfège (Do Re Mi…),\nSargam (Sa Re Ga…, on the keyboard and piano roll, with chord names kept Western), or hide note names.`,
    keywords: 'note names english german solfege do re mi sargam sa re ga hindustani indian devanagari' },
  { id: 'accidentals', group: 'notation', name: t`Accidentals`, summary: t`Spell the black keys as sharps or flats.`,
    description: t`Your preferred spelling for the black keys: sharps (A# D# G#…) or flats (Bb Eb Ab…).`,
    keywords: 'sharps flats enharmonic black keys' },
  // ── Keyboard
  { id: 'computerKeyboard', group: 'keyboard', name: t`Computer keyboard`, summary: t`Play with letter keys.`,
    description: t`Use your computer keyboard to play notes. Change octaves or edit the keys here.`,
    keywords: 'qwerty typing layout letters octave shortcuts' },
  { id: 'keyRange', group: 'keyboard', name: t`Key range`, summary: t`Number of keys on the on-screen keyboard.`,
    description: t`Choose how many keys to display. Praxiano adjusts the view to fit a recognised USB keyboard. You can change the size at any time.`,
    keywords: 'keys 25 32 37 49 61 73 76 88 97 portable size' },
  { id: 'showOctaves', group: 'keyboard', name: t`Show octaves`, summary: t`Octave numbers (C3, C4…) on the keyboard.`,
    description: t`Display octave numbers (e.g. C3, C4, C5) on the on-screen keyboard.`,
    keywords: 'octave numbers labels' },
  { id: 'showNoteNames', group: 'keyboard', name: t`Show note names`, summary: t`Note names on the keyboard keys.`,
    description: t`Display note names on the on-screen keyboard for easier identification.`,
    keywords: 'note names labels keys' },
  { id: 'reflectPianoRoll', group: 'practice', name: t`Reflect on keyboard`, summary: t`Light the sounding notes while paused or scrubbing.`,
    description: t`While paused or scrubbing, the keyboard keeps lighting whatever notes are sounding at the playhead.`,
    keywords: 'scrub paused light keys' },
  { id: 'explorerPause', group: 'playback-editing', name: t`Explorers pause playback`, summary: t`Opening the Chords or Scales Explorer pauses the song.`,
    description: t`Opening the Chords Explorer or the Scales Explorer pauses the song, so it doesn't play over the chords you try.\nTurn it off to keep the song playing while you explore.`,
    keywords: 'pause playback explorer chords scales stop song' },
  { id: 'mutedOnRoll', group: 'playback-editing', name: t`Muted tracks stay on the roll`, summary: t`Mute silences a track but keeps its notes on the piano roll.`,
    description: t`Turn on to keep a muted track's notes on the piano roll.\nOnly the roll changes: the keyboard, step-through and the Mixer still leave muted tracks out.`,
    keywords: 'mute muted hide eye track piano roll visible silence notes keep stay' },
  { id: 'tempoDisplay', group: 'playback-editing', name: t`Tempo display`, summary: t`Show the tempo in BPM or as a speed in percent.`,
    description: t`The tempo at the top shows beats per minute, or the speed against the song's own tempo: 100 % plays it as written, 50 % at half speed.\nThe arrows and typing a value work the same way in both. Right-clicking the tempo switches it too.`,
    keywords: 'tempo bpm speed percent percentage slow down faster display readout' },
  // ── Piano Roll
  { id: 'rollZoom', group: 'piano-roll', name: t`Zoom`, summary: t`How much of the song the piano roll shows at once.`,
    description: t`How many seconds of music the piano roll shows at once — higher zoom makes the notes bigger.`,
    keywords: 'piano roll zoom seconds' },
  { id: 'barNumbers', group: 'piano-roll', name: t`Bar numbers & grid lines`, summary: t`Bar numbers and lines in the piano roll.`,
    description: t`Shows bar numbers and horizontal bar lines in the piano roll.`,
    keywords: 'bars grid lines measure numbers' },
  { id: 'playbar', group: 'piano-roll', name: t`Show playbar`, summary: t`Mark where to play each note.`,
    description: t`Raise the line above the keys to leave room for notes that have passed. Distance and dimming also apply in Practice, which has its own visibility switch. Portable keyboards always show the line.`,
    keywords: 'practice playbar distance position height gap keyboard waterfall strike hit line dim below shading notes contrast' },
  { id: 'performanceMeter', group: 'advanced', name: t`Performance meter`, summary: t`Show frame rate and input timing.`,
    description: t`Show frame rate and input timing while you play.`, keywords: 'fps diagnostics lag latency' },
  { id: 'graphicsQuality', group: 'advanced', name: t`Graphics quality`, summary: t`Balance waterfall detail and frame rate.`,
    description: t`Automatic adjusts effects and resolution while you play. Performance favours smoother scrolling. Ultra uses full display resolution.`,
    keywords: 'fps lag performance graphics quality frame rate monitor diagnostics' },
  { id: 'visualEffects', group: 'piano-roll', name: t`Waterfall effects`, summary: t`Light up the playbar as piano notes reach it.`,
    description: t`Choose a glow style for piano notes at the playbar, or select Off to disable effects.`,
    keywords: 'visual effects effect style sparks bloom subtle glow neon mist particles hit minimal classic cinematic visual presets' },
  // ── Window controls
  { id: 'fullscreen', group: 'piano-roll', name: t`Fullscreen`, summary: t`Keep the piano in view while playing.`,
    description: '',
    keywords: 'appearance F11 escape orientation landscape fullscreen display focus presentation auto hide controls delay musical information startup' },
  { id: 'appZoom', group: 'piano-roll', name: t`App Zoom`, summary: t`Make everything in Praxiano bigger or smaller.`,
    description: t`Makes everything in Praxiano bigger or smaller. Ctrl + / Ctrl − / Ctrl 0 work exactly as in a web browser. Click reset to go back to 100%.`,
    keywords: 'appearance zoom scale size bigger smaller ctrl' },
  // ── MIDI Keyboard
  { id: 'midiKeyboards', group: 'midi', name: t`Keyboards`, summary: t`Which connected keyboards Praxiano listens to.`,
    description: t`Every MIDI keyboard connected by USB, with a light that flashes as you play it. Listen to all of them, or only the ones you tick. Menu → Audio & MIDI → Input devices shows the one you’re playing. The first time you plug one in, Praxiano asks for its lowest and highest key, so the on-screen keyboard can match it.`,
    keywords: 'bluetooth pairing midi keyboard usb device controller connect input port range keys lowest highest 25 32 37 49 61 73 76 88 97 portable measure' },
  { id: 'midiReconnect', group: 'midi', name: t`Reconnect automatically`, summary: t`Pick a keyboard up again when it's plugged back in.`,
    description: t`A keyboard you unplug and plug back in is picked up again straight away. When off, it waits until you press Rescan.`,
    keywords: 'reconnect rescan unplug plug usb' },
  { id: 'liveResponse', group: 'midi', name: t`Playing live`, summary: t`How quickly a key you play is heard.`,
    description: t`How quickly the keys you play are heard depends on the sound engine and the sound card.`,
    keywords: 'latency delay lag responsiveness buffer low latency balanced stable crackle exclusive auto usb' },
  { id: 'latencyOffset', group: 'midi', name: t`Audio delay offset`, summary: t`Line the screen up with what you hear.`,
    description: t`Praxiano measures how late your sound output plays and lights keys, counts in and reads taps to match. If it still feels off — Bluetooth headphones, or General MIDI played through an external instrument — shift it here. This moves the picture, not the sound: no setting can make a note arrive sooner.`,
    keywords: 'latency delay offset compensation sync bluetooth calibrate' },
  { id: 'gmOutput', group: 'midi', name: t`General MIDI sound`, summary: t`Play General MIDI through Praxiano or an external instrument.`,
    description: t`General MIDI plays through Praxiano's own synth. Choose a connected instrument here to hear it through a digital piano's or sound module's own sounds instead.`,
    keywords: 'gm general midi output port device sound module digital piano external' },
  { id: 'touchResponse', group: 'midi', name: t`Touch response`, summary: t`How your playing strength turns into loudness.`,
    description: t`Soft makes gentle playing louder. Softer gives light touches an extra boost. Hard requires a firmer touch. Fixed plays every note at one level.\nYou can also ignore very light touches and cap the loudest.`,
    keywords: 'velocity curve sensitivity touch softer soft hard fixed minimum maximum dynamics' },
  { id: 'duplicateFilter', group: 'midi', name: t`Double-note filter`, summary: t`Ignore a key that accidentally sounds twice.`,
    description: t`Some keyboards now and then send one key press twice in a row — a worn key contact, for example.\nRepeats of the same key closer together than this are ignored.`,
    keywords: 'duplicate double trigger repeat filter glitch' },
  { id: 'pedalsControls', group: 'midi', name: t`Pedals & controls`, summary: t`Sustain pedal, wheels and key pressure from your keyboard.`,
    description: t`A keyboard can't tell Praxiano which pedals and controls it has, so each one shows as detected the first time you use it.\nSwitch any of them off to have Praxiano ignore it.`,
    keywords: 'sustain pedal sostenuto soft pitch bend modulation wheel aftertouch pressure expression volume' },
  { id: 'delayCheck', group: 'midi', name: t`Delay check`, summary: t`How long the trip from your key to the speaker takes.`,
    description: t`Play a few notes: Praxiano shows how long each part of the trip from your key to the speaker takes on this computer.\nSave a log to send along with a bug report.`,
    keywords: 'latency delay diagnostic measure test log export performance report' },
  { id: 'midiTools', group: 'advanced', name: t`Reset & repair`, summary: t`Fix hanging notes or a confused keyboard.`,
    description: t`Clear stuck notes releases all keys and pedals. Reset MIDI input reconnects your keyboards.`,
    keywords: 'stuck hanging notes reset panic all notes off reconnect defaults' },
  { id: 'keyLights', group: 'midi', name: t`Key lights`, summary: t`Light the song's notes on a keyboard with lighted keys.`,
    description: t`Some keyboards, like many Yamaha, Casio and Akai models, PartyKeys and The ONE Smart Piano, have keys that light up. If you have one, turn this on to light the song's notes on it while a song plays, as the on-screen keyboard does: shown tracks only, never the keys you press yourself. In practice mode it lights only the notes you play, a moment before each one, and while the song waits for you, the keys it waits for until you play them.`,
    keywords: 'key lights led lighted keys light guide yamaha ez casio partykeys ipiano one smart piano led plus vangoa led strip akai channel roli lumi illuminated' },

  // ── Dev Tools (dev mode only): plain strings, kept out of the translations
  { id: 'devKeyboard', group: 'devtools', name: 'Simulated keyboards', summary: 'Plug in a pretend keyboard and play it.',
    description: 'Plug a simulated USB keyboard in and out, and play chords, runs, pedals, wheels and the awkward cases (a double key, unplugging mid-note) through the same path as a real one.',
    keywords: 'dev test simulator midi keyboard plug' },
  { id: 'devKeyLights', group: 'devtools', name: 'Key lights', summary: 'Light the keys of a simulated keyboard.',
    description: 'Plug in a simulated keyboard, PartyKeys included, choose how its lights are driven, light a chord or the Try it scale, and see the last messages Praxiano sent it. Session only, nothing saved.',
    keywords: 'dev test key lights led partykeys sysex lighted keyboard' },
  { id: 'devPracticeKeys', group: 'devtools', name: 'Play without a keyboard', summary: 'Clicks and computer keys play in practice mode.',
    description: 'In practice mode, clicking the on-screen keys or the computer keyboard plays the simulated keyboard, so Praxiano hears it as your playing. Session only, nothing saved.',
    keywords: 'dev test practice play computer keys click qwerty' },
  { id: 'devPianist', group: 'devtools', name: 'Virtual pianist', summary: 'Plays your part in practice mode, well or badly.',
    description: 'Plays your part on the simulated keyboard while practice mode plays: spot on, early, late, wrong or missed notes, hesitating, rolled chords or the right hand only. Session only, nothing saved.',
    keywords: 'dev test practice pianist virtual play part' },
  { id: 'devLessonArranger', group: 'devtools', name: 'Lesson arranger cases', summary: 'Open the Lesson arranger, with a pretend fault.',
    description: 'Opens the Lesson arranger on the open song. A pretend fault (doubled notes, hands no one can play, a Guitar Pro file) shows what the arranger says and offers for it. Also: pretend step 3 was heard to the end, start it over, show the first-lesson notice again. Session only, nothing saved.',
    keywords: 'dev test lesson arranger prepare hands piano part' },
  { id: 'devListen', group: 'devtools', name: 'Praxiano listens', summary: 'Show what Praxiano heard in practice mode.',
    description: 'A panel in practice mode lists right, missed and extra notes live, per hand, and how early or late, to check what Praxiano heard against what was played. Session only, nothing saved.',
    keywords: 'dev test practice listen match right missed extra' },
  { id: 'devPracticeHistory', group: 'devtools', name: 'Session panel', summary: 'The words after playing, and the practice numbers kept per song.',
    description: 'Shows the words for made-up takes without playing, the numbers kept for the open song, and forgets them. Saves nothing new.',
    keywords: 'dev test practice summary history words csv forget' },
  { id: 'devScore', group: 'devtools', name: 'The score', summary: 'How the practice score reads the song.',
    description: 'Shows how the score in practice mode was written from the song (grid, key, simplified or not) and switches between score and piano roll and the ways of writing it. Saves nothing.',
    keywords: 'dev test practice score notation staff sheet music vexflow' },
  { id: 'devHands', group: 'devtools', name: 'Hand reading', summary: 'Compare Praxiano v3 with the hand-placement rules alone.',
    description: 'Inspect changes in hand assignments and confidence for the open song. View background analysis and cached readings.',
    keywords: 'dev test hands hand model neural network engine left right split confidence sure' },
  { id: 'devShareHands', group: 'devtools', name: 'Save hands from the Library', summary: 'One file with the piano notes and hands of every song whose hands are known.',
    description: 'Goes through the Library and saves one file: the piano notes of each song that comes as two hands, the hand of each note, and the file name. Players do not see this in 2.0 (20. 12.); a version that sends the hands by itself is planned for later.',
    keywords: 'dev share hands data improve hand reading model left right export' },
  { id: 'devArranger', group: 'devtools', name: 'The arranger', summary: "Rebuild the open song's piano part, easier to play or with the tune on top.",
    description: "Rebuilds the open song's piano part, easier to play (no doubled notes, no stretch past an octave, three keys at once per hand at most) or with the song's tune on top of the right hand. A song with no piano is built from the band. Opens the result in place of the song, not saved. Back reopens the file.",
    keywords: 'dev test arranger arrange rebuild easier simplify merge band tracks two hands melody tune vocal bass chords strum lesson' },
  { id: 'devKeyRange', group: 'devtools', name: 'Keyboard range', summary: 'The lowest-and-highest-key pop-up.',
    description: 'Shows the pop-up that asks a new keyboard for its lowest and highest key, for a pretend keyboard: any key counts, from a real or simulated keyboard or the buttons. Nothing is saved; only the on-screen keyboard size changes, as it would for real.',
    keywords: 'dev test keyboard range keys lowest highest measure size' },
  { id: 'devExplorers', group: 'devtools', name: 'Explorers hear your keyboard', summary: 'Hold chords into an open Explorer.',
    description: 'Opens the Chords or Scales Explorer and holds five chords one after another, as if played on a keyboard: root position, an inversion, an Extended-only chord and notes that make no chord.',
    keywords: 'dev test explorer chord scale listen' },
  { id: 'devClosingWarning', group: 'devtools', name: 'Closing warning', summary: 'Show the unsaved-changes warning.',
    description: 'Shows the warning Praxiano gives when it closes with unsaved changes to a song, without changing a song or closing anything.',
    keywords: 'dev test unsaved changes warning close' },
  { id: 'devQueue', group: 'devtools', name: 'Practice queue', summary: 'Make the open song end now.',
    description: 'Acts as if the open song just ended, to see what the queue does next. Works when the open song is the queue\'s current one.',
    keywords: 'dev test queue song end next' },
  { id: 'devOpenWith', group: 'devtools', name: 'Double click', summary: 'Open a song as the system would.',
    description: 'Opens a song exactly as a double click on a MIDI file in the system would, through the same path.',
    keywords: 'dev test open with double click file association' },
  { id: 'devNewVersion', group: 'devtools', name: 'New version dot', summary: 'Preview the dot on the update button.',
    description: 'Shows the new-version indicator beside the update button.',
    keywords: 'dev test update dot' },
  { id: 'devChoppedNotes', group: 'devtools', name: 'Chopped notes', summary: 'Chop long notes into short ones, to try joining them.',
    description: 'In the open Note Editor, chops every long note into sixteenths (to try Join notes) or into very short ones (to try the Lesson arranger), as a damaged file would arrive. One undo step; nothing is saved unless you press Save.',
    keywords: 'dev test chop join merge split notes editor' },
  { id: 'devFreshWindow', group: 'devtools', name: 'Start fresh', summary: 'Praxiano starts again like a new install.',
    description: 'Closes this window and starts Praxiano with its own empty memory, made new each time. Your everyday memory is never touched.',
    keywords: 'dev test fresh install new install first start clean profile window' },
  { id: 'devReset', group: 'devtools', name: 'Reset Library', summary: 'Forget the Library and what is tied to it, part by part.',
    description: 'Only in a fresh Praxiano (Start fresh). Forgets the Library folder and its readings, tags and favourites, the playlist, tapped tempos and practice history, the parts you tick, after asking. Song files are never touched; a copy goes to Reset backups first.',
    keywords: 'dev test reset library forget tags favourites playlist tempos practice history wipe clear' },
  // ── Reset
  { id: 'resetSettings', group: 'advanced', name: t`Reset settings`, summary: t`Every option back to how Praxiano starts.`,
    description: t`Restores the default settings.
Your Library, tags, favourites, tapped tempos, playlist and practice history stay. Turn on Forget my keyboards too to have Praxiano meet your keyboards anew.`,
    keywords: 'reset restore defaults default factory settings start over clear preferences options' },
]

export const SETTING_BY_ID = Object.fromEntries(SETTINGS.map(s => [s.id, s])) as Record<SettingId, SettingInfo>
