import { useStore } from '../../store'
import type { HitEffectPattern } from '../../types'
import { t } from '../../utils/i18n'

export const HIT_EFFECT_DESCRIPTIONS: Record<HitEffectPattern, string> = {
  neonGlow: t`A thin line of light blooms in the note colour at each strike.`,
  mist: t`Soft wisps rise from the played key and fade away.`,
  neonMist: t`A bright strike leaves a soft trail of coloured mist.`,
  glowBloom: t`Soft radial glow that blooms outward and fades.`,
  rippleRing: t`Expanding concentric rings, like a ripple in water.`,
  particleBurst: t`Small particles spray upward and fall back down with gravity.`,
  smokePlume: t`Soft blurred smoke wisps drift upward, shifting color as they dissipate.`,
  colorAura: t`A soft glowing blob that pulses outward while cycling through colors.`,
  starburstNova: t`Sharp radiating rays with a bright flash — explosive and energetic.`,
  cometTrail: t`A bright streak shoots upward with a fading trail behind it.`,
}

export function EffectPicker() {
  const pattern = useStore(s => s.hitEffectPattern)
  const enabled = useStore(s => s.hitEffectsEnabled)
  const names: Record<HitEffectPattern, string> = {
    neonMist: t`Neon Mist`, neonGlow: t`Neon Glow`, mist: t`Mist`,
    glowBloom: t`Glow Bloom`, rippleRing: t`Ripple Ring`, particleBurst: t`Particle Burst`,
    smokePlume: t`Smoke Plume`, colorAura: t`Color Aura`,
    starburstNova: t`Starburst Nova`, cometTrail: t`Comet Trail`,
  }
  return (
    <select
      aria-label={t`Pattern`}
      value={enabled ? pattern : 'off'}
      onChange={e => {
        const value = e.currentTarget.value
        if (value === 'off') useStore.getState().setHitEffectsEnabled(false)
        else useStore.setState({ hitEffectsEnabled: true, hitEffectPattern: value as HitEffectPattern })
      }}
      style={{
        width: '100%', minHeight: 'var(--pf-hit, 36px)', font: 'inherit', color: 'var(--text-active)',
        background: 'var(--bg-tile)', border: '1px solid var(--border2)', borderRadius: 6,
      }}
    >
      {!enabled && <option value="off">{t`Off`}</option>}
      {(Object.keys(names) as HitEffectPattern[]).map(p => (
        <option key={p} value={p} title={HIT_EFFECT_DESCRIPTIONS[p]}>{names[p]}</option>
      ))}
    </select>
  )
}

export function VisualPresets() {
  const enabled = useStore(s => s.hitEffectsEnabled)
  const pattern = useStore(s => s.hitEffectPattern)
  const intensity = useStore(s => s.hitEffectBloomIntensity)
  const spread = useStore(s => s.hitEffectBloomSpread)
  const threshold = useStore(s => s.hitEffectBloomThreshold)
  const presets = [
    {name:t`Classic`, hitEffectPattern:'neonGlow', hitEffectBloomIntensity:0.7, hitEffectBloomSpread:2, hitEffectBloomThreshold:0.6},
    {name:t`Neon Mist`, hitEffectPattern:'neonMist', hitEffectBloomIntensity:1.5, hitEffectBloomSpread:4, hitEffectBloomThreshold:0.4},
    {name:t`Cinematic`, hitEffectPattern:'neonMist', hitEffectBloomIntensity:2.4, hitEffectBloomSpread:7, hitEffectBloomThreshold:0.25},
  ] as const
  const selected = presets.findIndex(p => p.hitEffectPattern === pattern && p.hitEffectBloomIntensity === intensity && p.hitEffectBloomSpread === spread && p.hitEffectBloomThreshold === threshold)
  return <label className="pf-options">{t`Visual preset`}
    <select value={!enabled ? 'off' : selected} onChange={e => {
      if (e.target.value === 'off') return useStore.getState().setHitEffectsEnabled(false)
      const {name, ...settings} = presets[Number(e.target.value)]
      useStore.setState({...settings, hitEffectsEnabled:true})
    }}>
      <option value="off">{t`Minimal`}</option>
      {presets.map((p,i) => <option key={i} value={i}>{p.name}</option>)}
      {enabled && selected < 0 && <option value={-1} disabled>{t`Custom`}</option>}
    </select>
  </label>
}
