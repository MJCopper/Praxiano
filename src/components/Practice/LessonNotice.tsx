import { usePlayerNavBottom } from '../Workspace/playerNavBottom'
import type { CSSProperties, ReactNode } from 'react'
import { X } from 'lucide-react'
import { isAndroidApp } from '../../platform/android/runtime'
import { t } from '../../utils/i18n'
import { DragGrip } from '../DragGrip'
import { UNDER_HEADER, useDragAnywhere } from './practiceBar'
import './lessonNotice.css'

type Props = {
  placement: 'first-lesson' | 'trial-card' | 'pick-a-song'
  title: string
  close: () => void
  children: ReactNode
  actions?: ReactNode
}

export function LessonNotice({ placement, title, close, children, actions }: Props) {
  const navBottom = usePlayerNavBottom()
  const { off, dragProps } = useDragAnywhere(placement)
  const picker = placement === 'pick-a-song'
  const pinned = isAndroidApp
  return (
    <div
      {...(pinned ? {} : dragProps)}
      role="dialog"
      data-practice-picker={picker || undefined}
      aria-label={title}
      className="app-no-drag praxiano-modal-glow lesson-notice"
      style={
        {
          '--notice-top': navBottom
            ? `${navBottom + 8 + (pinned ? 0 : off.y)}px`
            : pinned
              ? 'calc(env(safe-area-inset-top, 0px) + 60px)'
              : `clamp(12px, ${UNDER_HEADER + off.y}px, max(12px, 100dvh - 340px))`,
          '--notice-x': pinned ? '0px' : `${off.x}px`,
          '--_modal-shadow': 'var(--elevation-popover)',
          zIndex: placement === 'first-lesson' ? 9750 : 950,
        } as CSSProperties
      }
    >
      <header style={{ cursor: pinned ? 'default' : 'grab' }}>
        {!pinned && <DragGrip />}
        <h2>{title}</h2>
        <button
          onClick={close}
          aria-label={picker ? t`Leave practice mode` : t`Close`}
          data-hint={picker ? t`Leave practice mode (Esc)` : undefined}
        >
          <X size={18} />
        </button>
      </header>
      <div data-no-drag="" tabIndex={0} className="lesson-notice-copy">
        {children}
      </div>
      {actions && <footer data-no-drag="">{actions}</footer>}
    </div>
  )
}
