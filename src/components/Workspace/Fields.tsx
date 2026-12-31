import type { ReactNode } from 'react'

type FieldProps = {
  label: string
  value: string
  onValue: (value: string) => void
}

export function SelectField({ label, value, onValue, children }: FieldProps & { children: ReactNode }) {
  return (
    <select aria-label={label} value={value} onChange={(event) => onValue(event.currentTarget.value)}>
      {children}
    </select>
  )
}

export function SearchField({ label, value, onValue, placeholder }: FieldProps & { placeholder?: string }) {
  return (
    <input
      type="search"
      aria-label={label}
      placeholder={placeholder ?? label}
      value={value}
      onChange={(event) => onValue(event.currentTarget.value)}
    />
  )
}

export function Toggle({
  label,
  checked,
  onValue,
  title,
}: {
  label: string
  checked: boolean
  onValue: (checked: boolean) => void
  title?: string
}) {
  return (
    <label className="ws-toggle" data-hint={title}>
      <input type="checkbox" checked={checked} onChange={(event) => onValue(event.currentTarget.checked)} />
      {label}
    </label>
  )
}
