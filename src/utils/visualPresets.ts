const neon = { intensity: 1.5, spread: 4, threshold: 0.4 }
export const visualPresets = {
  classic: { pattern: 'neonGlow', intensity: 0.7, spread: 2, threshold: 0.6 },
  neon: { pattern: 'neonGlow', ...neon },
  neonMist: { pattern: 'neonMist', ...neon },
  cinematic: { pattern: 'neonMist', intensity: 2.4, spread: 7, threshold: 0.25 },
} as const

export type VisualPreset = keyof typeof visualPresets

// Older preferences stored the individual renderer settings.
export function readVisualPreset(prefs: {
  visualPreset?: unknown
  hitEffectPattern?: unknown
  hitEffectBloomIntensity?: number
  hitEffectBloomSpread?: number
}): VisualPreset {
  const id = prefs.visualPreset
  if (typeof id === 'string' && Object.hasOwn(visualPresets, id)) return id as VisualPreset
  if (prefs.hitEffectPattern === 'neonGlow')
    return (prefs.hitEffectBloomIntensity ?? 1.5) < 1.1 ? 'classic' : 'neon'
  if (prefs.hitEffectPattern === 'mist') return 'neonMist'
  if (prefs.hitEffectPattern === 'neonMist' &&
      !((prefs.hitEffectBloomIntensity ?? 0) >= 2 && (prefs.hitEffectBloomSpread ?? 0) >= 6))
    return 'neonMist'
  return 'cinematic'
}
