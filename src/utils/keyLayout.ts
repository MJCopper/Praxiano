// No imports on purpose: the store builds its first key view from this file
// at startup, so it must not pull the store back in (midiParser does).
export function isBlackKey(midi: number): boolean {
  const note = ((midi % 12) + 12) % 12
  return note === 1 || note === 3 || note === 6 || note === 8 || note === 10
}

export interface KeyLayout { x: number; width: number }

// ── RANGES ────────────────────────────────────────────────────────────────────
// Single source of truth — Keyboard.tsx imports from here so they can't drift.
// Inclusive ranges. KeyStep mk2 starts on F. A measured controller takes precedence.
export const PIANO_RANGES: Record<number, { min: number; max: number }> = {
  25: { min: 48, max: 72 },
  32: { min: 41, max: 72 },
  37: { min: 48, max: 84 },
  49: { min: 36, max: 84 },
  61: { min: 36, max: 96 },
  73: { min: 28, max: 100 },
  76: { min: 28, max: 103 },
  88: { min: 21, max: 108 },
  97: { min: 12, max: 108 },
}

export const STANDARD_SIZES = [61, 73, 76, 88, 97] as const
export const PORTABLE_SIZES = [25, 32, 37, 49] as const
export const KEYBOARD_SIZES = [...PORTABLE_SIZES, ...STANDARD_SIZES] as const
export const isPortableSize = (n: number) => PORTABLE_SIZES.some(size => size === n)

// ── Portable octave buttons ───────────────────────────────────────────────────
// A portable keyboard's range shifts a whole octave at a time, like the octave
// buttons on the MPK Mini and KeyStep 37. Other sizes stay on the piano.
const PIANO_LOW = 21, PIANO_HIGH = 108

// MPK Mini and KeyStep mk2 controllers have a two-button octave reset.
export function controllerOctaves(size: number) {
  if (size === 25) return 4
  if (size === 32 || size === 37) return 3
  return null
}

export function octaveLimits(size: number): { down: number; up: number } {
  const limit = controllerOctaves(size)
  if (limit) return { down: -limit, up: limit }
  const r = PIANO_RANGES[size]
  if (!r || !isPortableSize(size)) return { down: 0, up: 0 }
  return {
    down: -Math.floor((r.min - PIANO_LOW) / 12),
    up: Math.floor((PIANO_HIGH - r.max) / 12),
  }
}

export function clampOctave(size: number, octave: number): number {
  const { down, up } = octaveLimits(size)
  return Math.max(down, Math.min(up, Math.round(octave)))
}

// The keys a keyboard shows: its range, moved by its octave (portable only)
export function rangeOf(size: number, octave = 0): { min: number; max: number } {
  const r = PIANO_RANGES[size] ?? PIANO_RANGES[88]
  const o = clampOctave(size, octave) * 12
  return { min: r.min + o, max: r.max + o }
}

// ── Notes beyond a portable keyboard's edges ──────────────────────────────────
// Moved by whole octaves onto the nearest key with the same name, so the music
// still shows (drawn fainter: see Keyboard.tsx and PianoRoll.tsx).
export function foldIntoRange(midi: number, min: number, max: number): number {
  let m = midi
  while (m < min) m += 12
  while (m > max) m -= 12
  return m >= min ? m : midi
}

// ── Key positions ─────────────────────────────────────────────────────────────
// Every key's place is counted in white keys from the bottom of MIDI (note 0),
// so the keyboard and the piano roll can both look at any stretch of it — and
// glide from one keyboard size to another — through one "view": the white-key
// position its left edge sits at (v0) and how many white keys it spans (vw).
export interface KeyView { v0: number; vw: number }

// white keys below this note (note 0 counted from)
export function whitesBelow(midi: number): number {
  const oct = Math.floor(midi / 12)
  const pc = midi - oct * 12
  // whites below each pitch class inside one octave: C C# D D# E F F# G G# A A# B
  const WB = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6]
  return oct * 7 + WB[pc]
}

export function viewOfRange(min: number, max: number): KeyView {
  const v0 = whitesBelow(min) - (isBlackKey(min) ? 0.30 : 0)
  const end = whitesBelow(max + 1) + (isBlackKey(max) ? 0.30 : 0)
  return { v0, vw: end - v0 }
}

// ── buildKeyLayoutView ────────────────────────────────────────────────────────
// THE canonical key-layout formula. Returns { x, width } as fractions of the
// container width for every key lo..hi (index = midi − lo), seen through `view`.
// Keys outside the view simply land below 0 or past 1 (clipped by the caller).
//
// Keyboard.tsx renders:
//   white keys → left = (whitesBelow − v0) / vw,       width = 1 / vw
//   black keys → left = (whitesBelow − 0.30 − v0) / vw, width = 0.60 / vw
// (a black key sits 0.70 of the way across the white key to its left)
//
// All consumers (Keyboard.tsx, PianoRoll.tsx, the Note Editor) run this same
// code. Never duplicate or hand-re-derive this formula elsewhere.
export function buildKeyLayoutView(view: KeyView, lo: number, hi: number): KeyLayout[] {
  const out = new Array<KeyLayout>(Math.max(0, hi - lo + 1))
  for (let m = lo; m <= hi; m++) {
    const wb = whitesBelow(m)
    out[m - lo] = isBlackKey(m)
      ? { x: (wb - 0.30 - view.v0) / view.vw, width: 0.60 / view.vw }
      : { x: (wb - view.v0) / view.vw, width: 1 / view.vw }
  }
  return out
}

export const keyLightSpan = 3.1
export type LightBounds = { left: number; right: number }

// Across the raised row, stop each white light at the nearest black keys.
// At E/F and B/C the glow can reach across the next white key too.
// Coordinates are relative to the light quad, from -1 to +1.
export function keyLightBounds(layout: readonly KeyLayout[], low: number): LightBounds[] {
  return layout.map((key, i) => {
    const pitch = low + i
    if (isBlackKey(pitch)) return { left: -1, right: 1 }
    const before = layout[i - (isBlackKey(pitch - 1) ? 1 : 2)]
    const after = layout[i + (isBlackKey(pitch + 1) ? 1 : 2)]
    const center = key.x + key.width / 2
    const half = key.width * keyLightSpan / 2
    return {
      left: before ? (before.x + before.width - center) / half : -1,
      right: after ? (after.x - center) / half : 1,
    }
  })
}

// ── buildKeyLayoutRatios ──────────────────────────────────────────────────────
// One whole keyboard, edge to edge (the view is exactly its range).
export function buildKeyLayoutRatios(midiMin: number, midiMax: number): KeyLayout[] {
  return buildKeyLayoutView(viewOfRange(midiMin, midiMax), midiMin, midiMax)
}

// ── buildKeyLayout ────────────────────────────────────────────────────────────
// Pixel version: multiplies the ratios by the canvas width W.
export function buildKeyLayout(W: number, midiMin: number, midiMax: number): KeyLayout[] {
  return buildKeyLayoutRatios(midiMin, midiMax).map(k => ({ x: k.x * W, width: k.width * W }))
}

export function buildKeyLayoutViewPx(W: number, view: KeyView, lo: number, hi: number, offset = 0): KeyLayout[] {
  return buildKeyLayoutView(view, lo, hi).map(k => ({ x: offset + k.x * W, width: k.width * W }))
}

// ── Portable sizes: always floating, keys of a normal size ───────────────────
// A 25, 32, 37 or 49-key keyboard always floats (the docked or floating choice is
// kept for larger keyboards and comes back with them). Its keys are as wide as a
// 61-key keyboard's in the floating window dragged to its widest, so the window
// is just shorter; the note editor keeps at least 61 keys worth of lanes, so
// the falling notes are as narrow as on a 61-key keyboard (user, 2. 12. 2026).
export const FLOAT_MAX_W = 1200
const FLOAT_BORDER = 2
const NORMAL_WHITES = whitesBelow(PIANO_RANGES[61].max + 1) - whitesBelow(PIANO_RANGES[61].min) // 36

export function portableFloatWidth(size: number): number {
  const r = PIANO_RANGES[size]
  const whites = whitesBelow(r.max + 1) - whitesBelow(r.min)
  return Math.round(whites * (FLOAT_MAX_W - FLOAT_BORDER) / NORMAL_WHITES) + FLOAT_BORDER
}

export function rollView(view: KeyView, lo: number, hi: number, floating = false): { view: KeyView; lo: number; hi: number } {
  if (!floating || view.vw >= NORMAL_WHITES) return { view, lo, hi }
  const first = whitesBelow(PIANO_LOW), last = whitesBelow(PIANO_HIGH + 1)
  const v0 = Math.max(first, Math.min(last - NORMAL_WHITES, view.v0 - (NORMAL_WHITES - view.vw) / 2))
  let l = lo, h = hi
  while (l > PIANO_LOW && whitesBelow(l) > v0) l--
  while (h < PIANO_HIGH && whitesBelow(h + 1) < v0 + NORMAL_WHITES) h++
  return { view: { v0, vw: NORMAL_WHITES }, lo: l, hi: h }
}
