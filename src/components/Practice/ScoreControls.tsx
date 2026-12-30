import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react'
import { useState } from 'react'
import { t } from '../../utils/i18n'
import './scoreControls.css'

const pdfSizes = Array.from({ length: 11 }, (_, i) => 0.5 + i * 0.25)
const scoreSizes = [0.75, 1, 1.5, 2, 3]

export function ScoreZoom({
  value,
  change,
  pdf = false,
}: {
  value: number
  change: (zoom: number) => void
  pdf?: boolean
}) {
  const sizes = pdf ? pdfSizes : scoreSizes
  const lower = [...sizes].reverse().find((n) => n < value)
  const higher = sizes.find((n) => n > value)
  return (
    <div className="score-stepper" role="group" aria-label={t`Zoom`}>
      <button
        aria-label={t`Zoom out`}
        disabled={lower === undefined}
        onClick={() => lower !== undefined && change(lower)}
      >
        <Minus size={16} />
      </button>
      <select
        aria-label={t`Score size`}
        value={value}
        onChange={(e) => {
          change(Number(e.target.value))
          e.target.blur()
        }}
      >
        {(sizes.includes(value) ? sizes : [...sizes, value].sort((a, b) => a - b)).map((n) => (
          <option key={n} value={n}>
            {Math.round(n * 100)}%
          </option>
        ))}
      </select>
      <button
        aria-label={t`Zoom in`}
        disabled={higher === undefined}
        onClick={() => higher !== undefined && change(higher)}
      >
        <Plus size={16} />
      </button>
    </div>
  )
}

export function PageControls({
  page,
  total,
  turn,
}: {
  page: number
  total: number
  turn: (delta: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  function commit() {
    const n = Number(draft)
    if (Number.isInteger(n) && n >= 1 && n <= total && n !== page) turn(n - page)
    setDraft(null)
  }
  return (
    <div className="score-stepper" role="group" aria-label={t`Pages`}>
      <button aria-label={t`Previous page`} disabled={page <= 1} onClick={() => turn(-1)}>
        <ChevronLeft size={18} />
      </button>
      <input
        aria-label={t`Page number`}
        inputMode="numeric"
        value={draft ?? page}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            e.currentTarget.blur()
          }
          if (e.key === 'Escape') {
            e.stopPropagation()
            setDraft(null)
          }
        }}
      />
      <span>/ {total}</span>
      <button aria-label={t`Next page`} disabled={page >= total} onClick={() => turn(1)}>
        <ChevronRight size={18} />
      </button>
    </div>
  )
}
