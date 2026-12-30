import assert from 'node:assert/strict'
import { useStore } from '../store'
import { createPlaybackLights } from './playbackLights'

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
  const off = useStore.subscribe(() => updates++)
  try {
    for (const pitch of [60, 64, 67]) lights.lightKey(pitch, 'blue', 200, false)
    const chord = useStore.getState().activeKeys
    assert.equal(chord.size, 3)
    advance(100)
    lights.lightKey(60, 'blue', 300, false)
    assert.equal(updates, 3, 'unchanged retrigger only refreshes the deadline')
    lights.lightKey(61, 'orange', 10, false)
    advance(49)
    assert.ok(useStore.getState().activeKeys.has(61))
    advance(1)
    assert.ok(!useStore.getState().activeKeys.has(61))
    advance(50)
    assert.equal(updates, 6, 'two releases share one update')
    assert.deepEqual([...useStore.getState().activeKeys], [60])
    assert.equal(chord.size, 3, 'previous snapshots stay immutable')
    lights.lightKey(60, 'orange', 300, false)
    advance(200)
    assert.equal(useStore.getState().activeKeyColors.get(60), 'orange')
    lights.clearAllKeys()
    assert.equal(task, undefined)
    assert.equal(useStore.getState().activeKeys.size, 0)
    lights.clearAllKeys()
    assert.equal(updates, 8, 'clearing an empty keyboard is a no-op')
  } finally {
    off()
    lights.clearAllKeys()
  }
  return 0
}
