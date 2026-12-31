import { SlidersHorizontal, X } from 'lucide-react'
import { t } from '../../utils/i18n'
import { ToolbarLabel } from '../Transport/ToolbarLabel'
import type { ReactNode, ButtonHTMLAttributes } from 'react'
import './workspace.css'

export function Action({
  primary,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  return <button type="button" data-primary={primary || undefined} {...props} />
}
export function Segments<T extends string>({
  label,
  values,
  value,
  choose,
}: {
  label: string
  values: readonly (readonly [T, string])[]
  value: T
  choose: (v: T) => void
}) {
  return (
    <div className="ws-segments" role="group" aria-label={label}>
      {values.map(([id, text]) => (
        <Action key={id} aria-pressed={id === value} onClick={() => choose(id)}>
          {text}
        </Action>
      ))}
    </div>
  )
}
export function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="course-card ws-card">
      <h3>{title}</h3>
      {children}
    </section>
  )
}
export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  return (
    <label className="ws-meter">
      {label}
      <progress value={Math.min(max, value)} max={max} />
    </label>
  )
}

export function Stepper({
  label,
  value,
  min,
  max,
  change,
  hints,
}: {
  label: string
  value: number
  min: number
  max: number
  hints?: { decrease: string; value: string; increase: string }
  change: (n: number) => void
}) {
  return (
    <div className="ws-stepper" role="group" aria-label={label}>
      <Action data-hint={hints?.decrease} aria-label={label + ' −'} disabled={value <= min} onClick={() => change(value - 1)}>
        −
      </Action>
      <input
        aria-label={label}
        data-hint={hints?.value}
        type="number"
        min={min}
        max={max}
        key={value}
        defaultValue={value}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        onBlur={(e) => {
          const n = e.currentTarget.valueAsNumber
          const result = Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : value
          e.currentTarget.value = String(result)
          if (value !== result) change(result)
        }}
      />
      <Action data-hint={hints?.increase} aria-label={label + ' +'} disabled={value >= max} onClick={() => change(value + 1)}>
        +
      </Action>
    </div>
  )
}

export function IconAction({
  label,
  children,
  hint,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; hint?: string }) {
  return (
    <Action className="toolbar-icon-action app-no-drag" aria-label={label} data-hint={hint} {...props}>
      {children}
      <ToolbarLabel>{label}</ToolbarLabel>
    </Action>
  )
}

export function FilterActions({
  filtersId,
  filtersOpen,
  showFilters,
  filterCount,
  clearFilters,
  search = '',
}: {
  filtersId: string
  filtersOpen: boolean
  showFilters: (open: boolean) => void
  filterCount: number
  clearFilters: () => void
  search?: string
}) {
  return (
    <>
      <Action
        aria-label={t`Filters`}
        data-hint={filterCount ? t`${filterCount} active filters` : t`Filters`}
        aria-expanded={filtersOpen}
        aria-controls={filtersId}
        onClick={() => showFilters(!filtersOpen)}
      >
        <SlidersHorizontal size={16} />
        {t`Filters`}
        {filterCount > 0 && <span className="ws-count">{filterCount}</span>}
      </Action>
      {(filterCount > 0 || search) && (
        <Action aria-label={t`Clear filters`} data-hint={t`Clear filters`} onClick={clearFilters}>
          <X size={17} />
        </Action>
      )}
    </>
  )
}
