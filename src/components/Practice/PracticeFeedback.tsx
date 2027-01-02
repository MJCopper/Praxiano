import { HandReview } from './HandReview'
import { GraduationCap, X } from 'lucide-react'
import { useLiveFeedback, useLiveValue } from '../../practice/useLiveFeedback'
import LoopBars from './LoopBars'
import { ToolbarMetronome } from '../Transport/TopBar'
import { PianoSpeed } from '../Workspace/PianoSpeed'
import { usePianoToolbar, usePianoSpeed } from '../../piano/usePianoTransport'
import { useQuickPractice, showQuickPractice } from '../Workspace/CoachSlot'
import {NoteMetrics} from './NoteMetrics'
import { QuickArrangements } from './ArrangementPicker'
import { PracticeModes } from './PracticeModes'
import { HandChoice, HandRange } from './PracticeHands'
import { ViewPicker, usePlayerView } from '../Workspace/ViewPicker'
import { HandOptions } from './HandGuide'
import GuidedPractice from './GuidedPractice'
import { PracticeMixer } from './PracticeMixer'
import { waitedForNotes } from '../../practice/progressByHand'
import { compareRepair } from '../../practice/curriculum'
import { useCourse } from '../../store/curriculum'
import { visit } from '../Workspace/navigation'
import { Analysis, Mentor, MentorOptions, useMentorSession } from './Mentor'
import './feedback.css'
// Adapted from HOAI-droid/Pianooo PracticeUI.tsx (3c09a3a, GPL-3.0).
// Praxiano uses the existing take matcher and local history. 2026-12-29.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { t } from '../../utils/i18n'
import { useStore } from '../../store'
import { usePractice } from '../../practice/practiceMode'
import { useFeedback, compareRound, difficultBar, type Verdict } from '../../practice/roundFeedback'
import { useSession, currentSession, practiseBars, type Card } from '../../practice/session'
import { useReview } from '../../practice/reviewState'
import { allTakes, cachedHistory } from '../../practice/history'
import { noteAccuracy, type TakeRecord } from '../../practice/take'
import { useWaiting } from '../../practice/listen'
import { PianoEngine } from '../../piano/PianoEngine'
import { useMic } from '../../practice/acoustic'
import { QuickInputs } from './PracticeInputs'

function judgementText(kind: Verdict) {
  switch (kind) {
    case 'early':
      return { text: t`Early`, color: 'var(--text-amber)' }
    case 'late':
      return { text: t`Late`, color: 'var(--text-amber)' }
    default:
      return null
  }
}

export function PracticeStats({ accuracyShown }: { accuracyShown: boolean }) {
  const enabled = useFeedback(s => s.hud)
  const ready = usePractice(s => s.songReady)
  const review = useReview(s => s.open)
  const card = useSession(s => s.cardOpen)
  const playing = useStore(s => s.playbackState === 'playing')
  const waiting = useWaiting(s => s.holding)
  return enabled && ready && !review && !card && (playing || waiting) ? <Live accuracyShown={accuracyShown} /> : null
}

function Live({ accuracyShown }: { accuracyShown: boolean }) {
  const live = useLiveFeedback()
  const mic = useMic((s) => s.enabled)
  const [expired, expire] = useState(0)
  const judge = live.verdict && expired !== live.at ? judgementText(live.verdict) : null
  const showJudge = !!judge
  useEffect(() => {
    if (!showJudge) return
    const timer = setTimeout(() => expire(live.at), 850)
    return () => clearTimeout(timer)
  }, [live.at, showJudge])
  if (!live.verdict || (accuracyShown && !mic && !judge)) return null
  return (
    <span className="practice-stats">
      {mic ? (
        t`${live.hit} cue notes`
      ) : !accuracyShown && (
        <>
          {noteAccuracy(live)}% · ✓ {live.hit} · {t`Streak`} {live.streak}
        </>
      )}
      {judge && <b style={{ color: judge.color }}>{judge.text}</b>}
    </span>
  )
}

export function RoundFacts({ take: k, summary }: { take: TakeRecord; summary?: Card }) {
  const { song, session } = currentSession()
  const takes = session?.takes ?? []
  const earlier = [...allTakes(song ? cachedHistory(song) : null, session?.id), ...takes]
  const repair = useCourse((s) => s.repair)
  const change =
    repair && repair.path === song ? compareRepair(k, earlier, repair.bar, repair.after) : undefined
  const accuracy = noteAccuracy(k.counts)
  const wait = waitedForNotes(k)
  const result = compareRound(k, earlier)
  const bar = summary ? difficultBar(k, earlier) : null
  const diff = result?.previous === undefined ? null : result.score - result.previous
  const seconds = Math.round(takes.reduce((v, k) => v + k.realSec, 0))
  const first =
    summary && result ? takes.find((v) => compareRound(k, [v])?.previous !== undefined) : undefined
  const start = first ? noteAccuracy(first.counts) : null
  const focus = summary?.focus
  const path = useStore((s) => s.midi?._filePath)
  const repeat = (from: number, to: number) => {
    const at = practiseBars(from, to, { hand: k.hand, wait })
    if (at !== null) useStore.setState({ currentTime: at })
  }
  return (
    <div className="round-facts">
      {change && repair && (
        <div>
          {t`After drill · bar ${repair.bar} · errors ${change.before} → ${change.now}`}
          {wait && (
            <>
              {' '}
              · {change.beforeWait.toFixed(1)} → {change.nowWait.toFixed(1)} s
            </>
          )}
        </div>
      )}
      {k.trial && <small>{t`Play as is · this result is not saved`}</small>}
      <div>
        {k.hand === 'L' ? t`Left` : k.hand === 'R' ? t`Right` : k.hand === 'B' ? t`Both` : t`Hand unknown`} ·{' '}
        {wait ? t`Wait` : t`Continuous`} · {k.speed}% {k.assisted && t`Assisted`}
      </div>
      {k.input === 'mic' ? (
        <div>
          {t`Microphone`} · {k.counts.hit}/{k.coverage?.expected ?? '–'} · {k.realSec}s
        </div>
      ) : (
        <NoteMetrics counts={k.counts} accuracy={accuracy} bestStreak={k.bestStreak} />
      )}
      {result && (
        <div style={{ color: 'var(--text-amber)' }}>
          {result.record ? t`New personal best` : t`Personal best`} {result.best}%
          {diff !== null && (
            <>
              {' '}
              · {t`Previous`} {result.previous}% ({diff > 0 ? '+' : ''}
              {diff} {t`points`})
            </>
          )}
        </div>
      )}
      {summary && <Analysis take={k} />}
      {summary && !!takes.length && (
        <div>
          {t`This session`} · {takes.length} {t`takes`} · {Math.floor(seconds / 60)}m {seconds % 60}s
          {start !== null && result && (
            <>
              {' '}
              · {start}% → {result.score}%
            </>
          )}
        </div>
      )}
      {summary?.lines.map((line, i) => (
        <p key={i}>{line}</p>
      ))}
      {summary && (summary.next || focus || bar !== null) && (
        <section className="round-next">
          <h4>{t`Next up`}</h4>
          {summary.next && <p>{summary.next}</p>}
          {(focus || bar !== null) && (
            <div className="round-actions">
              {focus && (
                <button data-primary="true" onClick={() => repeat(focus.from, focus.to)}>
                  {focus.from === focus.to
                    ? t`Revisit bar ${focus.from}`
                    : t`Revisit bars ${focus.from}–${focus.to}`}
                </button>
              )}
              {bar !== null && (focus?.from !== bar || focus.to !== bar) && (
                <button
                  data-primary={focus ? undefined : 'true'}
                  onClick={() => repeat(bar, bar)}
                >{t`Repeat difficult bar ${bar}`}</button>
              )}
              {bar !== null && path && (
                <button
                  onClick={() => {
                    visit('practice', '', true)
                    useCourse.setState({ selected: path, activeBar: bar, drillBar: bar })
                  }}
                >{t`Build a drill for bar ${bar}`}</button>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  )
}

const preference = 'practice.feedback.v1'
function save(patch: { hud?: boolean; autoBar?: boolean }) {
  useFeedback.setState(patch)
  const { autoBar, hud } = useFeedback.getState()
  void window.electronAPI.setPrefs({ [preference]: { autoBar, hud } }).catch(console.error)
}
function returnToTraining() {
  visit('today', '', true)
}

function PracticeTransport() {
  const { metronome } = usePianoToolbar()
  const title = useStore(s => s.midi?.fileName)
  const accuracy = useLiveValue(noteAccuracy)
  return <section className="pf-practice-controls">
    <strong data-hint={title}>{title}</strong>
    <div className="quick-speed-heading">
      <span>{t`Speed (%)`}</span>
      <span>{t`Accuracy`} {accuracy === null ? '—' : accuracy+'%'}</span>
    </div>
    <div className="quick-transport">
      <PianoSpeed />
      <LoopBars />
      <ToolbarMetronome unavailable={metronome ? undefined : t`Unavailable in this mode`} />
    </div>
  </section>
}
function revealQuickSection(event: Event) {
  const section = event.target
  if (!(section instanceof HTMLDetailsElement) || !section.open) return
  const column = section.closest<HTMLElement>('.quick-secondary')
  if (!column) return
  // Wait for lazy controls to mount. Keep the heading visible for long sections.
  requestAnimationFrame(() => {
    if (!section.isConnected || !section.open) return
    const scroll = column.scrollHeight > column.clientHeight ? column : column.parentElement!
    const bounds = scroll.getBoundingClientRect()
    const { top, bottom } = section.getBoundingClientRect()
    const clipped = bottom - bounds.bottom + 8
    if (clipped > 0) scroll.scrollTop += Math.max(0, Math.min(clipped, top - bounds.top))
  })
}

function Quick({ close }: { close: () => void }) {
  const frame = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = frame.current!
    dialog.showModal()
    dialog.addEventListener('toggle', revealQuickSection, true)
    const center = () => {
      dialog.style.margin = ''
      dialog.style.inset = ''
    }
    const viewport = window.visualViewport
    const fitKeyboard = () => {
      if (!viewport) return
      const hidden = Math.max(0, innerHeight - viewport.height)
      dialog.style.setProperty('--quick-top', viewport.offsetTop + 'px')
      dialog.style.setProperty('--quick-bottom', Math.max(0, hidden - viewport.offsetTop) + 'px')
      const input = document.activeElement
      if (hidden && input instanceof HTMLInputElement && dialog.contains(input))
        input.scrollIntoView({ block: 'nearest' })
    }
    fitKeyboard()
    viewport?.addEventListener('resize', fitKeyboard)
    viewport?.addEventListener('scroll', fitKeyboard)
    window.addEventListener('resize', center)
    return () => {
      viewport?.removeEventListener('resize', fitKeyboard)
      viewport?.removeEventListener('scroll', fitKeyboard)
      window.removeEventListener('resize', center)
      dialog.removeEventListener('toggle', revealQuickSection, true)
      dialog.close()
    }
  }, [])
  const { views, current } = usePlayerView()
  const [guide, setGuide] = useState(false)
  const { lessonOpen, way } = usePianoToolbar()
  const tracks = useStore((s) => s.tracks)
  const hud = useFeedback((s) => s.hud)
  const autoBar = useFeedback((s) => s.autoBar)
  return (
    <dialog ref={frame} className="quick-window praxiano-modal-glow app-no-drag"
      aria-label={t`Practice Controls`}
      onCancel={event => {
        event.preventDefault()
        const popup = event.currentTarget.querySelector<HTMLButtonElement>('[aria-haspopup="menu"][aria-expanded="true"]')
        if (popup) popup.click()
        else close()
      }}
      onClick={event => {
        if (event.target !== event.currentTarget) return
        const box = event.currentTarget.getBoundingClientRect()
        if (event.clientX < box.left || event.clientX > box.right ||
            event.clientY < box.top || event.clientY > box.bottom) close()
      }}>
      <header onPointerDown={event => {
        if (event.pointerType !== 'mouse' || event.button !== 0 || (event.target as Element).closest('button')) return
        const dialog = frame.current!
        const header = event.currentTarget
        const box = dialog.getBoundingClientRect()
        const dx = event.clientX - box.left
        const dy = event.clientY - box.top
        header.setPointerCapture(event.pointerId)
        header.onpointermove = e => {
          const left = Math.max(0, Math.min(innerWidth - box.width, e.clientX - dx))
          const top = Math.max(0, Math.min(innerHeight - box.height, e.clientY - dy))
          dialog.style.margin = '0'
          dialog.style.inset = top + 'px auto auto ' + left + 'px'
        }
        header.onlostpointercapture = () => { header.onpointermove = null }
      }}>
        <GraduationCap size={20} />
        <strong>{t`Practice Controls`}</strong>
        <button aria-label={t`Close`} onClick={close}><X size={20} /></button>
      </header>
      <div className="coach-options">
        <div className="quick-primary">
          <PracticeModes />
          {way !== 'perform' && <HandChoice />}
          {lessonOpen && <PracticeTransport />}
        </div>
        <div className="quick-secondary">
          <QuickInputs close={close} />
          <HandRange compact />
          <HandReview />
          <QuickArrangements close={close} />
          {tracks.length > 0 && <PracticeMixer compact />}
          {lessonOpen && (
            <details onToggle={(e) => setGuide(e.currentTarget.open)}>
              <summary>{t`Guided practice`}</summary>
              {guide && <GuidedPractice close={close} />}
            </details>
          )}
          <details>
            <summary>{t`Loops and guidance`}</summary>
            <MentorOptions />
          </details>
          <details>
            <summary>
              {t`View`} · {views[current].name}
            </summary>
            <ViewPicker close={close} />
          </details>
          <details>
            <summary>{t`Fingering and hand guides`}</summary>
            <HandOptions />
          </details>
          <details>
            <summary>{t`Feedback`}</summary>
            <label>
              <input type="checkbox" checked={hud} onChange={() => save({ hud: !hud })} />
              {t`Live feedback`}
            </label>
            <label>
              <input type="checkbox" checked={autoBar} onChange={() => save({ autoBar: !autoBar })} />
              {t`Loop recurring mistakes after a full song`}
            </label>
            <small>{t`Applies to manual practice at steady speed after two or more takes.`}</small>
          </details>
        </div>
      </div>
    </dialog>
  )
}
export function PracticeFeedback({ pdf }: { pdf: boolean }) {
  const menu = useQuickPractice(s => s.open)
  useEffect(() => () => showQuickPractice(false), [])
  const round = useFeedback((s) => s.round)
  const drill = useFeedback((s) => s.drill)
  const review = useReview((s) => s.open)
  const card = useSession((s) => s.cardOpen)
  const active = useStore((s) => s.playbackState === 'playing')
  const holding = useWaiting((s) => s.holding)
  const summary = useStore((s) => s.practiceSummaryEnabled)
  const ready = usePractice((s) => s.songReady)
  const speed = usePianoSpeed()
  const dismiss = () => useFeedback.setState({ round: null })
  useEffect(() => {
    let live = true
    void window.electronAPI
      .getPrefs([preference])
      .then((v) => {
        const prefs = v[preference]
        if (live && prefs) useFeedback.setState({ autoBar: prefs.autoBar === true, hud: prefs.hud !== false })
      })
      .catch(console.error)
    return () => {
      live = false
    }
  }, [])
  useEffect(() => {
    if (!round) return
    if (round.end === 'end' && (active || holding)) return
    const timer = setTimeout(
      () => {
        if (useFeedback.getState().round === round) dismiss()
      },
      round.end === 'loop' ? 3000 : 14000,
    )
    return () => clearTimeout(timer)
  }, [round, active, holding])
  useMentorSession(!ready || review || card)
  if (!ready || review || card) return null
  return (
    <div className="practice-coach" style={{ top: pdf ? 42 : 6 }}>
      <Mentor />
      {menu ? (
        <Quick close={() => showQuickPractice(false)} />
      ) : (
        <>
          {drill !== null && (
            <button
              onClick={() => {
                useStore.getState().setLoopRegionActive(false)
                useFeedback.setState({ drill: null })
              }}
            >{t`Repeating bar ${drill} · End loop`}</button>
          )}
          {(summary || round?.trial) && round && (round.end === 'loop' || (!active && !holding)) && (
            <div className="coach-round" role="region" aria-label={t`Results`}>
              <b>{round.end === 'loop' ? t`Loop result` : t`Song result`}</b>
              {round.ramp && speed !== round.speed && (
                <>
                  {' '}
                  · {round.speed}% → {speed}%
                </>
              )}
              <RoundFacts take={round} />
              <div className="round-actions">
                <button
                  data-primary="true"
                  onClick={() => {
                    dismiss()
                    PianoEngine.retryPassage(round.passage?.from ?? round.from)
                  }}
                >{t`Retry`}</button>
                {round.end === 'end' && <button onClick={returnToTraining}>{t`Next activity`}</button>}
                {round.trial && (
                  <button
                    onClick={() => {
                      dismiss()
                      usePractice.setState({ trialCard: true })
                    }}
                  >{t`Lesson options`}</button>
                )}
                <button onClick={dismiss}>{t`Dismiss`}</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
