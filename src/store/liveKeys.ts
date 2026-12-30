import { create } from 'zustand'

// Note attacks and releases must not run every song, library and settings
// selector. Keep input synchronous for the matcher and independent of
// playback lights, including when a live and a scheduled note overlap.
export const useLiveKeys = create<{
  midiHeldKeys: Set<number>
  midiHeldColors: Map<number, string>
}>(() => ({ midiHeldKeys: new Set(), midiHeldColors: new Map() }))
