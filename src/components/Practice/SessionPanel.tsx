import { usePracticing } from '../../piano/usePianoTransport'
import { usePlayerNavBottom } from '../Workspace/playerNavBottom'
import './sessionLayout.css'
import { RoundFacts } from './PracticeFeedback'
import { isAndroidApp } from '../../platform/android/runtime'
import { useEffect, type CSSProperties } from 'react'
import { Download, X } from 'lucide-react'
import { UNDER_HEADER, popTitle, useDragAnywhere, featLabel } from './practiceBar'
import Tooltip from '../Tooltip'
import { DragGrip } from '../DragGrip'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import { useSession, currentSession, toggleCard, type SessionTab } from '../../practice/session'
import { cachedHistory, allTakes } from '../../practice/history'
import { takesCsv } from '../../practice/words'
import { openReview, closeReview, reviewableTakes } from '../../practice/review'
import { useReview } from '../../practice/reviewState'
import { ProgressTab, openProgress, closeProgress, useProgress } from './PracticeProgress'
import { ReviewTab } from './PracticeReview'

// ── The Session panel (20. 12., the user; the practice log before): one window, three
// pages. Overview: where you are with it and one thing to do next. Review: how each
// note went, on the piano roll. Progress: how the song has come along. Opened from
// SESSION in the header, or with Stop, and closed when you play again; it opens on
// the page you last looked at. The tabs and × keep their place whichever page shows. ──

type Tab = SessionTab

/** Which page is showing, if any */
function useSessionTab(): Tab | null {
  const review = useReview((s) => s.open)
  const progress = useProgress((s) => s.open)
  const card = useSession((s) => s.cardOpen && !!s.card)
  const active = usePracticing()
  const playing = useStore((s) => s.playbackState === 'playing')
  if (!active) return null
  if (review) return 'review' // plays its own passages: it stays
  if (playing) return null
  return progress ? 'progress' : card ? 'overview' : null
}
export const useSessionOpen = (): boolean => useSessionTab() !== null

/** The window closed, whichever page was showing */
export function closeSession(): void {
  useSession.setState({ returnToLog: false, cardOpen: false, cardNew: false })
  closeReview()
  closeProgress(false)
  useSession.setState({ returnToLog: false, cardOpen: false })
}
/** SESSION in the header: closed, or open on the page you last looked at */
export function toggleSession(): void {
  if (useReview.getState().open || useProgress.getState().open || useSession.getState().cardOpen) {
    closeSession()
    return
  }
  const last = useSession.getState().lastTab
  toggleCard(true) // the words are read, or taken from the last time
  if (last === 'progress' || (last === 'review' && reviewableTakes().length > 0)) show(last)
  else if (!useSession.getState().cardOpen) show('progress')
}

function show(tab: Tab): void {
  const s = useSession.getState()
  useSession.setState({ lastTab: tab })
  if (tab === 'review') {
    openReview(s.card?.take, s.card?.focus?.from)
    return
  }
  if (tab === 'progress') {
    openProgress()
    return
  }
  useSession.setState({ returnToLog: false })
  closeReview()
  closeProgress(false)
  toggleCard(true)
}

async function saveNumbers(): Promise<void> {
  const { song } = currentSession()
  if (!song) return
  const takes = allTakes(cachedHistory(song))
  if (!takes.length) return
  const base = song
    .replace(/\\/g, '/')
    .split('/')
    .pop()!
    .replace(/\.midi?$/i, '')
  await window.electronAPI?.practiceSaveCsv?.(`${base} - ${t`practice`}.csv`, takesCsv(takes))
}

// ── Overview: a headline, what happened, and NEXT UP with a button that loops the bars
// it's about. Never a grade. Switched off in Settings › Practice mode. ──
function OverviewTab() {
  const card = useSession((s) => s.card)
  if (!card) return null
  return (
    <div className="session-overview">
      {card.when && <small>{card.when}</small>}
      <h3>{card.headline}</h3>
      <RoundFacts take={card.take} summary={card} />
    </div>
  )
}

export default function SessionPanel() {
  const tab = useSessionTab()
  const hasLog = useSession((s) => s.hasLog || !!s.card)
  const sample = useProgress((s) => s.sample)
  const navBottom = usePlayerNavBottom()
  const { off, dragProps } = useDragAnywhere('practice-session')

  // Esc closes it (the review has its own keys: PracticeReview)
  useEffect(() => {
    if (!tab || tab === 'review') return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[role="menu"], [aria-modal="true"]')) return
      e.preventDefault()
      e.stopImmediatePropagation()
      closeSession()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [tab])

  if (!tab) return null
  const panelTop = (navBottom ? navBottom + 8 : isAndroidApp ? 12 : UNDER_HEADER) + (isAndroidApp ? 0 : off.y)
  const canSave =
    !isAndroidApp &&
    !!currentSession().song &&
    !!window.electronAPI?.practiceSaveCsv &&
    allTakes(cachedHistory(currentSession().song!)).length > 0
  const tabs: [Tab, string, string, boolean][] = [
    ['overview', t`Overview`, t`How it went, and what to do next.`, hasLog],
    [
      'review',
      t`Review`,
      t`How each note went, on the piano roll, bar by bar.`,
      reviewableTakes().length > 0,
    ],
    ['progress', t`Progress`, t`How this song has come along, day by day.`, true],
  ]

  return (
    <div
      {...(isAndroidApp ? {} : dragProps)}
      className="app-no-drag praxiano-modal-glow"
      role="dialog"
      aria-label={t`Practice Review`}
      data-session-panel={tab}
      style={
        {
          position: 'fixed',
          top: panelTop,
          left: isAndroidApp ? '50%' : `calc(50% + ${off.x}px)`,
          transform: 'translateX(-50%)',
          zIndex: 950,
          cursor: isAndroidApp ? 'default' : 'grab',
          gridTemplateColumns: 'minmax(0, 1fr)',
          overflow: 'hidden',
          maxHeight: `calc(100dvh - ${Math.max(panelTop, 0) + 12}px)`,
          gridTemplateRows: 'auto minmax(0, 1fr)',
          width: 'min(640px, calc(100vw - 32px))',
          boxSizing: 'border-box',
          padding: '10px 14px 14px 12px',
          borderRadius: 'var(--radius-md)',
          background: 'var(--bg-tooltip)',
          border: '1px solid var(--accent-amber-strong)',
          fontFamily: 'var(--font-ui)',
          color: 'var(--text-default)',
          display: 'grid',
          rowGap: 12,
          '--_modal-shadow': 'var(--elevation-popover)',
        } as CSSProperties
      }
    >
      <div className="session-heading">
        <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          {!isAndroidApp && <DragGrip />}
          <span style={{ ...featLabel, ...popTitle }}>{t`Practice Review`}</span>
          {sample && <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>made up (Dev Tools)</span>}
        </span>
        <div
          role="tablist"
          aria-label={t`Practice Review`}
          onKeyDown={(event) => {
            const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End']
            if (!keys.includes(event.key)) return
            event.preventDefault()
            event.stopPropagation()
            const enabled = Array.from(
              event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'),
            )
            const index = enabled.indexOf(event.target as HTMLButtonElement)
            const next =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? enabled.length - 1
                  : (index + (event.key === 'ArrowLeft' ? -1 : 1) + enabled.length) % enabled.length
            enabled[next]?.focus()
            enabled[next]?.click()
          }}
        >
          {tabs.map(([id, label, tip, can]) => (
            <Tooltip key={id} title={label} description={tip}>
              <button
                role="tab"
                aria-selected={tab === id}
                disabled={!can}
                onClick={() => {
                  if (tab !== id) show(id)
                }}
                id={`session-${id}`}
                aria-controls="session-content"
                tabIndex={tab === id ? 0 : -1}
              >
                {label}
              </button>
            </Tooltip>
          ))}
        </div>
        <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10 }}>
          {canSave && (
            <Tooltip title={t`Save`} description={t`Your numbers for this song, as a table (CSV).`}>
              <button
                aria-label={t`Save CSV`}
                onClick={() => {
                  void saveNumbers()
                }}
              >
                <Download size={17} />
              </button>
            </Tooltip>
          )}
          <button onClick={closeSession} aria-label={t`Close`}>
            <X size={18} />
          </button>
        </span>
      </div>
      <div key={tab} role="tabpanel" id="session-content" aria-labelledby={`session-${tab}`} tabIndex={0}>
        {tab === 'overview' ? (
          <OverviewTab />
        ) : tab === 'review' ? (
          <ReviewTab onClose={closeSession} />
        ) : (
          <ProgressTab />
        )}
      </div>
    </div>
  )
}
