import { useStore } from '../../store'
import { createMeterReader } from './meterFrame'

type State = ReturnType<typeof useStore.getState>
type Frame = ReturnType<ReturnType<typeof createMeterReader>>
let read: ReturnType<typeof createMeterReader> | undefined
let listeners = 0

export function subscribeMeters(receive: (frame: Frame) => void, panel: 'mixerOpen' | 'trackPanelOpen' = 'mixerOpen') {
  const sample = read ??= createMeterReader()
  listeners++
  function update(s: State, prev?: State) {
    if (!s[panel] || s.playbackState !== 'playing' || !s.midi) return
    if (prev?.[panel] && prev.currentTime === s.currentTime && prev.tracks === s.tracks &&
        prev.midi === s.midi && prev.playbackState === s.playbackState) return
    receive(sample(s.midi.tracks, s.tracks, s.currentTime))
  }
  update(useStore.getState())
  const unsubscribe = useStore.subscribe(update)
  return () => {
    unsubscribe()
    if (--listeners === 0) read = undefined
  }
}

// Both the track colour strip and the mixer fader use the same decay.
// Render once on mount, then sleep between notes once the decay ends.
export function subscribeChannelMeter(index: number, panel: 'mixerOpen' | 'trackPanelOpen', draw: (level: number) => void) {
  let level = 0
  let pending: number | undefined
  function tick() {
    level = Math.max(0, level - 0.013)
    draw(level)
    pending = level > 0 ? requestAnimationFrame(tick) : undefined
  }
  const unsubscribe = subscribeMeters(({ levels }) => {
    const next = levels.get(index)
    if (next === undefined) return
    level = next
    if (pending === undefined) pending = requestAnimationFrame(tick)
  }, panel)
  if (pending === undefined) tick()
  return () => {
    unsubscribe()
    if (pending !== undefined) cancelAnimationFrame(pending)
  }
}
