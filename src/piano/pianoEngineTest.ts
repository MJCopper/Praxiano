import { playerView, workspaceLayout } from './workspace'
import { liveTimeline } from '../components/PianoRoll/liveTimeline'
import { livePalette, noteHalo, notePalette, keyLight, ORANGE_SOURCE, WHITE_KEY_BLUE } from './noteVisuals'
import { HAND_LH_CSS, HAND_RH_CSS, displayHand } from '../utils/handColors'
import assert from 'node:assert/strict'
import { usePractice } from '../practice/practiceMode'
import { useReview } from '../practice/reviewState'
import { playPassage } from '../practice/review'
import { useStore } from '../store'
import { useLiveKeys } from '../store/liveKeys'
import { drainHitEffects, onHitEffect, pushHitEffect } from '../utils/hitEffectQueue'
import { PianoEngine } from './PianoEngine'
import { practiceControls, guideAudio, matchPlayer, takeRunning, pianoMode, tempoRatio, transportAction } from './mode'

export async function runPianoEngineTest() {
  const initial = useStore.getState()
  const practice = usePractice.getState()
  const review = useReview.getState()
  const live = useLiveKeys.getState()
  const off = onHitEffect(() => {})
  try {
    const view = { v0: 12, vw: 50 }
    const live = livePalette(60, view)
    assert.equal(livePalette(60, { ...view }), live, 'same visible pitch reuses its palette')
    assert.notEqual(livePalette(60, { ...view, vw: 25 }).body, live.body)
    assert.equal(livePalette(61, view), notePalette(WHITE_KEY_BLUE, true))
    for (const [hand, source] of [[HAND_LH_CSS, ORANGE_SOURCE], [HAND_RH_CSS, WHITE_KEY_BLUE]] as const) {
      const black = notePalette(source, true)!
      assert.equal(keyLight(hand, true), '#' + black.halo.toString(16))
      assert.equal(keyLight(hand, false), '#' + (notePalette(source, false)?.body ?? source).toString(16))
      assert.equal(noteHalo(source, true), black.halo)
      const track = hand === HAND_LH_CSS ? '#F17A35' : '#579FE4'
      assert.equal(keyLight(track, true), keyLight(hand, true))
      assert.equal(keyLight(track, false), keyLight(hand, false))
    }
    assert.equal(displayHand({ hand: 'R' }, true, true, { practiceOnRoll: true }), undefined)
    assert.equal(displayHand({ hand: 'R' }, true, true, { practicePart: true, practiceHand: 'L' }), 'L')
    assert.equal(PianoEngine.current().name, 'free')
    const free = PianoEngine.transport()
    assert.equal(free.usable, false)
    assert.equal(free.canToggle, false)
    assert.equal(PianoEngine.toggleGuided(), 'prepare')
    assert.equal(free.wait, false)
    useStore.setState({ currentTime: .01 })
    assert.equal(PianoEngine.transport(), free, 'position updates keep the same toolbar snapshot')
    useStore.setState({ currentTime: 0 })
    PianoEngine.togglePlayback()
    assert.equal(useStore.getState().playbackState, initial.playbackState)
    assert.equal(tempoRatio(60, 120), .5)
    assert.equal(tempoRatio(90, 0), 1)
    assert.equal(tempoRatio(NaN, 120), 1)
    assert.equal(transportAction(true, true, true, true, true), 'cancelCountIn')
    assert.equal(transportAction(false, true, true, null, false), 'releaseWait')
    assert.equal(transportAction(false, true, false, false, true), 'playReview')
    assert.equal(transportAction(false, true, false, true, false), 'pauseReview')
    assert.equal(transportAction(false, false, true, true, false), 'play')
    assert.equal(transportAction(false, false, false, null, true), 'pause')
    const p = { ...practice, active: true, songReady: true, waitOn: true, hearMine: true }
    assert.equal(playerView('split', true, false, false).current, 'score')
    assert.equal(playerView('split', false, false, false).current, 'split')
    for (const compact of [true, false]) {
      for (const choice of ['score', 'keyboard', 'video', 'letters', 'split'] as const) {
        const trial = playerView(choice, compact, true, false)
        assert.equal(trial.current, 'roll')
        assert.deepEqual(trial.choices, ['roll', 'pdf'])
        assert.equal(playerView(choice, compact, true, true).current, 'pdf')
      }
    }
    for (const mode of [pianoMode(true, practice), pianoMode(true, p), pianoMode(true, p, true)]) {
      assert.equal(workspaceLayout(mode, 'split', true, false, false, false).surface, 'song')
      assert.equal(workspaceLayout(mode, 'score', true, false, false, false).surface, 'overlay')
      assert.equal(workspaceLayout(mode, 'pdf', true, false, false, true).surface, 'song')
      assert.equal(workspaceLayout(mode, 'pdf', true, false, false, false).surface, 'overlay')
      assert.equal(workspaceLayout(mode, 'score', true, true, false, false).surface, 'song')
    }
    assert.equal(workspaceLayout(free.mode, 'score', false, false, false, false).surface, 'live')
    assert.equal(workspaceLayout(free.mode, 'score', false, false, true, false).surface, 'overlay')
    const timeline = liveTimeline()
    timeline.start({ current: null }, new Set([60, 61]))
    timeline.sync(new Set([61]))
    assert.equal(timeline.count, 2, 'the released trail remains visible')
    timeline.reset()
    assert.equal(timeline.sync(new Set([62])), false, 'inactive timeline ignores song input')
    timeline.start({ current: null }, new Set([61]))
    assert.equal(timeline.count, 1, 'returning to Free Play retains only currently held notes')
    timeline.reset()
    // Repeated bursts can exceed the trail cap between two display frames.
    // An older held note survives eviction, then expires only after release.
    timeline.start({ current: null }, new Set([60]))
    const chord = new Set([60, 61, 62, 63, 64])
    const held = new Set([60])
    for (let i = 0; i < 100; i++) {
      timeline.sync(chord)
      timeline.sync(held)
    }
    assert.equal(timeline.count, 256)
    timeline.configure({ h: 100, speed: 100, lo: 60, fold: null, keyView: { v0: 0, vw: 3 },
      layout: Array.from({ length: 5 }, (_, x) => ({ x, width: 1 })), hitEffectsEnabled: true })
    const drawn: number[] = []
    const bars = { incremental: false, draw: ({ x }: { x: number }) => drawn.push(x), end() {} } as unknown as Parameters<typeof timeline.draw>[0]
    timeline.draw(bars, performance.now() + 3000, true)
    assert.deepEqual(drawn, [0])
    timeline.sync(new Set())
    timeline.draw(bars, performance.now() + 3000, true)
    assert.equal(timeline.count, 0)
    timeline.reset()
    assert.equal(pianoMode(true, practice).name, 'play')
    assert.equal(pianoMode(true, p).clock, 'player')
    assert.equal(pianoMode(true, p, true).clock, 'song')
    assert.equal(pianoMode(true, p, true).scoring, false)
    assert.equal(pianoMode(true, p, true).accompaniment, false)
    assert.equal(pianoMode(true, p).accompaniment, true)
    assert.equal(pianoMode(false, practice).handGuide, false)
    assert.equal(pianoMode(true, { ...p, way: 'perform' }).clock, 'song')
    assert.equal(pianoMode(true, { ...p, way: 'wait', waitOn: false }).clock, 'player')
    assert.deepEqual(practiceControls({ way: 'perform', level: 2 }), { limits: { min: 80, max: 100 }, metronome: false })
    assert.ok(matchPlayer(p))
    assert.ok(takeRunning(p, true, false, false))
    assert.ok(takeRunning(p, false, true, false), 'waiting for a key keeps the take open')
    assert.ok(!takeRunning(p, false, false, false))
    assert.ok(!takeRunning(p, true, true, true), 'review never contributes to a take')
    assert.ok(!takeRunning({ ...p, songReady: false }, true, false, false))
    assert.ok(!takeRunning({ ...p, active: false }, true, false, false))
    assert.ok(!matchPlayer({ ...p, songReady: false }))
    assert.ok(!guideAudio(p))
    assert.ok(guideAudio({ ...p, waitOn: false }))
    useStore.setState({ practiceWaitOnEntry: true, hitEffectsEnabled: true })
    assert.ok(PianoEngine.practice())
    assert.ok(PianoEngine.practice(), 'Repeated entry is idempotent')
    assert.equal(PianoEngine.current().name, 'practice')
    assert.ok(PianoEngine.transport().wait)
    assert.equal(PianoEngine.transport().mode, PianoEngine.current())
    assert.equal(await PianoEngine.freePlay(), false)
    useReview.setState({ open: true })
    playPassage()
    assert.equal(PianoEngine.transport().action, 'pauseReview')
    PianoEngine.stopPlayback()
    assert.equal(PianoEngine.transport().action, 'playReview')
    await Promise.resolve()
    assert.equal(useStore.getState().playbackState, 'paused', 'a cancelled review cannot restart playback')
    useReview.setState(review)
    useLiveKeys.setState({ midiHeldKeys: new Set([61]), midiHeldColors: new Map([[61, '#318aff']]) })
    pushHitEffect(61, '#318aff', true)
    PianoEngine.toggleWait()
    assert.equal(useStore.getState().practiceWaitOnEntry, false)
    assert.equal(PianoEngine.current().clock, 'song')
    assert.equal(useLiveKeys.getState().midiHeldColors.size, 0)
    assert.ok(useLiveKeys.getState().midiHeldKeys.has(61))
    assert.deepEqual(drainHitEffects(), [])
    PianoEngine.playMode()
    assert.equal(PianoEngine.current().name, 'free')
    assert.equal(useStore.getState().keyboardMode, initial.keyboardMode)
    assert.ok(PianoEngine.practice())
    assert.equal(PianoEngine.transport().wait, false, 'manual Wait off survives re-entry')
    PianoEngine.toggleWait()
    assert.equal(useStore.getState().practiceWaitOnEntry, true)
    PianoEngine.playMode()
    assert.ok(PianoEngine.practice())
    assert.equal(PianoEngine.transport().wait, true, 'manual Wait on survives re-entry')
    PianoEngine.playMode()
    useStore.getState().setPracticeTracks(true)
    const mix = useStore.getState().practiceMix
    assert.ok(mix)
    assert.equal(PianoEngine.current().name, 'free', 'temporary mixer routing never changes the workspace mode')
    useStore.getState().setPracticeTracks(true)
    assert.equal(useStore.getState().practiceMix, mix)
    useStore.getState().setMidi(null)
    assert.equal(useStore.getState().practiceMix, null, 'unloading drops the previous song mix')
  } finally {
    off()
    useReview.setState(review)
    PianoEngine.playMode()
    usePractice.setState(practice)
    useLiveKeys.setState(live)
    useStore.setState(initial)
  }
  return 0
}
