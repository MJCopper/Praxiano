import { createContext, useContext, useId, useState, type ReactNode } from 'react'

export const CompactSettings = createContext(false)
export const ExpandedSettings = createContext<{
  titles: ReadonlySet<string>
  toggle: (title: string) => void
} | null>(null)

export function SettingsSection({ title, children, collapsible = false }: { title: string; children: ReactNode; collapsible?: boolean }) {
  const compact = useContext(CompactSettings) || collapsible
  const sections = useContext(ExpandedSettings)
  const expanded = !compact || !sections || sections.titles.has(title)
  // Delay mounting diagnostics and other expensive controls until first use.
  // Keep them mounted afterwards so folding the section preserves local edits.
  const [visited, setVisited] = useState(expanded)
  if (expanded && !visited) setVisited(true)
  const id = useId()
  return <div className="settings-disclosure">
    {compact && sections && <button type="button" aria-expanded={expanded} aria-controls={id}
      onClick={() => sections.toggle(title)}>{title}</button>}
    <div id={id} hidden={!expanded}>{visited && children}</div>
  </div>
}
