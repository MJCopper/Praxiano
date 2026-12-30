import { GuideWindow } from './guideWindow'
import { create } from 'zustand'
import { useStore } from '../store'
import { CHORD_GRACE_SEC } from '../utils/midiParser'
import { practiceNoteColor } from '../utils/handColors'

import { setLightSource } from '../hooks/keyLightsOutput'
import { usePractice } from './practiceMode'
import { refreshGuide, currentMatcher, useListen, useWaiting } from './listen'
import { useReview, reviewing } from './reviewState'
import type { Expected } from './matcher'
import { useFingerHints } from './fingerHints'

// ── Lighted keyboards in practice mode (practice stage 7) ────────────────────
// Outside practice mode a lighted keyboard shows the song's notes as they
// sound (hooks/keyLightsOutput.ts). In practice mode it shows only what you
// play, and a moment before you play it:
//   - as the song plays, each of your notes lights a moment early and goes
//     dark when it ends (a key played again goes dark briefly first, so you
//     see it's struck again);
//   - while the song waits for you, the keys it waits for stay lit until
//     you've played them, each going dark as you press it;
//   - stopped or paused, the first notes you'll play light, so your hands
//     find their place before you start.
// The band and the hand Praxiano plays for you never light. Same path to every
// keyboard as outside practice mode, so the Settings choices all apply.

/** How early a note lights, in real seconds (the same at any speed) */
export const LIGHT_AHEAD_SEC = 0.25
/** A key played again goes dark this long before it lights again */
export const LIGHT_GAP_SEC = 0.08

export interface LitKey { suggested?:boolean; hand: 'L' | 'R'; finger?: number; track?: number; noteHand?: 'L' | 'R' }

interface Prepared { exp: readonly Expected[]; nextSame: number[]; latestEnd: number[]; keys: LitKey[]; stepEnds: number[]; chords: Map<number, number[]> }

/** For one set of notes: the next strike of each key and the latest release so far. */
export function prepareLights(exp: readonly Expected[]): Prepared {
  const nextSame = exp.map(() => Infinity)
  const lastAt = new Map<number, number>()
  for (let i = exp.length - 1; i >= 0; i--) {
    const j = lastAt.get(exp[i].midi)
    if (j !== undefined) nextSame[i] = exp[j].time
    lastAt.set(exp[i].midi, i)
  }
  let end = -Infinity
  const latestEnd = exp.map(e => end = Math.max(end, e.time + Math.max(e.dur ?? 0, 0.05)))
  // Precompute even overlapping grace windows so a seek into a chord
  // or a skipped, unreachable first note still starts at the right index.
  let stop = 0
  const stepEnds = exp.map(e => {
    while (stop < exp.length && exp[stop].time <= e.time + CHORD_GRACE_SEC + 1e-9) stop++
    return stop
  })
  const keys = exp.map(e => ({ hand: e.hand, track: e.track, noteHand: e.noteHand,
    ...(e.finger ? { finger: e.finger, ...(e.suggestedFinger ? { suggested: true } : {}) } : {}) }))
  // Sweep each onset once. The longest release for each pitch handles
  // overlapping notes and octave folding without rescanning long sustains.
  const chords = new Map<number, number[]>()
  const sounding = new Map<number, number>()
  let next = 0
  for (let i = 0; i < exp.length; i++) {
    const at = exp[i].time
    if (chords.has(at)) continue
    while (next < stepEnds[i]) {
      const e = exp[next++]
      sounding.set(e.midi, Math.max(sounding.get(e.midi) ?? -Infinity, e.time + Math.max(.05, e.dur ?? 0)))
    }
    for (const [pitch, end] of sounding) if (end <= at + .02) sounding.delete(pitch)
    chords.set(at, [...sounding.keys()].sort((a,b) => a-b))
  }
  return { exp, nextSame, latestEnd, keys, stepEnds, chords }
}

function firstFrom(exp: readonly Expected[], time: number): number {
  let lo = 0, hi = exp.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (exp[mid].time < time) lo = mid + 1; else hi = mid }
  return lo
}

function firstEndingAfter(p: Prepared, time: number): number {
  let lo = 0, hi = p.latestEnd.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (p.latestEnd[mid] <= time) lo = mid + 1; else hi = mid }
  return lo
}

function lightEnd(p: Prepared, i: number, ahead: number, gap: number) {
  const e = p.exp[i]
  return Math.max(Math.min(e.time + Math.max(e.dur ?? 0, .05), p.nextSame[i] - ahead - gap), e.time - ahead + .04)
}

export class PlayingLights {
  private window?: GuideWindow
  private prepared?: Prepared
  private ahead = 0
  private gap = 0
  get next() { return this.window?.next ?? Infinity }
  clear() {
    this.window = undefined
    this.prepared = undefined
  }
  at(p: Prepared, time: number, ahead: number, gap: number) {
    if (!this.window || this.prepared !== p || ahead !== this.ahead || gap !== this.gap) {
      this.prepared = p
      this.ahead = ahead
      this.gap = gap
      this.window = new GuideWindow(p.exp.length, i => p.exp[i].time - ahead, i => lightEnd(p, i, ahead, gap))
    }
    const lights = new Map<number, LitKey>()
    for (const i of this.window.at(time)) lights.set(p.exp[i].midi, p.keys[i])
    return lights
  }
}

/** Pure: the keys to light at song time `t`. `ahead` and `gap` in song seconds;
 *  `done(i)`: note i is played, or not asked for (out of reach, before the take) */
export function practiceLights(p: Prepared, t: number, o: {
  playing: boolean; holdAt: number | null; ahead: number; gap: number; done: (i: number) => boolean
}): Map<number, LitKey> {
  const out = new Map<number, LitKey>()
  const { exp } = p
  const put = (i: number) => out.set(exp[i].midi, p.keys[i])
  const step = (i: number) => {
    for (let j = i; j < p.stepEnds[i]; j++) if (!o.done(j)) put(j)
  }

  if (o.holdAt !== null) {
    const i = firstFrom(exp, o.holdAt - 1e-6)
    if (i < exp.length) step(i)
    return out
  }
  if (!o.playing) {
    let i = firstFrom(exp, t - 1e-6)
    while (i < exp.length && o.done(i)) i++
    if (i < exp.length) step(i)
    return out
  }
  for (let i = firstEndingAfter(p, t + Math.min(0, o.ahead)); i < exp.length; i++) {
    if (exp[i].time - o.ahead > t) break
    if (t < lightEnd(p, i, o.ahead, o.gap)) put(i)
  }
  return out
}

/** Pure: the notes of your part to play at song time `t`, for naming the chord
 *  (the footer's TO PLAY): the moment of the next notes to strike (a moment
 *  early, as the keys light; while the song waits, the waited-for step), and
 *  every note of yours sounding then, held ones included, so a melody over a
 *  held chord still names the chord */
export function chordToPlay(p: Prepared, t: number, o: { playing: boolean; holdAt: number | null; ahead: number }): number[] {
  const { exp } = p
  if (!exp.length) return []

  let at: number
  if (o.holdAt !== null) at = o.holdAt
  else if (!o.playing) { const i = firstFrom(exp, t - 1e-6); if (i >= exp.length) return []; at = exp[i].time }
  else {
    // the latest step started by now (counting the lead), else the next one
    const i = firstFrom(exp, t + o.ahead + 1e-6) - 1
    if (i < 0) at = exp[0].time
    else at = exp[i].time
  }
  const cached = p.chords.get(at)
  if (cached) return cached
  const notes = new Set<number>()
  for (let i = firstEndingAfter(p, at - 1e-9); i < exp.length && exp[i].time <= at + CHORD_GRACE_SEC + 1e-9; i++) {
    const e = exp[i]
    if (e.time >= at - 1e-9 || e.time + Math.max(e.dur ?? 0, 0.05) > at + 0.02) notes.add(e.midi)
  }
  return [...notes].sort((a, b) => a - b)
}

// ── The chord to play next, for the footer ──────────────────────────────────
// `notes`: your part's notes at that moment; `chord`: the song's chord there, as
// the chord display reads it (steady through fast runs: what TO PLAY shows by default)
export const useToPlay = create<{ notes: number[]; chord: string | null }>(() => ({ notes: [], chord: null }))
let toPlayKey = ''
function setToPlay(notes: number[], chord: string | null = null) {
  const previous = useToPlay.getState()
  if (notes === previous.notes && chord === previous.chord) return
  const k = notes.join() + '|' + (chord ?? '')
  if (k === toPlayKey) return
  toPlayKey = k
  useToPlay.setState({ notes, chord })
}
/** The song's chord at song time `t` (the last chord change at or before it) */
function chordCursor(t: number) {
  const seq = useStore.getState().chordSequence
  let lo = 0, hi = seq.length
  while (lo < hi) { const m = (lo + hi) >> 1; if (seq[m].time <= t + 1e-6) lo = m + 1; else hi = m }
  return lo
}
function nextChordTime(t: number) {
  return useStore.getState().chordSequence[chordCursor(t)]?.time ?? Infinity
}
export function songChordEventAt(t: number) {
  const lo = chordCursor(t)
  return lo > 0 ? useStore.getState().chordSequence[lo - 1] : null
}
const songChordAt = (t: number): string | null => songChordEventAt(t)?.name || null

// ── The keys the song waits for, pulsing on the on-screen keyboard ──────────
// While the song waits, the notes it waits for (a chord together) pulse slowly
// on the on-screen keyboard until you play them; each stops as you play it.
// the keys the song waits for, each in its note's colour on the roll
export const useWaitPulse = create<{ keys: Map<number, string> }>(() => ({ keys: new Map() }))
function setPulse(lights: Map<number, LitKey> | null) {
  const { keys } = useWaitPulse.getState()
  const count = lights?.size ?? 0
  if (count === keys.size) {
    if (!lights) return
    let same = true
    for (const [key, value] of lights) {
      if (keys.get(key) !== litColour(value)) { same = false; break }
    }
    if (same) return
  }
  const next = new Map<number, string>()
  if (lights) for (const [key, value] of lights) next.set(key, litColour(value))
  useWaitPulse.setState({ keys: next })
}

// ── Wiring: what the keyboards light while practice mode is on ──────────────
let prepared: Prepared | null = null
export const useGuideLights = create<{ notes: Map<number, LitKey> }>(() => ({ notes: new Map() }))
let guideAhead:number|null=null
export function setGuidePreview(seconds:number|null) {
  if (guideAhead===seconds) return
  guideAhead=seconds
  update()
}
let lit: Map<number, LitKey> | null = null
function sameLights(a: Map<number, LitKey> | null, b: Map<number, LitKey> | null): boolean {
  if (!a || !b) return a === b
  if (a.size !== b.size) return false
  for (const [key, value] of a) {
    const previous = b.get(key)
    if (!previous || previous.hand !== value.hand || previous.track !== value.track
      || previous.suggested !== value.suggested || previous.finger !== value.finger || previous.noteHand !== value.noteHand) return false
  }
  return true
}

const keyboardLights = new PlayingLights()
const previewLights = new PlayingLights()
let nextChange = Infinity
function update() { refreshGuide(refresh) }
function refresh() {
  const s = useStore.getState(), p = usePractice.getState(), w = useWaiting.getState()
  nextChange = Infinity
  const m = currentMatcher()
  let next: Map<number, LitKey> | null = null
  let guide:Map<number,LitKey>|null=null
  if (p.active && m && !reviewing()) {
    if (!prepared || prepared.exp !== m.expected) {
      keyboardLights.clear()
      previewLights.clear()
      prepared = prepareLights(m.expected)
    }
    const ratio = s.originalBpm > 0 ? s.bpm / s.originalBpm : 1
    const playing = s.playbackState === 'playing'
    const holdAt = w.holding ? w.at : null
    const ahead = LIGHT_AHEAD_SEC * ratio
    const continuous = playing && holdAt === null
    next = continuous ? keyboardLights.at(prepared, s.currentTime, ahead, LIGHT_GAP_SEC * ratio)
      : practiceLights(prepared, s.currentTime, {
      playing, holdAt, ahead, gap: LIGHT_GAP_SEC * ratio, done: i => m.isDone(i),
    })
    if (!s.practiceFingering || (p.fadeFingers && p.lesson?.streak)) {
      for (const [pitch, key] of next) if (key.finger) next.set(pitch, { ...key, finger: undefined })
    }
    if (guideAhead!==null && s.practiceFingering && !(p.fadeFingers && p.lesson?.streak)) {
      guide=guideAhead===LIGHT_AHEAD_SEC || !playing || holdAt!==null ? next :
        previewLights.at(prepared, s.currentTime, guideAhead * ratio, LIGHT_GAP_SEC * ratio)
    }
    if (continuous) {
      const idx = firstFrom(prepared.exp, s.currentTime + ahead + 1e-6)
      const chord = nextChordTime(s.currentTime + ahead)
      nextChange = Math.min(keyboardLights.next, guide && guide !== next ? previewLights.next : Infinity,
        (prepared.exp[idx]?.time ?? Infinity) - ahead - 1e-6, chord - ahead - 1e-6)
    } else if (!w.holding) nextChange = -Infinity
    const notes = chordToPlay(prepared, s.currentTime, { playing, holdAt, ahead })
    setToPlay(notes, songChordAt(holdAt ?? (playing ? s.currentTime + ahead : s.currentTime)))
  } else {
    if (!p.active || !m) {
      prepared = null
      keyboardLights.clear()
      previewLights.clear()
    }
    if (useToPlay.getState().notes.length || useToPlay.getState().chord !== null) setToPlay([])
  }
  const prior=useGuideLights.getState().notes
  if (guide ? !sameLights(guide,prior) : prior.size) useGuideLights.setState({notes:guide??new Map()})
  setPulse(w.holding ? next : null)
  if (sameLights(next, lit)) return
  lit = next
  setLightSource(source)
}

/** A lit key's colour: its note's colour on the piano roll (noteHand: each
 *  note's own hand in a part that holds both) */
export function litColour(v: LitKey): string {
  return practiceNoteColor(v)
}

function source() {
  if (!lit) return null
  // each key in the colour of the hand that plays it, as on the piano roll
  const colours = new Map<number, string>(), fingers = new Map<number, number>(), hands = new Map<number, 'L' | 'R'>()
  for (const [k, v] of lit) {
    colours.set(k, litColour(v))
    hands.set(k, v.hand)
    if (v.finger) fingers.set(k, v.finger)
  }
  return { colours, fingers, hands }
}

const unsubs = [
  useStore.subscribe((s, prev) => {
    if (!usePractice.getState().active) return
    const crossed = s.currentTime !== prev.currentTime && !useWaiting.getState().holding &&
      (s.currentTime < prev.currentTime || s.currentTime >= nextChange)
    if (crossed || s.playbackState !== prev.playbackState || s.bpm !== prev.bpm || s.originalBpm !== prev.originalBpm
      || s.practiceFingering !== prev.practiceFingering || s.chordSequence !== prev.chordSequence) update()
  }),
  useWaiting.subscribe(update),
  useListen.subscribe((s, prev) => {
    // Continuous lights follow the timeline. Wait also reacts to partial chords.
    if (s.listening !== prev.listening || !s.recent.length ||
        useStore.getState().playbackState !== 'playing' || useWaiting.getState().holding) update()
  }),
  usePractice.subscribe(update),
  useReview.subscribe(update),
  useFingerHints.subscribe(() => { prepared = null; update() }), // suggested fingers changed: a keyboard lighting per finger follows
]
setLightSource(source)

if (import.meta.hot) import.meta.hot.dispose(() => { for (const u of unsubs) u(); setLightSource(null) })
