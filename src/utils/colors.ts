import { DEFAULT_HAND_LH, DEFAULT_HAND_RH, handHex, colorDistance, handPaletteVersion } from './handPalette'

// ── Track color palette ───────────────────────────────────────────────────────
// 10 muted/desaturated colors for comfortable legibility on the dark (#0f0f12)
// background. Functional/state colors are intentionally kept outside the CSS
// token system — track colors are standalone, not theme colors.

// Hand LH/RH slots use the literal hex behind --hand-lh/--hand-rh (src/index.css),
// not a var() reference — track.color is also consumed as a numeric hex by
// PixiJS canvases (PianoRoll, ChannelStrip VU) via parseInt(..., 16), which a
// CSS custom-property string can't satisfy.
export const TRACK_COLOR_PALETTE = [
  '#e8a027', // Amber      — 3rd+ Piano-family track
  '#2dd4bf', // Teal
  DEFAULT_HAND_LH, // Hand LH orange — 1st Piano-family track
  '#d1667a', // Rose
  '#5b9bd5', // Sky Blue
  '#7fae6f', // Sage Green
  '#e0895f', // Coral
  DEFAULT_HAND_RH, // Hand RH blue — 2nd Piano-family track
  '#5b7c99', // Steel Blue
  '#c99a4a', // Warm Gold
] as const

// ── Starmap note colours — one pastel "starlight" colour per note, used for
// the chord shapes in the Scales Explorer's Starmap view. Hue walks the
// circle of fifths (OKLCH L 0.84 C 0.11, hue 110° + 30° per fifth), so notes
// a fifth apart get neighbouring colours. Index = note (0 = C … 11 = B/H).
// Kept clear of brand amber and the two hand colours. ──────────────────────
export const PITCH_CLASS_COLORS = [
  '#cfd17a', // C
  '#ebb3f7', // C♯/D♭
  '#7ae2c0', // D
  '#ffadad', // D♯/E♭
  '#78d8ff', // E
  '#f0c374', // F
  '#c9beff', // F♯/G♭
  '#a4dd98', // G
  '#ffadd5', // G♯/A♭
  '#65e0e7', // A
  '#ffb589', // A♯/B♭
  '#a0ccff', // B/H
] as const

// ── Piano-family default colors — deterministic regardless of track order,
// so the same visual identity (1st = LH orange, 2nd = RH blue, 3rd+ = amber)
// shows up for any file instead of whatever slot a round-robin lands on.
// Shared by midiParser.ts (initial load) and MidiEditor.tsx (live instrument
// reassignment) so both compute the exact same color for the exact same slot.
export const PIANO_FAMILY_COLORS = [TRACK_COLOR_PALETTE[2], TRACK_COLOR_PALETTE[7], TRACK_COLOR_PALETTE[0]]

// ── Starting colours for every other instrument (and a 4th+ piano). Nine muted
// tones, filtered against the active hand colours below. The
// user's picker palette above is separate and unchanged. ─────────────────
const AUTO_TRACK_COLORS = [
  '#2dd4bf', // Teal
  '#5b9bd5', // Sky Blue
  '#7fae6f', // Sage Green
  '#a78bfa', // Lavender
  '#b5c45a', // Lime
  '#c47bb8', // Orchid
  '#8f8f6a', // Olive Grey
  '#e8d77a', // Butter
  '#d6b8e8', // Lilac
] as const
// The deck minus anything too close to the user's current hand pair
const NEAR_HAND = 0.1
let deckVersion = -1
let cachedDeck: readonly string[] = AUTO_TRACK_COLORS
function autoDeck(): readonly string[] {
  const version = handPaletteVersion()
  if (version !== deckVersion) {
    const { lh, rh } = handHex()
    const deck = AUTO_TRACK_COLORS.filter(c => colorDistance(c, lh) >= NEAR_HAND && colorDistance(c, rh) >= NEAR_HAND)
    cachedDeck = deck.length >= 4 ? deck : AUTO_TRACK_COLORS
    deckVersion = version
  }
  return cachedDeck
}

// Maintain the assigned colours as a file's tracks are imported in order.
export function createTrackColorPicker() {
  const { lh, rh } = handHex()
  const deck = autoDeck()
  const choices = deck.map(color => ({
    color, key: color.toLowerCase(), uses: 0,
    nearest: Math.min(colorDistance(color, lh), colorDistance(color, rh)),
  }))
  const seen = new Set([lh.toLowerCase(), rh.toLowerCase()])
  let last = lh

  return {
    add(color: string) {
      const key = color.toLowerCase()
      const isNew = !seen.has(key)
      last = color
      for (const choice of choices) {
        if (key === choice.key) choice.uses++
        else if (isNew && choice.uses === 0) {
          choice.nearest = Math.min(choice.nearest, colorDistance(choice.color, color))
        }
      }
      if (isNew) seen.add(key)
    },
    next() {
      let fewest = Infinity
      for (const choice of choices) fewest = Math.min(fewest, choice.uses)
      let best = deck[0], distance = -1
      for (const choice of choices) {
        if (choice.uses !== fewest) continue
        const score = fewest === 0 ? choice.nearest : colorDistance(choice.color, last)
        if (score > distance) {
          best = choice.color
          distance = score
        }
      }
      return best
    },
  }
}

export function distinctTrackColor(used: string[]): string {
  const picker = createTrackColorPicker()
  for (const color of used) picker.add(color)
  return picker.next()
}

// Slots 1-2 follow the user's hand colours (Settings › Appearance) — a split
// piano still reads as two hands with a custom pair (the store also recolours
// an open song's pianos when the pair changes). A 4th+ piano cycles through
// the starting colours: not amber again, and never near the hands.
export function pianoFamilyColor(pianoIndex: number): string {
  if (pianoIndex === 0) return handHex().lh
  if (pianoIndex === 1) return handHex().rh
  if (pianoIndex < PIANO_FAMILY_COLORS.length) return PIANO_FAMILY_COLORS[pianoIndex]
  const deck = autoDeck()
  return deck[(pianoIndex - PIANO_FAMILY_COLORS.length) % deck.length]
}
