import { useStore } from '../store'
import { handPaletteVersion } from './handPalette'

// Queue effects at the input or scheduled playback event. A renderer drains
// them on its next frame. Practice feedback comes from the note matcher.
export interface HitEffectEvent {
  midi: number
  color: string
  velocity?: number
  matchedTime?: number
}

const MAX_PENDING_EFFECTS = 512
let _queue: HitEffectEvent[] = []
let practiceEffects = false
const listeners = new Set<() => void>()

export function onHitEffect(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (!listeners.size) _queue = []
  }
}

// ── Resolve --text-amber to a real hex string, once, cached ──────────────────
// Events pushed here end up in PianoRoll's parseInt(hit.color.replace('#',''), 16)
// for PixiJS's numeric fill color — a var() string can't be parsed as hex there,
// so the "no track color" fallback used by useAudioEngine.ts / useSamplesEngine.ts
// resolves the token to a literal hex once instead of hardcoding it a second time.
// Same rationale as PianoRoll.tsx's resolvePianoRollColorsFromCSS().
const cssColor = (token: string) => typeof getComputedStyle === 'function'
  ? getComputedStyle(document.documentElement).getPropertyValue(token).trim() || '#b09aff'
  : '#b09aff'

let _amberHex: string | null = null
export function amberHex(): string {
  if (!_amberHex) {
    _amberHex = cssColor('--text-amber')
  }
  return _amberHex
}

// ── Resolve any var(--token) string to its literal hex, cached per token ─────
// resolveHandAwareColor() (handColors.ts) returns HAND_LH_CSS/HAND_RH_CSS —
// raw 'var(--hand-lh)' strings — which is correct for the DOM-rendered
// keyboard glow (CSS resolves it natively) but not for PixiJS's
// parseInt(color.replace('#',''), 16), which turns an unresolved var()
// string into NaN. NaN fed to Graphics.fill/stroke throws on every frame —
// silent-looking bug in dev (console noise), effect-flood crash in a
// packaged build. Resolved once here so every caller of pushHitEffect is
// covered without touching each color source individually.
const _cssVarHex = new Map<string, string>()
let _cssVarHexVersion = 0
function resolveCssColor(color: string): string {
  const m = /^var\((--[\w-]+)\)$/.exec(color)
  if (!m) return color
  // the user changed their hand colours — --hand-lh/--hand-rh resolve anew
  if (_cssVarHexVersion !== handPaletteVersion()) { _cssVarHex.clear(); _cssVarHexVersion = handPaletteVersion() }
  const token = m[1]
  let hex = _cssVarHex.get(token)
  if (!hex) {
    hex = cssColor(token)
    _cssVarHex.set(token, hex)
  }
  return hex
}

export function setPracticeHitEffectMode(active: boolean): void {
  if (active === practiceEffects) return
  practiceEffects = active
  _queue = []
}

export function pushHitEffect(midi: number, color: string, matchedPractice = false, matchedTime?: number, velocity?: number): void {
  if (!listeners.size || _queue.length >= MAX_PENDING_EFFECTS || !useStore.getState().hitEffectsEnabled) return
  // Playback, previews and ungraded key lights can generate effects in
  // standard playback. While practising, only a matcher hit can do so.
  if (practiceEffects !== matchedPractice) return
  _queue.push({ midi, color: resolveCssColor(color), matchedTime, velocity })
  if (_queue.length === 1) for (const listener of listeners) listener()
}

export function drainHitEffects(): HitEffectEvent[] {
  if (_queue.length === 0) return _queue
  const drained = _queue
  _queue = []
  return drained
}
