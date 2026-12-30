import { Minus, Plus } from 'lucide-react'
import { t } from '../../utils/i18n'
import './practiceNumbers.css'

export function PracticeNumber({
  label,
  value,
  min,
  max,
  change,
  step = change,
}: {
  label: string
  value: number
  min: number
  max: number
  change: (n: number) => void
  step?: (n: number) => void
}) {
  const valid = Number.isInteger(value) && value >= min && value <= max
  return (
    <div className="practice-number" role="group" aria-label={label}>
      <span>{label}</span>
      <div>
        <button
          type="button"
          disabled={valid && value === min}
          aria-label={t`Decrease ${label}`}
          onClick={() => step(valid ? value - 1 : min)}
        >
          <Minus size={16} />
        </button>
        <input
          type="number"
          inputMode="numeric"
          aria-label={label}
          min={min}
          max={max}
          step={1}
          aria-invalid={!valid}
          value={Number.isFinite(value) ? value : ''}
          onChange={(e) => change(e.currentTarget.valueAsNumber)}
        />
        <button
          type="button"
          disabled={valid && value === max}
          aria-label={t`Increase ${label}`}
          onClick={() => step(valid ? value + 1 : max)}
        >
          <Plus size={16} />
        </button>
      </div>
    </div>
  )
}
