import { useStore } from '../../store'
import { createMeterReader } from './meterFrame'

type State = ReturnType<typeof useStore.getState>
type Frame = ReturnType<ReturnType<typeof createMeterReader>>
type Panel = 'mixerOpen' | 'trackPanelOpen'
type Listener = (frame: Frame) => void

// Each visible panel samples the same frame, regardless of its strip count.
const panels: Record<Panel, Set<Listener>> = { mixerOpen: new Set(), trackPanelOpen: new Set() }
let read: ReturnType<typeof createMeterReader> | undefined
let unsubscribe: (() => void) | undefined

function publish(panel: Panel, s: State, prev: State) {
  const listeners = panels[panel]
  if (!listeners.size || !s[panel] || s.playbackState !== 'playing' || !s.midi) return
  if (prev[panel] && prev.currentTime === s.currentTime && prev.tracks === s.tracks &&
      prev.midi === s.midi && prev.playbackState === s.playbackState) return
  const frame = read!(s.midi.tracks, s.tracks, s.currentTime)
  for (const receive of listeners) receive(frame)
}

export function subscribeMeters(receive: Listener, panel: Panel = 'mixerOpen') {
  const sample = read ??= createMeterReader()
  unsubscribe ??= useStore.subscribe((s, prev) => {
    publish('mixerOpen', s, prev)
    publish('trackPanelOpen', s, prev)
  })
  panels[panel].add(receive)
  const s = useStore.getState()
  if (s[panel] && s.playbackState === 'playing' && s.midi)
    receive(sample(s.midi.tracks, s.tracks, s.currentTime))
  return () => {
    panels[panel].delete(receive)
    if (!panels.mixerOpen.size && !panels.trackPanelOpen.size) {
      unsubscribe?.()
      unsubscribe = read = undefined
    }
  }
}

type Meter = { level: number; draw: (level: number) => void }
const moving = new Set<Meter>()
let pending: number | undefined

function tick() {
  for (const meter of moving) {
    meter.level = Math.max(0, meter.level - 0.013)
    if (!meter.level) moving.delete(meter)
    meter.draw(meter.level)
  }
  pending = moving.size ? requestAnimationFrame(tick) : undefined
}

// Track strips and mixer faders share a single callback until the last decay.
export function subscribeChannelMeter(index: number, panel: Panel, draw: Meter['draw']) {
  const meter = { level: 0, draw }
  const stop = subscribeMeters(({ levels }) => {
    const next = levels.get(index)
    if (next === undefined || (!next && !meter.level)) return
    meter.level = next
    moving.add(meter)
    if (pending === undefined) pending = requestAnimationFrame(tick)
  }, panel)
  if (!moving.has(meter)) draw(0)
  return () => {
    stop()
    moving.delete(meter)
    if (!moving.size && pending !== undefined) {
      cancelAnimationFrame(pending)
      pending = undefined
    }
  }
}
