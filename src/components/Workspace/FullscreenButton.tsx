import { createPortal } from 'react-dom'
import { useFullscreenSlot } from './playerNavBottom'
import { Maximize2, Minimize2 } from 'lucide-react'
import { t } from '../../utils/i18n'
import { IconAction } from './Controls'
import { setFullscreen, useFullscreen } from './fullscreen'

export function FullscreenButton() {
  const active = useFullscreen(s => s.active)
  const slot = useFullscreenSlot()
  const label = active ? t`Exit fullscreen` : t`Fullscreen`
  const button = (
    <IconAction label={label} hint={label + " (F11)"} aria-label={label} data-fullscreen-toggle
      aria-pressed={active} aria-keyshortcuts="F11" onClick={() => setFullscreen(!active)}>
      {active ? <Minimize2 /> : <Maximize2 />}
    </IconAction>
  )
  return slot ? createPortal(button, slot) : button
}
