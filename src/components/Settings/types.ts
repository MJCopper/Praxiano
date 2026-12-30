import type { ComponentType } from 'react'
import type { LucideIcon } from 'lucide-react'
import type { SettingId } from './catalog'

// ── One setting's controls. Words live in catalog.ts (same id); the
// Settings window card uses this definition. ──
export interface SettingDef {
  id: SettingId
  icon: LucideIcon
  // 'switch': Control is a Switch, drawn at the right of the name line.
  // 'inline': any small control drawn at the right of the name line (App Zoom).
  // 'choice': Control is a row of buttons / a stepper, drawn under the name.
  kind: 'switch' | 'inline' | 'choice'
  Control: ComponentType
  Glance?: ComponentType        // short at-a-glance line(s): shown in the window
  Extra?: ComponentType         // follow-up options / parameters: window only
  Description?: ComponentType   // richer window description (inline icons); falls back to catalog text
  NameSuffix?: ComponentType    // live value after the name, e.g. "— 100%"
  NameRight?: ComponentType     // small control or readout at the right end of the name line (choice settings)
  useVisible?: () => boolean    // hook; false hides the setting in both places
  badge?: 'beta'
  // 'controlFirst': the control right under the name, then the glance lines, then
  // the description (which may change with the choice), then the follow-up options
  layout?: 'controlFirst'
  notice?: boolean              // amber-bordered, for an information card
}
