import { eventCursor } from '../audio/eventCursor'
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

interface Prepared {
  exp: readonly Expected[]
  nextSame: number[]
  latestEnd: number[]
  keys: LitKey[]
  stepEnds: number[]
  cursor: number
  chord: { at: number; next: number; ends: number[]; pitches: number[]; notes: number[] }
}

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
  return { exp, nextSame, latestEnd, keys, stepEnds,
    cursor: 0, chord: { at: -Infinity, next: 0, ends: [], pitches: [], notes: [] } }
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
    const i = eventCursor(exp, o.holdAt - 1e-6)
    if (i < exp.length) step(i)
    return out
  }
  if (!o.playing) {
    let i = eventCursor(exp, t - 1e-6)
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

// Cache just the current chord. On a loop or seek, the release index
// finds the earliest possible sustain, even when it began many bars ago.
function chordAt(p: Prepared, at: number): number[] {
  const { exp, chord } = p
  if (at === chord.at) return chord.notes
  const { pitches, ends, notes } = chord
  const cutoff = at + .02
  if (at < chord.at || (chord.next < exp.length && exp[chord.next].time < at - 1)) {
    pitches.length = 0
    chord.next = firstEndingAfter(p, cutoff)
  }
  chord.at = at
  // Compact the sorted pitches in place. Release times are indexed by
  // pitch and only read for active entries, so seeks need no table reset.
  let count = 0
  for (const pitch of pitches) if (ends[pitch] > cutoff) pitches[count++] = pitch
  pitches.length = count
  while (chord.next < exp.length && exp[chord.next].time <= at + CHORD_GRACE_SEC + 1e-9) {
    const e = exp[chord.next++]
    const end = e.time + Math.max(.05, e.dur ?? 0)
    if (end <= cutoff) continue
    const pitch = e.midi
    let i = pitches.length
    while (i && pitches[i - 1] > pitch) i--
    if (i && pitches[i - 1] === pitch) {
      // Folded pitches can overlap. Keep the longest sustain.
      ends[pitch] = Math.max(ends[pitch], end)
    } else {
      if (i === pitches.length) pitches.push(pitch)
      else pitches.splice(i, 0, pitch)
      ends[pitch] = end
    }
  }
  // Never mutate the array published to the chord display.
  if (notes.length !== pitches.length || !notes.every((n, i) => n === pitches[i])) {
    chord.notes = pitches.slice()
  }
  return chord.notes
}

// During playback the next attack is usually only one chord away.
// Bound the scan so loops and long seeks still use binary search.
function nextAttack(p: Prepared, time: number) {
  const { exp, cursor } = p
  let i = cursor
  const limit = Math.min(cursor + 12, exp.length)
  if ((cursor > 0 && exp[cursor - 1].time >= time) || (limit < exp.length && exp[limit].time < time)) {
    i = eventCursor(exp, time)
  } else {
    while (i < exp.length && exp[i].time < time) i++
  }
  p.cursor = i
  return i
}

function playingChord(p: Prepared, next: number) {
  // Before the first attack, preview the first chord.
  return p.exp.length ? chordAt(p, p.exp[Math.max(0, next - 1)].time) : []
}

/** Notes of the player's part, including sustained notes under the next attack. */
export function chordToPlay(p: Prepared, t: number, o: { playing: boolean; holdAt: number | null; ahead: number }): number[] {
  const { exp } = p
  if (!exp.length) return []
  if (o.holdAt !== null) return chordAt(p, o.holdAt)
  if (!o.playing) {
    const next = exp[eventCursor(exp, t - 1e-6)]
    return next ? chordAt(p, next.time) : []
  }
  const next = nextAttack(p, t + o.ahead + 1e-6)
  return playingChord(p, next)
}

// ── The chord to play next, for the footer ──────────────────────────────────
// `notes`: your part's notes at that moment; `chord`: the song's chord there, as
// the chord display reads it (steady through fast runs: what TO PLAY shows by default)
export const useToPlay = create<{ notes: number[]; chord: string | null }>(() => ({ notes: [], chord: null }))
function setToPlay(notes: number[], chord: string | null = null) {
  const previous = useToPlay.getState()
  if (notes !== previous.notes && notes.length === previous.notes.length && notes.every((n, i) => n === previous.notes[i])) notes = previous.notes
  if (notes !== previous.notes || chord !== previous.chord) useToPlay.setState({ notes, chord })
}

/** The song's last chord change at or before t. */
export function songChordEventAt(t: number) {
  const seq = useStore.getState().chordSequence
  return seq[eventCursor(seq, t + 1e-6, false) - 1] ?? null
}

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
    const chordTime = holdAt ?? (playing ? s.currentTime + ahead : s.currentTime)
    const change = eventCursor(s.chordSequence, chordTime + 1e-6, false)
    let notes: number[]
    if (continuous) {
      const idx = nextAttack(prepared, chordTime + 1e-6)
      const chord = s.chordSequence[change]?.time ?? Infinity
      nextChange = Math.min(keyboardLights.next, guide && guide !== next ? previewLights.next : Infinity,
        (prepared.exp[idx]?.time ?? Infinity) - ahead - 1e-6, chord - ahead - 1e-6)
      notes = playingChord(prepared, idx)
    } else {
      if (!w.holding) nextChange = -Infinity
      notes = chordToPlay(prepared, s.currentTime, { playing, holdAt, ahead })
    }
    setToPlay(notes, s.chordSequence[change - 1]?.name || null)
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
  setLightSource(lit ? source : null)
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

if (import.meta.hot) import.meta.hot.dispose(() => { for (const u of unsubs) u(); setLightSource(null) })
