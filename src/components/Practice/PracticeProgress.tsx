import { rangeText, handText, modeText, passageText } from './progressLabels'
import { NoteMetrics } from './NoteMetrics'
import { Segments } from '../Workspace/Controls'
import { compareRound, eligible } from '../../practice/roundFeedback'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { create } from 'zustand'
import { useStore } from '../../store'
import { t, currentLanguage } from '../../utils/i18n'
import { usePractice, practisedHand } from '../../practice/practiceMode'
import { currentSession, useSession, leaveLogFor, backToLog, practiseBars } from '../../practice/session'
import { loadHistory, cachedHistory, allTakes, type SessionRecord } from '../../practice/history'
import { useReview } from '../../practice/reviewState'
import { useWaiting } from '../../practice/listen'
import { closeReview, openReview, reviewableTakes } from '../../practice/review'
import {
  daysOf,
  kindsOf,
  kindName,
  progressWords,
  measureOf,
  needAttention,
  whenText,
  timeText,
  type Day,
  type Section,
} from '../../practice/progress'
import { noteAccuracy, type TakeRecord } from '../../practice/take'
import {
  completedTake,
  dailyProgress,
  progressHand,
  progressPassage,
  progressTotals,
  waitedForNotes,
  type ProgressHand,
  type ProgressPassage,
} from '../../practice/progressByHand'
import { getNoteName } from '../../utils/noteNames'
import Tooltip from '../Tooltip'

// ── Progress over days and weeks (practice stage 6) ─────────────────────────
// One point a day you practised, for one kind of practice at a time (the same
// way of playing, hand and level: like with like), and a few plain sentences
// on what's improving. The Progress page of the Session panel; a short version in
// File info.

export const useProgress = create<{ open: boolean; sample: TakeRecord[] | null }>(() => ({
  open: false,
  sample: null,
}))
export function openProgress(sample: TakeRecord[] | null = null) {
  if (useReview.getState().open) closeReview()
  leaveLogFor()
  useProgress.setState({ open: true, sample })
}
export const closeProgress = (back = true) => {
  const was = useProgress.getState().open
  if (!was) return
  useProgress.setState({ open: false, sample: null })
  if (back) backToLog()
}
// playing again: out of the way, like the log
useStore.subscribe((s, prev) => {
  if (s.playbackState === 'playing' && prev.playbackState !== 'playing') closeProgress(false)
})
useWaiting.subscribe((w, prev) => {
  if (w.holding && !prev.holding) closeProgress(false)
})
usePractice.subscribe((p, prev) => {
  if (!p.active && prev.active) closeProgress(false)
})
useReview.subscribe((r, prev) => {
  if (r.open && !prev.open) closeProgress(false)
})
useSession.subscribe((s, prev) => {
  if (s.card && !prev.card && useProgress.getState().open && !s.returnToLog) closeProgress(false)
})

const fmtDay = (at: number, long = false) =>
  new Date(at).toLocaleDateString(
    currentLanguage,
    long ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'numeric' },
  )

// ── The picture: a column a day, 0–100 % ─────────────────────────────────────
// One series, one hue (the app's amber); thin columns with a rounded cap from
// one baseline, hairline grid at 50 and 100, the latest day's value on its cap,
// every day's numbers on hover.
type ChartDay = Pick<Day, 'date' | 'at' | 'right'> & Partial<Pick<Day, 'pace' | 'speed'>>
export function ProgressChart<T extends ChartDay>({
  days,
  measure,
  compact = false,
  onHover,
}: {
  days: T[]
  measure: 'right' | 'pace' | 'speed'
  compact?: boolean
  onHover?: (d: T | null) => void
}) {
  const W = compact ? 240 : 612,
    H = compact ? 44 : 128
  const left = compact ? 0 : 34,
    top = compact ? 4 : 14,
    bottom = compact ? 0 : 18
  const plotH = H - top - bottom,
    plotW = W - left
  const n = Math.max(days.length, 1),
    slot = plotW / n
  const bw = Math.min(compact ? 10 : 24, Math.max(3, slot * 0.6))
  const y = (v: number) => top + plotH * (1 - v / 100)
  const [hover, setHover] = useState<number | null>(null)
  const language = currentLanguage
  const dates = useMemo(() => days.map((d) => fmtDay(d.at)), [days, language])
  const accessibleLabel = useMemo(
    () => days.map((d, i) => `${dates[i]}: ${d[measure] ?? '–'} %`).join(', '),
    [days, dates, measure],
  )
  const pick = (i: number | null) => {
    setHover(i)
    onHover?.(i === null ? null : days[i])
  }
  const label = days.length > 8 ? new Set([0, days.length - 1]) : null
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width="100%"
      style={{ display: 'block', maxWidth: W, overflow: 'visible' }}
      role="img"
      aria-label={accessibleLabel}
      onMouseLeave={() => pick(null)}
    >
      {!compact &&
        [0, 50, 100].map((v) => (
          <g key={v}>
            <line x1={left} x2={W} y1={y(v)} y2={y(v)} stroke="var(--border2)" strokeWidth={1} />
            <text
              x={left - 6}
              y={y(v) + 3}
              textAnchor="end"
              fontSize={9}
              fill="var(--text-muted)"
              fontFamily="var(--font-mono)"
            >
              {v === 100 ? '100 %' : v}
            </text>
          </g>
        ))}
      {compact && <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="var(--border2)" strokeWidth={1} />}
      {days.map((d, i) => {
        const v = d[measure] ?? null
        const cx = left + slot * (i + 0.5)
        const h = v === null ? 0 : Math.max(2, (plotH * v) / 100)
        const yTop = y(0) - h,
          r = Math.min(4, bw / 2, h)
        const last = i === days.length - 1
        return (
          <g key={d.date} onMouseEnter={() => pick(i)} onClick={() => pick(i)}>
            <rect x={left + slot * i} y={top} width={slot} height={plotH + bottom} fill="transparent" />
            {v !== null && (
              <path
                d={`M${cx - bw / 2},${y(0)} V${yTop + r} Q${cx - bw / 2},${yTop} ${cx - bw / 2 + r},${yTop} H${cx + bw / 2 - r} Q${cx + bw / 2},${yTop} ${cx + bw / 2},${yTop + r} V${y(0)} Z`}
                fill="var(--text-amber)"
                opacity={hover === null || hover === i ? 1 : 0.45}
              />
            )}
            {v === null && <circle cx={cx} cy={y(0) - 3} r={1.5} fill="var(--text-muted)" />}
            {!compact && last && v !== null && (
              <text
                x={cx}
                y={yTop - 4}
                textAnchor="middle"
                fontSize={10}
                fontWeight={600}
                fill="var(--text-active)"
                fontFamily="var(--font-mono)"
              >
                {v}
              </text>
            )}
            {!compact && (!label || label.has(i)) && (
              <text
                x={cx}
                y={H - 4}
                textAnchor="middle"
                fontSize={9}
                fill="var(--text-muted)"
                fontFamily="var(--font-mono)"
              >
                {dates[i]}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

const NO_TAKES: TakeRecord[] = []
const NO_SESSIONS: SessionRecord[] = []

function useSongSessions(): SessionRecord[] {
  const { song, session } = currentSession()
  const [, bump] = useState(0)
  const unsaved = useMemo(() => (session ? [session] : NO_SESSIONS), [session, session?.takes.length])
  useEffect(() => {
    if (!song) return
    let active = true
    void loadHistory(song).then(() => {
      if (active) bump((x) => x + 1)
    })
    return () => {
      active = false
    }
  }, [song])
  const stored = song ? cachedHistory(song)?.sessions : undefined
  return useMemo(() => {
    if (!stored) return unsaved
    if (!session?.takes.length) return stored
    return [...stored.filter((record) => record.id !== session.id), session]
  }, [stored, session, unsaved])
}
const capTitle: CSSProperties = {
  fontSize: 10,
  fontWeight: 600,
  letterSpacing: '0.1em',
  textTransform: 'uppercase',
  color: 'var(--text-muted)',
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}

function reviewTake(take: TakeRecord) {
  const recorded = reviewableTakes().find((k) => k.at === take.at)
  if (recorded && openReview(recorded)) useSession.setState({ lastTab: 'review' })
}

/** Bars you can go straight to: a click loops them */
function Sections({
  title,
  list,
  empty,
  mode,
}: {
  title: string
  list: Section[]
  empty: string
  mode?: { hand: TakeRecord['hand']; wait: boolean }
}) {
  const [context, setContext] = useState(false)
  const go = (s: Section) => {
    const pad = context ? 1 : 0
    const at = practiseBars(Math.max(1, s.from - pad), s.to + pad, mode)
    if (at === null) return
    closeProgress(false)
    useStore.setState({ currentTime: at })
  }
  return (
    <div style={{ display: 'grid', rowGap: 6, alignContent: 'start' }}>
      <span style={capTitle}>{title}</span>
      {list.length > 0 && (
        <label className="progress-context">
          <input type="checkbox" checked={context} onChange={(event) => setContext(event.target.checked)} />
          {t`Include one bar before and after`}
        </label>
      )}
      {!list.length ? (
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{empty}</span>
      ) : (
        <div className="round-actions progress-bars">
          {list.map((s) => (
            <Tooltip key={s.from} title={t`Revisit`} description={t`Loops these bars.`}>
              <button data-primary="true" onClick={() => go(s)}>
                {rangeText(s.from, s.to)}
              </button>
            </Tooltip>
          ))}
        </div>
      )}
    </div>
  )
}

const percent = (value: number | null) => (value === null ? '–' : `${value} %`)
const elapsed = (seconds: number) => (seconds < 60 ? t`${Math.round(seconds)} s` : timeText(seconds))
const speedText = (min: number, max: number) => (min === max ? `${min} %` : `${min}–${max} %`)

export function ProgressTab() {
  const sample = useProgress((s) => s.sample)
  const sessions = useSongSessions()
  const { byHand, latestHand } = useMemo(() => {
    const sorted = sample ? sample.slice() : sessions.flatMap(session => session.takes)
    sorted.sort((a, b) => b.at - a.at)
    const byHand = new Map<ProgressHand, TakeRecord[]>()
    for (const take of sorted) {
      const key = progressHand(take)
      const list = byHand.get(key)
      if (list) list.push(take)
      else byHand.set(key, [take])
    }
    return { byHand, latestHand: sorted.length ? progressHand(sorted[0]) : undefined }
  }, [sample, sessions])
  const initialHand = practisedHand()
  const [pickedHand, setHand] = useState<ProgressHand | null>(null)
  const [pickedWait, setWait] = useState<boolean | null>(null)
  const [pickedPassage, setPassage] = useState<string | null>(null)
  const [pickedDay, setDay] = useState<string | null>(null)
  const hands: ProgressHand[] = byHand.has('unknown') ? ['L', 'R', 'B', 'unknown'] : ['L', 'R', 'B']
  const hand = pickedHand ?? (byHand.has(initialHand) ? initialHand : latestHand ?? initialHand)
  const handTakes = byHand.get(hand) ?? NO_TAKES
  const wait = pickedWait ?? (handTakes[0] ? waitedForNotes(handTakes[0]) : usePractice.getState().waitOn)
  const [source, setSource] = useState<'keys' | 'mic' | null>(null)
  const hasMic = useMemo(() => wait && handTakes.some(k => k.input === 'mic'), [wait, handTakes])
  const mic = useMemo(() => hasMic && (source ? source === 'mic' : handTakes.find(waitedForNotes)?.input === 'mic'),
    [hasMic, source, handTakes])
  const { passages, byPassage } = useMemo(() => {
    const byPassage = new Map<string, ProgressPassage & { takes: TakeRecord[] }>()
    for (const take of handTakes) {
      if (waitedForNotes(take) !== wait || (take.input === 'mic') !== mic) continue
      const info = progressPassage(take)
      const existing = byPassage.get(info.key)
      if (existing) existing.takes.push(take)
      else byPassage.set(info.key, { ...info, takes: [take] })
    }
    return { passages: [...byPassage.values()], byPassage }
  }, [handTakes, wait, mic])
  const passage = byPassage.get(pickedPassage ?? '') ?? passages[0]
  const takes = passage?.takes ?? NO_TAKES
  const totals = useMemo(() => progressTotals(takes), [takes])
  const days = useMemo(() => dailyProgress(takes), [takes])
  const revisit = useMemo(() => needAttention(takes), [takes])
  const day = days.find((entry) => entry.date === pickedDay) ?? days.at(-1)
  const latest = takes[0] as TakeRecord | undefined
  const recentFull = useMemo(() => takes.find(eligible), [takes])
  const comparison = useMemo(() => (recentFull ? compareRound(recentFull, takes) : null), [recentFull, takes])
  const coverage = latest?.coverage
  const keyboard = latest?.keyboard
  const naming = useStore((s) => s.noteNaming)
  const keyName = (note: number) =>
    naming === 'hidden' ? String(note) : `${getNoteName(note, naming)}${Math.floor(note / 12) - 1}`
  const clearPassage = () => {
    setPassage(null)
    setDay(null)
  }
  const pace = totals.cues ? t`${(totals.waitSeconds / totals.cues).toFixed(1)} s per cue` : '–'
  const timing =
    totals.timing === null
      ? '–'
      : totals.timing === 0
        ? t`On time`
        : totals.timing < 0
          ? t`${-totals.timing} ms early`
          : t`${totals.timing} ms late`
  return (
    <div
      role="region"
      aria-label={t`Progress`}
      style={{
        display: 'grid',
        alignContent: 'start',
        gridTemplateColumns: 'minmax(0,1fr)',
        rowGap: 12,
        minHeight: 0,
      }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <Segments
          label={t`Hands`}
          value={hand}
          values={hands.map((v) => [v, handText(v)] as const)}
          choose={(value) => {
            setHand(value)
            setWait(null)
            clearPassage()
          }}
        />
        <Segments
          label={t`Practice mode`}
          value={wait ? 'wait' : 'continuous'}
          values={[
            ['wait', modeText(true)],
            ['continuous', modeText(false)],
          ]}
          choose={(value) => {
            setWait(value === 'wait')
            clearPassage()
          }}
        />
        {hasMic && (
          <select
            aria-label={t`Input source`}
            value={mic ? 'mic' : 'keys'}
            onChange={(e) => {
              setSource(e.target.value === 'mic' ? 'mic' : 'keys')
              clearPassage()
            }}
          >
            <option value="keys">{t`Keyboard`}</option>
            <option value="mic">{t`Microphone`}</option>
          </select>
        )}
        {passage && passages.length === 1 && (
          <span style={{ alignSelf: 'center', fontSize: 13 }}>{passageText(passage)}</span>
        )}
        {passage && passages.length > 1 && (
          <select
            aria-label={t`Practice passage`}
            value={passage.key}
            onChange={(event) => {
              setPassage(event.target.value)
              setDay(null)
            }}
            style={{
              minHeight: 34,
              maxWidth: '100%',
              color: 'var(--text-default)',
              background: 'var(--bg-tile)',
              border: '1px solid var(--border2)',
              borderRadius: 5,
              paddingInline: 6,
            }}
          >
            {passages.map((entry) => (
              <option key={entry.key} value={entry.key}>
                {passageText(entry)}
              </option>
            ))}
          </select>
        )}
      </div>
      {!latest ? (
        <span style={{ fontSize: 13 }}>{t`No practice takes in this view yet.`}</span>
      ) : (
        <>
          {!mic && <NoteMetrics counts={totals} accuracy={totals.right} />}
          <dl className="round-metrics progress-stats">
            {mic && (
              <Stat label={t`Target notes`} value={String(takes.reduce((sum, k) => sum + k.counts.hit, 0))} />
            )}
            <Stat label={t`Practice time`} value={elapsed(totals.seconds)} />
            <Stat label={mic ? t`Takes` : t`Scored takes`} value={String(totals.takes)} />
            <Stat label={wait ? t`Wait time` : t`Average timing`} value={wait ? pace : timing} />
          </dl>
          <div style={{ color: 'var(--text-dim)', fontSize: 12 }}>
            {mic && t`Microphone input cannot measure wrong notes or accuracy.`}
            {comparison && recentFull && (
              <div style={{ color: 'var(--text-amber)' }}>
                {t`Personal best`} {comparison.best}% · {t`Speed`} {recentFull.speed}%{' '}
                {recentFull.assisted && t`Assisted`}
                {comparison.previous !== undefined && (
                  <>
                    {' '}
                    · {t`Previous`} {comparison.previous}% → {comparison.score}%
                  </>
                )}
              </div>
            )}
            {wait && <div>{t`${totals.cues} cues · ${elapsed(totals.waitSeconds)} waiting`}</div>}
            {coverage && (
              <div>
                {t`Last take: ${Math.min(coverage.expected, latest.counts.hit + latest.counts.missed)} of ${coverage.expected} playable notes covered`}
                {' · '}
                {coverage.complete ? t`Complete` : t`Partial`}
              </div>
            )}
            {keyboard && (
              <div>{t`Last keyboard range: ${keyName(keyboard.low)}–${keyName(keyboard.high)}`}</div>
            )}
            {coverage && <div>{t`${coverage.unreachable} unreachable notes excluded in the last take`}</div>}
          </div>
          {!mic && (
            <div style={{ display: 'grid', gap: 5 }}>
              <span style={capTitle}>{t`Accuracy over time`}</span>
              <ProgressChart days={days} measure="right" onHover={(entry) => setDay(entry?.date ?? null)} />
              {day && (
                <div style={{ color: 'var(--text-dim)', fontSize: 12 }}>
                  {fmtDay(day.at, true)} · {percent(day.right)} · {speedText(day.minSpeed, day.maxSpeed)} ·{' '}
                  {elapsed(day.seconds)} · {t`${day.takes} takes`}
                </div>
              )}
              {days.length > 1 && (
                <select
                  aria-label={t`Practice date`}
                  value={day?.date}
                  onChange={(event) => setDay(event.target.value)}
                  style={{
                    justifySelf: 'start',
                    minHeight: 32,
                    color: 'var(--text-default)',
                    background: 'var(--bg-tile)',
                  }}
                >
                  {days.map((entry) => (
                    <option key={entry.date} value={entry.date}>
                      {fmtDay(entry.at, true)}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          <Sections
            title={t`Bars to revisit`}
            list={revisit}
            empty={t`Nothing stands out.`}
            mode={hand === 'unknown' ? undefined : { hand, wait }}
          />
          <div style={{ display: 'grid', gap: 5 }}>
            <span style={capTitle}>{t`Recent takes`}</span>
            {takes.slice(0, 8).map((take, i) => (
              <div className="progress-take" key={`${take.at}:${i}`}>
                <div>
                  <strong>
                    {whenText(take.at)} · {rangeText(take.fromBar, take.toBar)}
                    {take.revisionDigest && <> · {t`Earlier arrangement`}</>}
                  </strong>
                  <div>
                    {handText(progressHand(take))} · {modeText(waitedForNotes(take))} · {take.speed}% ·{' '}
                    {completedTake(take) ? t`Complete` : t`Partial`}
                  </div>
                </div>
                <span>
                  {take.input === 'mic'
                    ? t`Microphone · ${take.counts.hit} target notes`
                    : percent(noteAccuracy(take.counts))}
                </span>
                {!sample && !take.revisionDigest && !!take.played?.length && (
                  <button
                    aria-label={t`Review take from ${whenText(take.at)}`}
                    onClick={() => reviewTake(take)}
                  >{t`Review`}</button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/** File info: a short version for a song, from its kept numbers */
export function PracticeProgressSummary({ path }: { path: string }) {
  const [history, setHistory] = useState<{ path: string; takes: TakeRecord[] } | null>(null)
  useEffect(() => {
    let live = true
    loadHistory(path).then((h) => {
      if (live) setHistory({ path, takes: allTakes(h) })
    })
    return () => {
      live = false
    }
  }, [path])
  const summary = useMemo(() => {
    if (history?.path !== path || !history.takes.length) return null
    const g = kindsOf(history.takes)[0]
    return { kind: g.kind, days: daysOf(g.takes) }
  }, [history, path])
  if (!summary) return null
  const { kind, days } = summary
  const words = progressWords(days)
  return (
    <div style={{ marginTop: 12, borderTop: '1px solid var(--border-row)', paddingTop: 10 }}>
      <div
        style={{
          fontSize: 10,
          fontWeight: 700,
          color: 'var(--accent-amber-icon-dim)',
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
          marginBottom: 6,
        }}
      >
        {t`Practice`} · {kindName(kind)}
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))',
          gap: 12,
          alignItems: 'center',
        }}
      >
        <ProgressChart days={days} measure={measureOf(kind)} compact />
        <div style={{ fontSize: 11, lineHeight: 1.4, color: 'var(--text-default)' }}>
          {words.slice(0, 2).join(' ')}
        </div>
      </div>
    </div>
  )
}
