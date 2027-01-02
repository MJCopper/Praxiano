import assert from 'node:assert/strict'
import { useStore } from '../store'
import { createPlaybackLights, playbackKeys } from '../store/playbackKeys'
import { useLiveKeys } from '../store/liveKeys'
import { playerKey, onPlayedKey, holdKey, releaseKeys, matchKeyLight, resetNoteFeedback } from '../piano/noteLifecycle'

export function runPlaybackLightsTest() {
  let now = 0, updates = 0
  let task: { at: number; run: () => void } | undefined
  const lights = createPlaybackLights({
    now: () => now,
    schedule(run, ms) {
      assert.equal(task, undefined, 'one active release timer')
      task = { at: now + ms, run }
      return () => { task = undefined }
    },
  })
  function advance(ms: number) {
    now += ms
    if (task && task.at <= now) {
      const { run } = task
      task = undefined
      run()
    }
  }
  const input: boolean[] = []
  const offPlayer = onPlayedKey(event => input.push(event.on))
  const off = lights.keys.subscribe(() => updates++)
  let storeUpdates = 0
  const offStore = useStore.subscribe(() => storeUpdates++)
  try {
    for (const pitch of [60, 64, 67]) lights.stage(pitch, 'blue', 200)
    lights.publish()
    const chord = lights.keys.getState().activeKeys
    assert.equal(chord.size, 3)
    advance(100)
    lights.stage(60, 'blue', 300)
    lights.publish()
    assert.equal(updates, 1, 'unchanged retrigger only refreshes the deadline')
    lights.stage(61, 'orange', 10)
    lights.publish()
    advance(49)
    assert.ok(lights.keys.getState().activeKeys.has(61))
    advance(1)
    assert.ok(!lights.keys.getState().activeKeys.has(61))
    advance(50)
    assert.equal(updates, 4, 'two releases share one update')
    assert.deepEqual([...lights.keys.getState().activeKeys], [60])
    assert.equal(chord.size, 3, 'previous snapshots stay immutable')
    const beforeColor = lights.keys.getState().activeKeys
    lights.stage(60, 'orange', 300)
    lights.publish()
    assert.equal(lights.keys.getState().activeKeys, beforeColor, 'a colour change reuses the pitch set')
    advance(200)
    assert.equal(lights.keys.getState().activeKeyColors.get(60), 'orange')
    lights.clearAllKeys()
    assert.equal(task, undefined)
    assert.equal(lights.keys.getState().activeKeys.size, 0)
    lights.clearAllKeys()
    assert.equal(updates, 6, 'clearing an empty keyboard is a no-op')
    holdKey(60)
    resetNoteFeedback()
    matchKeyLight(60, 'blue', 1, 85)
    lights.stage(60, 'orange', 100)
    lights.publish()
    advance(100)
    assert.equal(useLiveKeys.getState().midiHeldColors.get(60), 'blue')
    resetNoteFeedback()
    assert.ok(useLiveKeys.getState().midiHeldKeys.has(60))
    assert.equal(useLiveKeys.getState().midiHeldColors.has(60), false)
    lights.stage(60, 'orange', 100)
    lights.publish()
    releaseKeys(60)
    assert.ok(lights.keys.getState().activeKeys.has(60))
    assert.equal(storeUpdates, 0, 'lighting never wakes unrelated application selectors')
    assert.equal(playbackKeys.getState().activeKeys.size, 0, 'independent clocks do not share keys')
    assert.deepEqual(input, [], 'playback, preview and matched lights never enter scoring')
    playerKey({ note: 60, vel: 90, at: 1, on: true, device: 'touch' })
    playerKey({ note: 60, vel: 90, at: 2, on: true, device: 'midi' })
    playerKey({ note: 60, vel: 0, at: 3, on: false, device: 'midi' }, false)
    assert.ok(useLiveKeys.getState().midiHeldKeys.has(60))
    playerKey({ note: 60, vel: 0, at: 4, on: false, device: 'touch' })
    assert.ok(!useLiveKeys.getState().midiHeldKeys.has(60))
    assert.deepEqual(input, [true, true, false, false])
  } finally {
    releaseKeys(60)
    resetNoteFeedback()
    offStore()
    offPlayer()
    off()
    lights.clearAllKeys()
  }
  return 0
}
