import type { ReactNode } from 'react'

export function ToolbarLabel({ children }: { children: ReactNode }) {
  return <span className="toolbar-label">{children}</span>
}
