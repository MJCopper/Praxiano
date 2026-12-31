import { PianoEngine } from '../../piano/PianoEngine'
import { waitedForNotes } from '../../practice/progressByHand'
import { useEffect } from 'react'
import { ChevronLeft, ChevronRight, Play, Square } from 'lucide-react'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import { whenText } from '../../practice/progress'
import Tooltip from '../Tooltip'
import { useReview, type ReviewUnit, type ReviewHear } from '../../practice/reviewState'
import {
  stepPassage,
  setUnit,
  hearAs,
  showTake,
  reviewMarks,
  countMarks,
  REVIEW_COLORS,
  type MarkKind,
} from '../../practice/review'
import type { TakeRecord } from '../../practice/take'

// ── The practice review (stage 5): the Review page of the Session panel ──────────
// Which bars you're looking at and how they went (a mark of its own shape per
// kind, with how many), moving on a bar or a screenful at a time, the passage
// going round with your notes, the part as written or both, and which take.
// ← → move, Space plays or stops the passage, Esc closes.

// The same shapes as on the piano roll
function Glyph({ kind }: { kind: MarkKind }) {
  const c = REVIEW_COLORS[kind]
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden style={{ flexShrink: 0 }}>
      {kind === 'fine' && <circle cx="6" cy="6" r="4.5" fill={c} />}
      {kind === 'early' && (
        <>
          <line x1="6" y1="1" x2="6" y2="4" stroke={c} strokeWidth="2" />
          <circle cx="6" cy="8" r="3.2" fill="none" stroke={c} strokeWidth="1.8" />
        </>
      )}
      {kind === 'late' && (
        <>
          <line x1="6" y1="8" x2="6" y2="11" stroke={c} strokeWidth="2" />
          <circle cx="6" cy="4" r="3.2" fill="none" stroke={c} strokeWidth="1.8" />
        </>
      )}
      {kind === 'missed' && <path d="M2 2 L10 10 M10 2 L2 10" stroke={c} strokeWidth="2" />}
      {kind === 'extra' && <path d="M6 1 L11 6 L6 11 L1 6 Z" fill={c} />}
    </svg>
  )
}

function takeLabel(k: TakeRecord): string {
  const way = waitedForNotes(k) ? t`Wait for me` : k.way === 'perform' ? t`Spotlight` : t`Play along`
  const hand = k.hand === 'L' ? t`Left hand` : k.hand === 'R' ? t`Right hand` : t`Both hands`
  const bars = k.toBar - k.fromBar + 1
  return `${way} · ${hand} · ${k.speed}% · ${bars === 1 ? t`1 bar` : t`${bars} bars`}`
}

export function ReviewTab({ onClose }: { onClose: () => void }) {
  const { open, takes, idx, unit, from, to, hear, playing } = useReview()
  useStore((s) => s.barStarts)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (
        el &&
        ((el.matches('select,[role=tab]') && e.key !== 'Escape') ||
          (el.closest('button') && e.key === ' ') ||
          el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.isContentEditable)
      )
        return
      const act =
        e.key === 'ArrowLeft'
          ? () => stepPassage(-1)
          : e.key === 'ArrowRight'
            ? () => stepPassage(1)
            : e.key === ' '
              ? PianoEngine.togglePlayback
              : e.key === 'Escape'
                ? onClose
                : null
      if (!act) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat || e.key !== ' ') act()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, onClose])

  if (!open) return null
  const take = takes[idx]
  const s = useStore.getState()
  const start = s.barStarts[from - 1] ?? 0
  const end = to < s.barStarts.length ? s.barStarts[to] : (s.midi?.duration ?? 0)
  const c = countMarks(reviewMarks(), start, end)
  const kinds: [MarkKind, string, string][] = [
    ['fine', t`On time`, t`The right note, right with the beat.`],
    ['early', t`Early`, t`The right note, a little before its time.`],
    ['late', t`Late`, t`The right note, a little after its time.`],
    ['missed', t`Missed`, t`In the score, not played.`],
    ['extra', t`Extra notes`, t`Played, not in the score.`],
  ]
  const units: [ReviewUnit, string, string][] = [
    ['bar', t`Bar`, t`Move a bar at a time.`],
    ['screen', t`Screen`, t`Move a screenful of bars at a time.`],
  ]
  const hears: [ReviewHear, string, string][] = [
    ['mine', t`Played`, t`Hear your own notes, as you played them.`],
    ['written', t`Score`, t`Hear the part as it's written.`],
    ['both', t`Both`, t`Hear the two together.`],
  ]
  const atStart = take && from <= take.fromBar,
    atEnd = take && to >= take.toBar

  return (
    <div role="region" aria-label={t`Review`} className="session-review">
      {take && (
        <div>
          <div className="review-stepper">
            <button aria-label={t`Previous take`} disabled={idx === 0} onClick={() => showTake(idx - 1)}>
              <ChevronLeft size={18} />
            </button>
            <select
              aria-label={t`Take`}
              value={idx}
              disabled={takes.length === 1}
              onChange={(e) => showTake(Number(e.target.value))}
            >
              {takes.map((item, i) => (
                <option key={i} value={i}>
                  {t`Take ${i + 1} of ${takes.length}`} · {whenText(item.at)}
                </option>
              ))}
            </select>
            <button
              aria-label={t`Next take`}
              disabled={idx === takes.length - 1}
              onClick={() => showTake(idx + 1)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
          <div className="review-summary" aria-live="polite">
            {takeLabel(take)}
          </div>
        </div>
      )}
      <div className="review-row">
        <div className="review-stepper">
          <Tooltip title={t`Previous bars`} description={t`The bars before (←).`} oneLine>
            <button disabled={!!atStart} onClick={() => stepPassage(-1)} aria-label={t`Previous bars`}>
              <ChevronLeft size={16} />
            </button>
          </Tooltip>
          <strong aria-live="polite">{from === to ? t`Bar ${from}` : t`Bars ${from}–${to}`}</strong>
          <Tooltip title={t`Next bars`} description={t`The bars after (→).`} oneLine>
            <button disabled={!!atEnd} onClick={() => stepPassage(1)} aria-label={t`Next bars`}>
              <ChevronRight size={16} />
            </button>
          </Tooltip>
        </div>
        <div className="ws-segments" role="group" aria-label={t`Step size`}>
          {units.map(([u, label, tip]) => (
            <Tooltip key={u} title={label} description={tip}>
              <button aria-pressed={unit === u} onClick={() => setUnit(u)}>
                {label}
              </button>
            </Tooltip>
          ))}
        </div>
      </div>
      <div className="review-row">
        <Tooltip
          title={playing ? t`Stop` : t`Play these bars`}
          description={t`The bars go round and round until you stop them (Space).`}
        >
          <button
            onClick={PianoEngine.togglePlayback}
            aria-label={playing ? t`Stop` : t`Play these bars`}
            className="review-play"
          >
            {playing ? <Square size={15} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
            {playing ? t`Stop` : t`Play`}
          </button>
        </Tooltip>
        <div className="ws-segments" role="group" aria-label={t`Playback`}>
          {hears.map(([h, label, tip]) => (
            <Tooltip key={h} title={label} description={tip}>
              <button aria-pressed={hear === h} onClick={() => hearAs(h)}>
                {label}
              </button>
            </Tooltip>
          ))}
        </div>
      </div>

      <div className="review-counts">
        {kinds.map(([k, label, tip]) => (
          <Tooltip key={k} title={label} description={tip}>
            <span data-empty={!c[k]}>
              <Glyph kind={k} />
              {label}
              <b>{c[k]}</b>
            </span>
          </Tooltip>
        ))}
      </div>
    </div>
  )
}
