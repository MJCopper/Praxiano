import { GuideWindow } from './guideWindow'
import { displayFoldRange, foldIntoRange } from '../utils/keyView'
import { create } from 'zustand'
import { useStore } from '../store'
import { usePractice, practisedHand } from './practiceMode'
import { refreshGuide, currentMatcher, useListen, useWaiting } from './listen'
import { FINGER_VERSION } from '../utils/fingering'
import { shownFinger, useFingerHints } from './fingerHints'

// ── Fingering on the virtual keyboard (practice stage 10) ────────────────────
// In practice mode all eyes are on the keyboard, so that's where the fingering
// shows: the finger number on each key your hand(s) play right now (while
// the song waits, on the keys it waits for). Worked out here so the keyboard only
// redraws when the numbers actually change, not on every frame.

// key (as shown, after a key change) → finger; `suggested`: the keys whose number is Praxiano's suggestion, not yours
export const useKeyFingers = create<{ fingers: Map<number, number>; suggested: Set<number> }>(() => ({ fingers: new Map(), suggested: new Set() }))

interface Fingered { midi: number; time: number; end: number; finger: number; hand: 'L' | 'R'; suggested: boolean }
let cache: { midi: unknown; tracks: unknown; version: number; hints: number; notes: Fingered[]; window: GuideWindow } | null = null
let nextChange = Infinity

function song() {
  const s = useStore.getState()
  const hints = useFingerHints.getState().v
  if (cache && cache.midi === s.midi && cache.tracks === s.tracks && cache.version === FINGER_VERSION.n && cache.hints === hints) return cache
  const notes: Fingered[] = []
  for (const ts of s.tracks) {
    if (!ts.practicePart || !ts.practiceHand) continue
    for (const n of s.midi?.tracks.find(t => t.index === ts.index)?.notes ?? []) {
      const f = shownFinger(n as { finger?: number; fingerHint?: number })
      if (f) notes.push({ midi: n.midi, time: n.time, end: n.time + n.duration, finger: f.finger, hand: ts.practiceHand, suggested: f.suggested })
    }
  }
  notes.sort((a, b) => a.time - b.time)
  cache = { midi: s.midi, tracks: s.tracks, version: FINGER_VERSION.n, hints, notes, window: new GuideWindow(notes.length, i => notes[i].time - .03, i => notes[i].end - .001) }
  return cache
}

function update() { refreshGuide(refresh) }
function refresh() {
  const s = useStore.getState(), p = usePractice.getState(), w = useWaiting.getState()
  nextChange = Infinity
  const previous = useKeyFingers.getState()
  if (!p.active || !s.midi) {
    cache = null
    if (!previous.fingers.size) return
  }
  const fingers = new Map<number, number>()
  const suggested = new Set<number>()
  if (p.active && s.practiceFingering && !(p.fadeFingers && p.lesson?.streak) && s.midi) {
    if (w.holding) {
      // Wait's targets already use the playable MIDI pitches after octave folding.
      const matcher = currentMatcher()
      for (const index of w.step) {
        const note = matcher?.expected[index]
        if (!note?.finger || matcher?.isDone(index)) continue
        fingers.set(note.midi, note.finger)
        if (note.suggestedFinger) suggested.add(note.midi); else suggested.delete(note.midi)
      }
    } else {
      const c = song()
      const shift = s.detectedKey?.transpose ?? 0
      const t = s.currentTime
      const range = displayFoldRange(s)
      const hand = practisedHand()   // practising one hand: only its fingers (the other plays along)
      for (const i of c.window.at(t)) {
        const n = c.notes[i]
        if (hand !== 'B' && n.hand !== hand) continue
        const written = n.midi + shift
        const key = range ? foldIntoRange(written, range.min, range.max) : written
        fingers.set(key, n.finger)
        if (n.suggested) suggested.add(key)
        else suggested.delete(key)
      }
      nextChange = c.window.next
    }
  }
  if (previous.fingers.size === fingers.size && previous.suggested.size === suggested.size) {
    let same = true
    for (const [key, finger] of fingers) {
      if (previous.fingers.get(key) !== finger || previous.suggested.has(key) !== suggested.has(key)) {
        same = false
        break
      }
    }
    if (same) return
  }
  useKeyFingers.setState({ fingers, suggested })
}

useStore.subscribe((s, prev) => {
  if (!usePractice.getState().active) return
  const crossed = s.currentTime !== prev.currentTime && !useWaiting.getState().holding &&
    (s.currentTime < prev.currentTime || s.currentTime >= nextChange)
  if (crossed || s.midi !== prev.midi || s.tracks !== prev.tracks || s.detectedKey !== prev.detectedKey ||
      s.rangeMode !== prev.rangeMode || s.keyboardSize !== prev.keyboardSize || s.keyboardOctave !== prev.keyboardOctave ||
      s.practiceAutoLeftHand !== prev.practiceAutoLeftHand || s.keyView !== prev.keyView ||
      s.practiceFingering !== prev.practiceFingering) update()
})
usePractice.subscribe((p, prev) => { if (p.fadeFingers !== prev.fadeFingers || p.lesson?.streak !== prev.lesson?.streak || p.active !== prev.active || p.guidedHand !== prev.guidedHand || p.onlyHand !== prev.onlyHand || p.hand !== prev.hand || p.way !== prev.way) update() })
useWaiting.subscribe(update)
useListen.subscribe(() => { if (useWaiting.getState().holding) update() })
useFingerHints.subscribe(update)
