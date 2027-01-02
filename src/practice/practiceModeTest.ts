import { registerQueueOpener } from '../utils/queueControl'
import { PianoEngine } from '../piano/PianoEngine'
import { activeExports } from '../audio/exportState'
import {visit} from '../components/Workspace/navigation'
import { lessonSteps, prepareLessonStep } from './guidedPractice'
import { drainHitEffects, onHitEffect, pushHitEffect } from '../utils/hitEffectQueue'
import { currentSession } from './session'
import { playTouchNote } from '../hooks/useMidiInput'
import { shiftedInput, useRangeCue } from './rangePlan'
import { foldRange, targetRange } from '../utils/keyView'
import { useStore, playerTrackFlags } from '../store'
import { shiftMidiRange, useMidiSettings } from '../store/midiSettings'
import type { ParsedMidi, ParsedNote, TrackState } from '../types'
import { applySongDefaults, usePractice, practiceGate, enterPractice, leavePractice, setBand, setBandPreset, setHearMine, speedPercent, setSpeedPercent, startTrial } from './practiceMode'
import { isShown } from '../utils/trackShown'
import { currentMatcher, onWaitHit, useListen, useWaiting } from './listen'
import { pauseWaiting, startWaiting } from './waiting'
import { useKeyFingers } from './keyFingers'
import { backToPractice, rememberPracticePlace } from './editRoundTrip'

const notes = (hand: 'L' | 'R', from: number): ParsedNote[] =>
  Array.from({ length: 60 }, (_, i) => ({ midi: from + (i % 8), time: i * 0.5, duration: 0.4, velocity: 0.7, trackIndex: 0, hand, handConfidence: 0.95 } as ParsedNote))
const track = (index: number, group: string, over: Partial<TrackState> = {}): TrackState => ({
  index, name: group, gmName: group, trackName: group, program: 0, group, isDrum: false, color: '#888', colorSource: 'default',
  muted: false, solo: false, visible: true, showOnKeyboard: true, volume: 100, pan: 64, chorus: 0, reverb: 0, ...over,
})

export async function runPracticeModeTest(): Promise<number> {
  const previous = window.electronAPI
  if (!previous) Object.assign(window, { electronAPI: { getPrefs: async () => ({}), setPrefs: async () => {} } })
  try {
    return await checkPracticeMode()
  } finally {
    if (!previous) Reflect.deleteProperty(window, "electronAPI")
  }
}

async function checkPracticeMode(): Promise<number> {
  console.group('[practiceMode] self-check')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }
  check(useStore.getInitialState().practiceAutoStartWait, 'Wait auto-start is enabled by default')

  // a song: the piano split into its two hands, a bass the player had muted, strings hidden
  const midi = { fileName: 'Song.mid', _handsApproved: true, duration: 10, tracks: [
    { index: 0, name: 'Piano LH', notes: notes('L', 40) },
    { index: 1, notes: notes('L', 30) },
    { index: 2, notes: notes('R', 60) },
    { index: 3, name: 'Piano RH', notes: notes('R', 70) },
  ] } as unknown as ParsedMidi
  const tracks = [track(0, 'piano', { trackName: 'Piano LH' }), track(1, 'bass', { muted: true }), track(2, 'ensemble', { visible: false }), track(3, 'piano', { trackName: 'Piano RH' })]
  useStore.setState({ midi, tracks, noteEditorActive: false, focusActive: false, practiceMix: null,
    keyboardSize: 37 as any, keyboardOctave: 1, keyboardMode: 'floating', bpm: 120, originalBpm: 120, metronomeEnabled: true })
  useMidiSettings.setState({ devices: [] })

  // ── The gate ──
  check(practiceGate().ok, 'ready song without MIDI: open')
  useMidiSettings.setState({ devices: [{ key: 'k', name: 'Keys', connected: true, portIds: ['p'] }] })
  check(practiceGate().ok, `ready song, keyboard in: open (${JSON.stringify(practiceGate())})`)
  useMidiSettings.setState({ devices: [{ key: 'v', name: 'loopMIDI', connected: true, portIds: ['p'], virtual: true }] })
  check(practiceGate().ok, 'a virtual MIDI port does not block Practice')
  useMidiSettings.setState({ devices: [{ key: 'k', name: 'Keys', connected: true, portIds: ['p'] }] })

  // ── In ──
  check(enterPractice() && usePractice.getState().active, 'enters')
  {
    // First entry starts with the whole band, both hands, and Wait enabled.
    const p = usePractice.getState(), band = useStore.getState().tracks.filter(t => !t.practicePart)
    check(p.way === 'practise' && p.hand === 'B' && !p.hearMine && p.waitOn && band.every(t => !t.muted), 'first time: band, Play along, both hands, Wait on, guide audio off')
  }
  // from here on, the right hand practised alone, the band out
  usePractice.setState({ way: 'practise', hand: 'R', hearMine: false, waitOn: false })
  setBandPreset('piano')
  let s = useStore.getState()
  const [left, bass, strings, right] = s.tracks
  check(left.practiceHand === 'L' && right.practiceHand === 'R', 'each hand track knows its hand')
  check(right.muted && isShown(right, false), 'right hand practised: silent but shown')
  check(!left.muted && isShown(left, false), 'the left hand plays along, shown')
  const piano = right
  check(bass.muted && !bass.visible && strings.muted && !strings.visible, 'the band: muted and hidden')
  check(s.keyboardSize === 37 && s.keyboardMode === 'docked', 'a 37-key keyboard stays 37, docked')
  check(playerTrackFlags(bass).muted === true && playerTrackFlags(strings).visible === false && playerTrackFlags(piano).muted === false,
    'for saving, every track counts as the player left it')

  setBand(true)
  s = useStore.getState()
  check(!s.tracks[1].muted && !s.tracks[2].muted && s.tracks[3].muted, 'one click brings the band in; your hand stays silent')
  check(!isShown(s.tracks[1], false), 'the band is heard, not shown')
  setHearMine(true)
  check(useStore.getState().tracks[3].muted && !useStore.getState().tracks[0].muted, 'guide plays independently of the backing track')
  setHearMine(false)
  usePractice.setState({ hand: 'L' })
  s = useStore.getState()
  check(s.tracks[0].muted && !s.tracks[3].muted, 'left hand practised: the right plays along')
  usePractice.setState({ hand: 'B' })
  s = useStore.getState()
  check(s.tracks[0].muted && s.tracks[3].muted, 'both hands: both silent')
  usePractice.setState({ hand: 'R', way: 'wait' })
  s = useStore.getState()
  check(s.tracks[0].muted && s.tracks[3].muted, 'Wait for me is always both hands')
  usePractice.setState({ way: 'practise' })

  // ── Ways of playing ──
  setSpeedPercent(60)
  check(speedPercent() === 60, 'Practise: any tempo')
  usePractice.setState({ way: 'wait' })
  check(speedPercent() === 100 && !useStore.getState().metronomeEnabled, "Wait for me: the song's own tempo, no metronome")
  usePractice.setState({ way: 'perform', level: 2 })
  setSpeedPercent(50)
  check(speedPercent() === 80, 'Performance level 2: at most 20 % slower')
  usePractice.setState({ way: 'practise', level: 1 })

  // ── Out ──
  leavePractice()
  s = useStore.getState()
  check(!usePractice.getState().active && !s.practiceMix, 'leaves')
  check(!s.tracks[0].muted && s.tracks[1].muted && !s.tracks[2].visible && !s.tracks[3].muted && s.tracks[0].practicePart === undefined && s.tracks[3].practiceHand === undefined, 'every track exactly as before')
  check(s.keyboardSize === (37 as any) && s.keyboardOctave === 1 && s.keyboardMode === 'floating', 'keyboard size, octave and floating back')
  check(s.bpm === 120 && s.metronomeEnabled === true, 'tempo and metronome back')

  for (const keyboardSize of [32,61,73,76,88,97] as const) {
    useStore.setState({keyboardSize, currentTime: 2})
    usePractice.setState({view:'letters'})
    check(enterPractice() && useStore.getState().keyboardSize===keyboardSize &&
      useStore.getState().currentTime===2 && usePractice.getState().view==='letters',
      'entering practice preserves range, position and view at '+keyboardSize+' keys')
    usePractice.setState({hand:'R',waitOn:true})
    visit('today')
    visit('player')
    check(usePractice.getState().active && usePractice.getState().view==='letters' &&
      usePractice.getState().hand==='R' && usePractice.getState().waitOn && useStore.getState().currentTime===2,
      'Home returns to the same practice context at '+keyboardSize+' keys')
    visit('today')
    visit('practise')
    check(usePractice.getState().active && usePractice.getState().hand==='R','Practice resumes the suspended hand')
    visit('play')
    check(!usePractice.getState().active,'Play leaves practice')
  }
  usePractice.setState({view:'roll'})
  useStore.setState({keyboardSize:37,currentTime:0})
  // a song with three pianos can't be practised; one mixed piano track needs preparing first
  useStore.setState({ tracks: [track(0, 'piano'), track(1, 'piano'), track(2, 'piano'), track(3, 'bass')] })
  check((practiceGate() as any).reason === 'too-many', 'three pianos: closed')
  useStore.setState({ midi: { fileName: 'One.mid', duration: 10, tracks: [{ index: 0, notes: [...notes('L', 40), ...notes('R', 70)] }] } as unknown as ParsedMidi, tracks: [track(0, 'piano')] })
  check((practiceGate() as any).reason === 'prepare', 'one piano track with both hands: Prepare for practice first')
  // a piano part all in one hand: prepared first (22. 11.) …
  useStore.setState({ midi: { fileName: 'Tune.mid', duration: 10, tracks: [{ index: 0, notes: notes('R', 70) }] } as unknown as ParsedMidi, tracks: [track(0, 'piano')] })
  check((practiceGate() as any).reason === 'prepare', 'a piano track all in one hand: Prepare for practice first')
  // … unless you set every note's hand yourself: then practised with that hand, always
  useStore.setState({ midi: { fileName: 'Tune.mid', duration: 10, tracks: [{ index: 0, notes: notes('R', 70).map(n => ({ ...n, handSource: 'manual' })) }] } as unknown as ParsedMidi, tracks: [track(0, 'piano')] })
  check(practiceGate().ok && (practiceGate() as any).onlyHand === 'R', 'a right-hand tune you checked: ready, right hand only')
  usePractice.setState({ way: 'practise', hand: 'L' })
  check(enterPractice() && usePractice.getState().onlyHand === 'R', 'enters with the right hand only')
  check(useStore.getState().tracks[0].muted && useStore.getState().tracks[0].practiceHand === 'R', 'the tune is yours: silent, shown')
  usePractice.setState({ waitOn: true })
  useStore.setState({ midi: { ...midi, fileName: 'Next lesson.mid' }, tracks })
  check(usePractice.getState().active && usePractice.getState().songReady && usePractice.getState().waitOn &&
    useStore.getState().tracks.filter(track => track.practicePart).length === 2,
  'opening another lesson keeps Practice and Wait active and prepares the new tracks')
  const unprepared = { fileName: 'Unprepared.mid', duration: 10, tracks: [{ index: 0, notes: notes('R', 70) }] } as unknown as ParsedMidi
  useStore.setState({ midi: unprepared, tracks: [track(0, 'piano')] })
  check(usePractice.getState().active && !usePractice.getState().songReady && usePractice.getState().notReady === 'prepare',
    'opening a song that needs preparation keeps Practice open')
  leavePractice()
  check(usePractice.getState().onlyHand === null && !useStore.getState().tracks[0].muted, 'leaving puts it back')

  // The Clementi prelude starts at C5, then D5. C5 is the top of a C3–C5 controller.
  const rightHand = [72, 74, 76].map((midi, index) => ({ ...notes('R', 72)[0], midi, time: index * 0.25, handSource: 'manual', finger: index + 1 }))
  const shortLesson = { fileName: 'Short keyboard.mid', _filePath: '/Library/Short keyboard.mid', _handsApproved: true, duration: 1,
    tracks: [{ index: 0, notes: rightHand }] } as unknown as ParsedMidi
  useMidiSettings.setState({ activeDevice: 'k', keyRanges: {} })
  useStore.setState({ midi: shortLesson, tracks: [track(0, 'piano')], keyboardSize: 25, keyboardOctave: 0, currentTime: 0, practiceFingering: true })
  const { explorerPausesPlayback, scaleExplorerOpen, chordExplorerOpen } = useStore.getState()
  const paused = useStore.getState().playbackState
  try {
    for (const scale of [true, false]) {
      useStore.setState({ explorerPausesPlayback: true, scaleExplorerOpen: scale, chordExplorerOpen: !scale })
      PianoEngine.togglePlayback()
      check(!PianoEngine.transport().canToggle && useStore.getState().playbackState === paused,
        'an explorer that owns playback blocks the shared controls')
    }
  } finally { useStore.setState({ explorerPausesPlayback, scaleExplorerOpen, chordExplorerOpen }) }
  const exportsBefore = activeExports.getState()
  try {
    activeExports.setState(exportsBefore + 1)
    PianoEngine.togglePlayback()
    check(!PianoEngine.transport().canToggle && useStore.getState().playbackState === paused, 'offline export blocks playback')
  } finally { activeExports.setState(exportsBefore) }
  check(PianoEngine.transport().canToggle, 'playback is available again after export')
  check(enterPractice(), 'starts a short lesson with a 25-key layout')
  usePractice.setState({ waitOn: true })
  startWaiting()
  check(useRangeCue.getState().cue?.mode === 'auto' && useRangeCue.getState().cue?.upcoming === 1,
    'Wait defaults to automatic octave shift on a fresh setup')
  usePractice.setState({waitOn:false})
  useStore.setState({playbackState:'playing',currentTime:0})
  useStore.setState({currentTime:.22})
  check(!useWaiting.getState().holding && shiftedInput(62) === 74 &&
    currentMatcher()!.expected[1].midi === 74, 'continuous Auto shifts at song tempo without folding D5')
  useStore.setState({playbackState:'paused',currentTime:0})
  usePractice.setState({waitOn:true})
  startWaiting()
  const playStep = (midi: number) => {
    const matcher = currentMatcher()!
    const wait = useWaiting.getState()
    const outcome = matcher.playStep({ midi, time: wait.at! }, wait.step)
    useListen.setState({ recent: [outcome] })
    return outcome.kind
  }
  for (const mode of ['skip', 'accompany', 'auto', 'guided'] as const) {
    useStore.getState().setRangeMode(mode)
    check(useWaiting.getState().holding, mode + ' keeps Wait armed')
    if (mode === 'skip' || mode === 'accompany') {
      check(currentMatcher()!.coverage(0, 1).unreachable === 2, mode + ' excludes both high notes')
      continue
    }
    check(useRangeCue.getState().cue?.upcoming === 1, mode + ' previews the shift before advancing')
    check(playStep(72) === 'hit' && useRangeCue.getState().cue?.octave === 1, mode + ' shifts for D5')
    check(targetRange(useStore.getState()).min === 60 && useStore.getState().keyboardOctave === 0,
      mode + ' shifts the view without changing calibration')
    pauseWaiting()
    check(!useWaiting.getState().holding && targetRange(useStore.getState()).min === 60,
      mode + ' pause preserves the shifted view')
    startWaiting()
    check(useRangeCue.getState().cue?.previous === 0, mode + ' resume preserves the pending shift')
    if (mode === 'guided') check(playStep(62) === 'extra' && useWaiting.getState().at === 0.25, 'guided rejects unshifted input')
    check(playStep(shiftedInput(mode === 'auto' ? 62 : 74)) === 'hit', mode + ' accepts the original pitch')
    useStore.setState({loopRegionActive:true,loopStart:.25,loopEnd:.75})
    const positions: number[] = []
    const off = useRangeCue.subscribe(s => positions.push(s.cue?.octave ?? 0))
    check(playStep(76) === 'hit' && useWaiting.getState().at === .25, mode + ' repeats shifted loop')
    off()
    check(!positions.includes(0) && useRangeCue.getState().cue?.octave === 1,
      mode + ' loop does not briefly reset to centre')
    useStore.setState({loopRegionActive:false,loopStart:null,loopEnd:null,currentTime:0})
    startWaiting()
  }
  useStore.getState().setRangeMode('fold')
  check(playStep(72) === 'hit' && useWaiting.getState().at === 0.25, 'Wait advances from C5 to the D step')
  check(useKeyFingers.getState().fingers.get(62) === 2 && !useKeyFingers.getState().fingers.has(74),
    'finger number follows the folded D onto the playable key')
  check(playStep(62) === 'hit' && useWaiting.getState().at === 0.5, 'a 25-key layout accepts D4 for the out-of-range D5')
  useMidiSettings.setState({ keyRanges: { k: { low: 49, high: 73 } } })
  check(useWaiting.getState().holding && playStep(64) === 'hit', 'measuring the controller during Wait keeps the current step armed')
  useStore.setState({ loopRegionActive: true, loopStart: 0.25, loopEnd: 0.75 })
  check(startWaiting() && useWaiting.getState().at === 0.25, 'Wait starts at the first step in the loop')
  const activeMidi = useStore.getState().midi
  const activeSession = currentSession().session
  useStore.getState().remapLibraryPaths([{ oldPath: '/Library/Short keyboard.mid', newPath: '/Library/Practice/Short keyboard.mid' }])
  check(useStore.getState().midi === activeMidi && currentSession().session === activeSession &&
    currentSession().song === '/Library/Practice/Short keyboard.mid' && useWaiting.getState().at === 0.25,
    'moving the open song keeps the current take and Wait cue and updates the history path')
  for (let pass = 0; pass < 2; pass++) {
    check(playStep(62) === 'hit' && useWaiting.getState().at === 0.5, 'Wait advances inside the loop')
    check(playStep(64) === 'hit' && useWaiting.getState().at === 0.25, 'Wait restarts at the first step after completing the loop')
  }
  const shortRounds = currentSession().session?.takes.filter(take => take.passage?.kind === 'loop') ?? []
  check(shortRounds.length >= 2 && shortRounds.slice(-2).every(take => take.coverage?.complete && take.counts.hit === 2),
    'each short Wait loop saves a completed take in its selected range')
  PianoEngine.stopPlayback()
  check(!useWaiting.getState().holding && useStore.getState().currentTime === 0.25 &&
    useStore.getState().playbackState === 'paused', 'Stop releases Wait and returns to the loop start')
  check(PianoEngine.toggleGuided() === 'ok' && usePractice.getState().lesson?.step === 'listen',
    'guided practice starts from the same transport')
  check(PianoEngine.toggleGuided() === 'ok' && !usePractice.getState().lesson, 'guided practice exits in place')
  usePractice.setState({ autoAdvance: true })
  check(prepareLessonStep('wait') && startWaiting(), 'start guided Wait loop')
  for (let pass = 0; pass < 2; pass++) {
    playStep(62)
    playStep(64)
    await Promise.resolve()
    check(usePractice.getState().lesson?.step === (pass ? 'slow' : 'wait'), 'guide advances once after two clean loops')
  }
  usePractice.setState({ autoAdvance: false })
  useStore.setState({ playbackState: 'stopped', loopRegionActive: false, loopStart: null, loopEnd: null })
  leavePractice()

  const audioEngine = useStore.getState().audioEngine
  useStore.setState({ midi, tracks, currentTime: 0, audioEngine: 'external', practiceAutoLeftHand: true })
  useMidiSettings.setState({ externalConnected: true, activeDevice: '', keyRanges: {} })
  check(enterPractice(), 'enters two-hand practice with Auto left hand enabled')
  usePractice.setState({ waitOn: true, hand: 'B' })
  check(startWaiting() && !!currentMatcher()?.expected.length && currentMatcher()!.expected.every(note => note.hand === 'R'),
    'Auto left hand waits only for the right-hand part')
  const hits: number[] = []
  const offHit = onWaitHit(time => hits.push(time))
  const offEffects = onHitEffect(() => {})
  pushHitEffect(60, '#e8a027')
  check(drainHitEffects().length === 0, 'practice accompaniment does not flash')
  const expected = currentMatcher()!.expected[useWaiting.getState().step[0]]
  playTouchNote(20, true)
  playTouchNote(20, false)
  check(hits.length === 0, 'a wrong key does not cue the left hand')
  check(drainHitEffects().length === 0, 'a wrong Wait key does not flash')
  playTouchNote(expected.midi, true)
  playTouchNote(expected.midi, false)
  offHit()
  const flashes = drainHitEffects()
  check(flashes.length === 1 && flashes[0].midi === expected.midi && flashes[0].matchedTime === expected.time, 'the matched Wait key flashes once')
  offEffects()
  check(hits.length === 1 && hits[0] === expected.time, 'a correct right-hand key cues the left hand at the written attack')
  useStore.setState({ practiceAutoLeftHand: false })
  const finishedRight = currentSession().session?.takes.at(-1)
  check(finishedRight?.hand === 'R' && finishedRight.wait && finishedRight.counts.hit === 1
    && finishedRight.counts.extra === 1 && finishedRight.coverage?.complete === false,
    'switching out of Auto left hand saves the partial take as one right-hand hit and one wrong key')
  check(useWaiting.getState().holding && currentMatcher()!.expected.some(note => note.hand === 'L'),
    'switching Auto left hand off during Wait restores both hands')
  usePractice.setState({ hand: 'L' })
  const leftCue = currentMatcher()!.expected[useWaiting.getState().step[0]]
  playTouchNote(leftCue.midi, true)
  playTouchNote(leftCue.midi, false)
  usePractice.setState({ hand: 'B' })
  check(currentSession().session?.takes.at(-1)?.hand === 'L',
    'switching from left to both hands closes the old take as left-hand practice')
  useStore.setState({ practiceAutoLeftHand: true })
  check(prepareLessonStep('listen') && !currentMatcher() && useStore.getState().tracks.filter(t => t.practicePart).every(t => !t.muted),
    'listening plays both hands with scoring suspended')
  check(prepareLessonStep('left') && startWaiting() && currentMatcher()!.expected.length > 0 &&
    currentMatcher()!.expected.every(note => note.hand === 'L'), 'guided left practice scores only the left hand')
  check(prepareLessonStep('right') && startWaiting() && currentMatcher()!.expected.every(note => note.hand === 'R'),
    'guided right practice scores only the right hand')
  check(prepareLessonStep('wait') && startWaiting() && currentMatcher()!.expected.some(note => note.hand === 'L') &&
    currentMatcher()!.expected.some(note => note.hand === 'R'), 'guided two-hand Wait overrides Auto left')
  check(prepareLessonStep('slow') && !usePractice.getState().waitOn && speedPercent() === 50, 'slow practice starts at half speed')
  check(prepareLessonStep('ramp') && usePractice.getState().ramp && speedPercent() === 60, 'guided ramp starts at 60%')
  check(prepareLessonStep('perform') && usePractice.getState().way === 'perform' && speedPercent() === 100,
    'guided performance returns to full speed')
  check(useStore.getState().practiceAutoLeftHand, 'guided practice preserves the Auto left preference')
  check(lessonSteps('L').join() === 'listen,wait,slow,ramp,tempo,perform', 'single-hand lessons skip hand separation')
  useStore.setState({ practiceAutoLeftHand: false })
  usePractice.setState({ way: 'practise', level: 1, waitOn: true, hearMine: true })
  leavePractice()
  useStore.setState({ midi: shortLesson, tracks: [track(0, 'piano')], currentTime: 0, audioEngine })
  useMidiSettings.setState({ externalConnected: false, activeDevice: 'k' })

  useStore.setState({ practiceWaitOnEntry: false })
  check(enterPractice() && !usePractice.getState().waitOn, 'the entry preference can start with Wait off')
  usePractice.setState({ waitOn: true })
  useStore.setState({ practiceAutoStartWait: true, midi: { ...shortLesson, fileName: 'Auto start lesson.mid' },
    tracks: [track(0, 'piano')], currentTime: 0, playbackState: 'stopped' })
  await Promise.resolve()
  check(useWaiting.getState().holding && useWaiting.getState().at === 0, 'selecting a new song automatically waits for the first note')
  leavePractice()
  useStore.setState({ practiceWaitOnEntry: true, currentTime: 0, playbackState: 'paused' })
  check(enterPractice(), 'enters Practice with a song already selected')
  await Promise.resolve()
  check(useWaiting.getState().holding && useWaiting.getState().at === 0, 'entering Practice with a song already open auto-starts Wait')
  const firstCue = useWaiting.getState().step
  PianoEngine.libraryPractice()
  await Promise.resolve()
  check(useWaiting.getState().step === firstCue, 'Library Practice leaves a live cue alone')
  pauseWaiting()
  await Promise.resolve()
  check(!useWaiting.getState().holding, 'manual pause stays paused without a new Practice request')
  PianoEngine.libraryPractice()
  await Promise.resolve()
  check(useWaiting.getState().holding, 'Library song details re-arms a paused lesson')
  pauseWaiting()
  await PianoEngine.trySongInPractice(shortLesson._filePath!)
  check(useWaiting.getState().holding, 'folder shortcut and file info re-arm the loaded song')
  pauseWaiting()
  PianoEngine.practice()
  await Promise.resolve()
  check(useWaiting.getState().holding, 'Practice navigation re-arms an active paused lesson')
  pauseWaiting()
  useStore.setState({ practiceAutoStartWait: false })
  PianoEngine.libraryPractice()
  await PianoEngine.trySongInPractice(shortLesson._filePath!)
  check(!useWaiting.getState().holding, 'Library re-entry respects disabled auto-start')
  useStore.setState({ practiceAutoStartWait: true })
  usePractice.setState({ waitOn: false })
  leavePractice()
  check(enterPractice() && usePractice.getState().waitOn, 'Wait on entry overrides a remembered off choice')
  check(prepareLessonStep('perform'), 'enter guided performance after remembering continuous play')
  applySongDefaults()
  check(usePractice.getState().way === 'practise' && usePractice.getState().waitOn, 'returning to manual practice defaults to Wait')
  check(prepareLessonStep('slow') && !usePractice.getState().waitOn, 'guided slow step uses continuous play')
  useStore.setState({ midi: { ...shortLesson, fileName: 'Another library lesson.mid' }, currentTime: 0, playbackState: 'stopped' })
  await Promise.resolve()
  check(usePractice.getState().waitOn && useWaiting.getState().holding,
    'switching Library songs keeps Wait on and auto-starts the new lesson')
  usePractice.setState({ waitOn: false })
  leavePractice()
  registerQueueOpener(async () => 'cancelled')
  await PianoEngine.trySongInPractice('/Library/Cancelled.mid')
  registerQueueOpener(null)
  useStore.setState({ midi: { ...shortLesson, _filePath: '/Library/Cancelled.mid' } })
  await Promise.resolve()
  check(!usePractice.getState().active, 'cancelled Library action does not start Practice on a later open')
  useStore.setState({ midi: unprepared, tracks: [track(0, 'piano')], currentTime: 0, playbackState: 'paused' })
  check(enterPractice(true) && usePractice.getState().waitOn && !usePractice.getState().songReady,
    'an unprepared song opens the practice prompt with Wait enabled')
  await Promise.resolve()
  check(!useWaiting.getState().holding, 'an unprepared song waits for the player to choose how to practise')
  check(startTrial(), 'Play it as it is prepares the original song')
  await Promise.resolve()
  check(usePractice.getState().waitOn && useWaiting.getState().holding && useWaiting.getState().at === 0
    && useStore.getState().playbackState === 'paused', 'Play it as it is keeps Wait on and silently arms the first note')
  leavePractice()
  useStore.setState({ practiceWaitOnEntry: false })
  check(enterPractice(true) && startTrial(), 'Play it as it is also opens with Wait disabled')
  await Promise.resolve()
  check(!usePractice.getState().waitOn && !useWaiting.getState().holding, 'auto-start does not arm a trial with Wait off')
  leavePractice()
  useStore.setState({ midi: shortLesson, tracks: [track(0, 'piano')], practiceWaitOnEntry: true })
  useStore.setState({ practiceAutoStartWait: false })

  useMidiSettings.setState({ activeDevice: 'k', keyRanges: { k: { low: 53, high: 77 } } })
  const measured = foldRange(useStore.getState())
  check(measured?.min === 53 && measured.max === 77, 'the displayed range uses an exact F-to-F 25-key measurement')
  shiftMidiRange('k', 1)
  const shifted = foldRange(useStore.getState())
  check(shifted?.min === 65 && shifted.max === 89, 'controller octave shift moves the measured range by twelve notes')

  check(enterPractice(), 're-enters Practice for external output test')
  usePractice.setState({ waitOn: true })
  useStore.setState({ audioEngine: 'external', currentTime: 0 })
  useMidiSettings.setState({ externalConnected: false })
  check(startWaiting() && !useWaiting.getState().holding, 'Wait stays paused without an external MIDI output')
  useMidiSettings.setState({ externalConnected: true })
  check(startWaiting() && useWaiting.getState().holding, 'Wait starts with a connected external MIDI output')
  useMidiSettings.setState({ externalConnected: false })
  check(!useWaiting.getState().holding, 'losing the external port stops Wait')
  leavePractice()
  useStore.setState({ audioEngine: 'gm' })

  useStore.setState({ practiceAutoStartWait: true, currentTime: 0, playbackState: 'paused' })
  rememberPracticePlace('prepare')
  await backToPractice()
  check(usePractice.getState().active && useWaiting.getState().holding,
    'returning from lesson preparation automatically starts Wait')
  leavePractice()
  useStore.setState({ practiceAutoStartWait: false })

  console.log(`${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}
