import assert from 'node:assert/strict'
import { useStore } from '../../store'
import { selectTracks } from '../../store/selectTracks'
import type { ParsedMidi, TrackState } from '../../types'
import { subscribeChannelMeter } from './mixerSelectors'

export function runMixerSelectorsTest() {
  const previous = useStore.getState()
  const raf = globalThis.requestAnimationFrame, cancel = globalThis.cancelAnimationFrame
  const frames = new Map<number, FrameRequestCallback>()
  let id = 0
  globalThis.requestAnimationFrame = cb => { frames.set(++id, cb); return id }
  globalThis.cancelAnimationFrame = key => { frames.delete(key) }
  function tick() {
    const callbacks = [...frames.values()]
    frames.clear()
    for (const cb of callbacks) cb(0)
  }
  const tracks = [{ index: 3, volume: 0.5, muted: false }] as TrackState[]
  const midi = { tracks: [{ index: 3, notes: [{ time: 1, duration: 2, velocity: 1, midi: 65 }] }] } as ParsedMidi
  let projections = 0
  const signature = selectTracks(list => { projections++; return list.map(t => t.index) })
  for (let i = 0; i < 120; i++) signature({ tracks })
  assert.equal(projections, 1)
  signature({ tracks: tracks.slice() })
  assert.equal(projections, 2)
  const stop: Array<() => void> = []
  try {
    useStore.setState({ tracks, midi, currentTime: 0, playbackState: 'playing', mixerOpen: false, trackPanelOpen: true })
    const row: number[] = [], mixer: number[] = []
    stop.push(subscribeChannelMeter(3, 'trackPanelOpen', level => row.push(level)))
    stop.push(subscribeChannelMeter(3, 'mixerOpen', level => mixer.push(level)))
    assert.equal(frames.size, 0)
    useStore.setState({ currentTime: 1 })
    tick()
    assert.equal(row.at(-1), 0.487)
    assert.deepEqual(mixer, [0])
    useStore.setState({ mixerOpen: true, currentTime: 1.1 })
    tick()
    assert.equal(row.at(-1), mixer.at(-1))
    useStore.setState({ currentTime: 4 })
    for (let i = 0; i < 50; i++) tick()
    assert.equal(row.at(-1), 0)
    assert.equal(frames.size, 0)
    useStore.setState({ currentTime: 1 })
    assert.equal(frames.size, 1, 'track and mixer share a single frame')
    const extra = Array.from({ length: 64 }, () => subscribeChannelMeter(3, 'mixerOpen', () => {}))
    stop.push(...extra)
    assert.equal(frames.size, 1, 'adding strips does not schedule additional frames')
    tick()
    assert.equal(row.at(-1), 0.487)
    assert.equal(mixer.at(-1), 0.487)
  } finally {
    for (const unsubscribe of stop) unsubscribe()
    globalThis.requestAnimationFrame = raf
    globalThis.cancelAnimationFrame = cancel
    useStore.setState(previous)
  }
  assert.equal(frames.size, 0)
  return 0
}
