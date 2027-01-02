import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import type { VisualPreset } from '../../utils/visualPresets'

const labels: Record<VisualPreset, string> = {
  classic: t`Subtle`,
  neon: t`Glow`,
  neonMist: t`Mist`,
  cinematic: t`Cinematic`,
}

export function VisualPresets() {
  const selected = useStore(s => s.hitEffectsEnabled ? s.visualPreset : 'off')
  return <div className="visual-field">
    <select aria-label={t`Waterfall effects`} value={selected} onChange={e => {
      const value = e.currentTarget.value
      if (value === 'off') return useStore.getState().setHitEffectsEnabled(false)
      useStore.setState({ visualPreset: value as VisualPreset, hitEffectsEnabled: true })
    }}>
      <option value="off">{t`Off`}</option>
      {Object.entries(labels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select>
  </div>
}
