import { handText, modeText, passageText } from '../Practice/progressLabels'
import { dateAgo, totals, type History } from '../Workspace/DailyGoal'
import { Segments, Meter, FilterActions } from '../Workspace/Controls'
import { Routine } from './Routine'
import { useEffect, useId, useMemo, useState } from 'react'
import ResumeLesson from '../Practice/ResumeLesson'
import { dayOf } from '../../practice/progress'
import { completedTake, progressPassage, waitedForNotes } from '../../practice/progressByHand'
import { enterPractice, setSpeedPercent, usePractice } from '../../practice/practiceMode'
import { practiseBars } from '../../practice/session'
import { closeTraining, type Exercise } from '../../practice/training'
import { useCourse } from '../../store/curriculum'
import { useStore } from '../../store'
import { openSongByPath } from '../../utils/queueControl'
import { play } from '../../hooks/usePlayback'
import { t } from '../../utils/i18n'

type Rows = History['takes']

function groupSongs(selected: Rows) {
  const groups = new Map<string, History['takes']>()
  for (const row of selected) {
    const k = row.take
    if (
      k.input === 'mic' ||
      !completedTake(k) ||
      progressPassage(k).kind !== 'song' ||
      !(k.counts.hit + k.counts.missed + k.counts.extra)
    )
      continue
    const key = JSON.stringify([
      row.path,
      k.hand,
      waitedForNotes(k),
      k.assisted,
      k.speed,
      k.keyboard?.low,
      k.keyboard?.high,
    ])
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  return groups
}

function troubleBars(selected: Rows, dismissed: Set<string>) {
  const trouble = new Map<
    string,
    {
      id: string
      row: History['takes'][number]
      bar: number
      count: number
      attempts: number
      errors: number
      notes: number
      delays: number
    }
  >()
  for (const row of selected) {
    const k = row.take
    if (k.input === 'mic' || !['L', 'R', 'B'].includes(k.hand) || dismissed.has(row.path)) continue
    const waiting = waitedForNotes(k)
    const context = JSON.stringify([
      row.path,
      k.hand,
      waiting,
      k.assisted,
      k.speed,
      progressPassage(k).key,
      k.keyboard?.low,
      k.keyboard?.high,
    ])
    for (const [bar, hit, missed, extra, waits, seconds] of k.bars) {
      const key = context + '/' + bar
      if (dismissed.has(key)) continue
      const item = trouble.get(key) ?? {
        id: key,
        row,
        bar,
        count: 0,
        attempts: 0,
        errors: 0,
        notes: 0,
        delays: 0,
      }
      const delayed = waiting && waits > 0 && seconds > waits * 0.75
      item.attempts++
      if (missed || extra || delayed) item.count++
      item.notes += hit + missed + extra
      item.errors += missed + extra
      if (delayed) item.delays++
      trouble.set(key, item)
    }
  }
  return [...trouble.values()]
    .filter((item) => item.count > 1)
    .map((item) => ({
      ...item,
      rank: (item.count + item.delays) / (item.attempts + 2) + item.errors / (item.notes + 2),
    }))
    .sort((a, b) => b.rank - a.rank || b.row.take.at - a.row.take.at)
    .slice(0, 3)
}

export function Dashboard({
  modes,
  train,
}: {
  modes: Record<Exercise, string>
  train: (mode: Exercise, attempt: History['attempts'][number]) => void
}) {
  const [tab, show] = useState<'overview' | 'songs' | 'skills' | 'history'>('overview')

  const filtersId = useId()
  const [filtersOpen, showFilters] = useState(false)
  const [data, setData] = useState<History>()
  const [page, setPage] = useState(0)
  const [limit, expand] = useState(30)
  const [calendar, setCalendar] = useState(0)
  const [error, setError] = useState(false)
  const [goal, setGoal] = useState(15)
  const [weekly, setWeekly] = useState(90)
  const [dismissed, setDismissed] = useState<string[]>([])
  const [hand, setHand] = useState('')
  const [wait, setWait] = useState('')
  const [kind, setKind] = useState('')
  const [help, setHelp] = useState('')
  const skillView = tab === 'skills'
  const filterCount = (skillView ? [hand] : [hand, wait, kind, help]).filter(Boolean).length
  function clearFilters() {
    setHand('')
    if (!skillView) {
      setWait('')
      setKind('')
      setHelp('')
    }
  }
  const catalogue = useCourse(s => tab === 'overview' && s.ready && !s.busy ? s.items : null)
  const rules = useCourse((s) => s.rules)
  const mastered = useMemo(() => {
    let count = 0
    if (catalogue) for (const item of catalogue)
      if (!item.edit?.exclude && item.progress.passes >= rules.passes) count++
    return count
  }, [catalogue, rules.passes])
  const [day, setDay] = useState('')
  const [busy, setBusy] = useState(false)
  const today = dateAgo(0)
  useEffect(() => {
    let live = true
    const api = window.electronAPI
    void Promise.all([
      api.practiceDashboard(),
      api.getPrefs(['goals.daily', 'goals.weekly', 'goals.dismissed']),
    ])
      .then(([history, prefs]) => {
        if (!live) return
        setData(history)
        setPage(0)
        setGoal(Number(prefs['goals.daily']) || 15)
        setWeekly(Number(prefs['goals.weekly']) || 90)
        const saved = JSON.parse(prefs['goals.dismissed'] || '{}')
        if (saved?.day === today && Array.isArray(saved.paths)) setDismissed(saved.paths)
      })
      .catch(() => {
        if (live) setError(true)
      })
    return () => {
      live = false
    }
  }, [today])
  async function older() {
    if (!data || !data.more || busy) return
    setBusy(true)
    try {
      const batch = await window.electronAPI.practiceDashboard(page + 1)
      setData({
        takes: [...data.takes, ...batch.takes],
        attempts: [...data.attempts, ...batch.attempts],
        more: batch.more,
      })
      setPage(page + 1)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  function save(key: string, value: string) {
    void window.electronAPI.setPrefs({ [key]: value }).catch(() => setError(true))
  }
  function dismiss(id: string) {
    const paths = [...dismissed, id]
    setDismissed(paths)
    save('goals.dismissed', JSON.stringify({ day: today, paths }))
  }
  async function revisit({ path, take }: History['takes'][number], bar: number) {
    setBusy(true)
    try {
      if (useStore.getState().midi?._filePath !== path && (await openSongByPath(path)) !== 'opened') return
      if (
        useStore.getState().midi?._filePath !== path ||
        (!usePractice.getState().active && !enterPractice())
      )
        throw Error()
      const at = practiseBars(Math.max(1, bar - 1), bar + 1, { hand: take.hand, wait: waitedForNotes(take) })
      if (at === null) throw Error()
      if (Number.isFinite(take.speed) && take.speed > 0) setSpeedPercent(take.speed)
      closeTraining()
      useStore.setState({ currentTime: at })
      play()
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  const rows = useMemo(() => {
    if (!data || skillView) return []
    if (!hand && !wait && !kind && !help) return data.takes
    return data.takes.filter(({ take: k }) =>
      (!hand || k.hand === hand) &&
      (!wait || String(+waitedForNotes(k)) === wait) &&
      (!kind || progressPassage(k).kind === kind) &&
      (!help || String(k.assisted) === help))
  }, [data, skillView, hand, wait, kind, help])
  const byDay = useMemo(() => {
    const days = new Map<string, Rows>()
    for (const row of rows) {
      const key = dayOf(row.take.at)
      const existing = days.get(key)
      if (existing) existing.push(row)
      else days.set(key, [row])
    }
    return days
  }, [rows])
  const selected = day ? (byDay.get(day) ?? []) : rows
  const stats = useMemo(() => totals(selected), [selected])
  const groups = useMemo(() => groupSongs(tab === 'songs' ? selected : []), [selected, tab])
  const showSuggestions = tab === 'songs' || tab === 'overview'
  const suggestions = useMemo(() => showSuggestions ? troubleBars(selected, new Set(dismissed)) : [],
    [selected, dismissed, showSuggestions])
  const frequent = useMemo(() => {
    if (tab !== 'overview') return []
    const frequencies = new Map<string, number>()
    for (const row of selected) frequencies.set(row.path, (frequencies.get(row.path) ?? 0) + 1)
    return [...frequencies].sort((a, b) => b[1] - a[1]).slice(0, 5)
  }, [selected, tab])
  const { daily, week, streak } = useMemo(() => {
    if (!showSuggestions) return { daily: 0, week: 0, streak: 0 }
    const daily = totals(byDay.get(today) ?? []).minutes
    const week = totals(Array.from({ length: 7 }, (_, i) => dateAgo(i)).flatMap(key => byDay.get(key) ?? [])).minutes
    let streak = 0
    const start = byDay.has(today) ? 0 : 1
    while (byDay.has(dateAgo(start + streak))) streak++
    return { daily, week, streak }
  }, [showSuggestions, byDay, today])
  const { attempts, roundsByExercise } = useMemo(() => {
    const attempts: History['attempts'] = []
    const roundsByExercise = new Map<Exercise, History['attempts']>()
    if (skillView && data) for (const attempt of data.attempts) {
      if (hand && attempt.hand !== hand) continue
      attempts.push(attempt)
      const mode = attempt.exercise as Exercise
      if (!Object.hasOwn(modes, mode)) continue
      const rounds = roundsByExercise.get(mode)
      if (rounds) rounds.push(attempt)
      else roundsByExercise.set(mode, [attempt])
    }
    return { attempts, roundsByExercise }
  }, [data, hand, skillView, modes])
  if (!data) return <p>{error ? t`History unavailable` : t`Loading progress…`}</p>
  const days = tab === 'history' ? Array.from({ length: 28 }, (_, i) => dateAgo(27 - i + calendar * 28)) : []
  const exercises = [...roundsByExercise.keys()]
  const filename = (path: string) => path.split(/[\\/]/).at(-1)
  return (
    <div className="training-dashboard">
      <div className="ws-progress-toolbar">
        <Segments
          label={t`Progress`}
          value={tab}
          choose={(next) => {
            show(next)
            setDay('')
          }}
          values={
            [
              ['overview', t`Overview`],
              ['songs', t`Songs`],
              ['skills', t`Skills`],
              ['history', t`History`],
            ] as const
          }
        />
        <FilterActions
          filtersId={filtersId}
          filtersOpen={filtersOpen}
          showFilters={showFilters}
          filterCount={filterCount}
          clearFilters={clearFilters}
        />
      </div>
      {error && <span role="alert">{t`Could not open the lesson or save settings.`}</span>}
      <div className="lesson-filters" hidden={!filtersOpen} id={filtersId}>
        <select aria-label={t`Hand`} value={hand} onChange={(e) => setHand(e.target.value)}>
          <option value="">{t`All hands`}</option>
          <option value="L">{t`Left`}</option>
          <option value="R">{t`Right`}</option>
          <option value="B">{t`Both`}</option>
        </select>
        {!skillView && (
          <>
            <select aria-label={t`Mode`} value={wait} onChange={(e) => setWait(e.target.value)}>
              <option value="">{t`All modes`}</option>
              <option value="1">{t`Wait`}</option>
              <option value="0">{t`Continuous`}</option>
            </select>
            <select aria-label={t`Passage`} value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">{t`All passages`}</option>
              <option value="song">{t`Full song`}</option>
              <option value="loop">{t`Loop`}</option>
              <option value="section">{t`Section`}</option>
            </select>
            <select aria-label={t`Assistance`} value={help} onChange={(e) => setHelp(e.target.value)}>
              <option value="">{t`All takes`}</option>
              <option value="true">{t`Assisted`}</option>
              <option value="false">{t`Unassisted`}</option>
            </select>
          </>
        )}
      </div>
      {tab === 'overview' && (
        <div className="course-card ws-goals">
          {catalogue && catalogue.length > 0 && (
            <details>
              <summary>
                {t`Mastered arrangements`} ·{' '}
                {mastered}
              </summary>
              <small>
                {t`Library goal`} · {rules.passes} {t`complete unassisted passes`} · {rules.accuracy}%{' '}
                {t`accuracy`} · {rules.speed}% {t`speed`}
              </small>
            </details>
          )}
          <Meter value={daily} max={goal} label={t`Today · ${daily} / ${goal} min`} />
          <Meter value={week} max={weekly} label={t`Last 7 days · ${week} / ${weekly} min`} />
          <small>
            {t`${streak} day streak`}
            {filterCount > 0 && <> · {t`Filtered song practice`}</>}
          </small>
        </div>
      )}
      {tab === 'overview' && (
        <div className="course-card">
          <strong>{t`Practice activity`} · {t`Last 28 days`}</strong>
          <div className="pf-activity">
            {Array.from({length:28}, (_,i) => {
              const key = dateAgo(27-i)
              const {minutes,accuracy} = totals(byDay.get(key) ?? [])
              const description = key + ' · ' + minutes + ' min · ' + accuracy
              return <button key={key} title={description} aria-label={description}
                data-activity={!byDay.has(key) ? 0 : minutes >= goal ? 3 : minutes >= goal/2 ? 2 : 1}
                onClick={() => {setCalendar(0); setDay(key); show('history')}}>{key.slice(-2)}</button>
            })}
          </div>
          <small>{t`Brighter days are closer to your daily goal. Select a day to review your takes.`}</small>
        </div>
      )}
      {tab === 'history' && (
        <>
          <div className="training-row">
            <button
              onClick={() => {
                setDay('')
                setCalendar(calendar + 1)
              }}
            >{t`Earlier dates`}</button>
            <span>
              {days[0]} – {days[27]}
            </span>
            <button
              disabled={!calendar}
              onClick={() => {
                setDay('')
                setCalendar(calendar - 1)
              }}
            >{t`Later dates`}</button>
            {data.more && <button disabled={busy} onClick={older}>{t`Load older history`}</button>}
          </div>
          <div className="practice-calendar">
            {days.map((key) => {
              const summary = totals(byDay.get(key) ?? [])
              return (
                <button
                  key={key}
                  aria-pressed={key === day}
                  aria-label={key}
                  aria-description={t`${summary.minutes} min` + ' · ' + summary.accuracy}
                  data-activity={
                    !byDay.has(key) ? 0 : summary.minutes >= goal ? 3 : summary.minutes >= goal / 2 ? 2 : 1
                  }
                  onClick={() => setDay(day === key ? '' : key)}
                >
                  {key.slice(5)} {summary.minutes >= goal ? '✓' : ''}
                  <small>
                    {summary.minutes}m · {summary.accuracy}
                  </small>
                </button>
              )
            })}
          </div>
        </>
      )}
      {!skillView && (
        <dl className="ws-stats" aria-label={day || t`All dates`}>
          <div>
            <dt>{day || t`All dates`}</dt>
            <dd>{t`${stats.notes} notes`}</dd>
          </div>
          <div>
            <dt>{t`Accuracy`}</dt>
            <dd>{stats.accuracy}</dd>
          </div>
          <div>
            <dt>{t`Average timing`}</dt>
            <dd>{stats.timing}</dd>
          </div>
        </dl>
      )}
      {tab === 'overview' && (
        <>
          {frequent.length > 0 && (
            <details className="course-card">
              <summary>
                {t`Most practised`} · {t`Loaded history`}
              </summary>
              {frequent.map(([path, count]) => (
                <div className="pf-history" key={path}>
                  <span title={path}>{filename(path)}</span>
                  <span>
                    {count} {t`takes`}
                  </span>
                </div>
              ))}
            </details>
          )}
          <ResumeLesson recommendations={{ dismissed, dismiss }} />
          <details className="course-card ws-goal-settings">
            <summary>{t`Practice goals`}</summary>
            <div className="training-row">
              <label>
                {t`Daily goal`}
                <select
                  value={goal}
                  onChange={(e) => {
                    setGoal(+e.target.value)
                    save('goals.daily', e.target.value)
                  }}
                >
                  {[5, 10, 15, 20, 30, 45, 60].map((n) => (
                    <option key={n} value={n}>{t`${n} min`}</option>
                  ))}
                </select>
              </label>
              <label>
                {t`Weekly goal`}
                <select
                  value={weekly}
                  onChange={(e) => {
                    setWeekly(+e.target.value)
                    save('goals.weekly', e.target.value)
                  }}
                >
                  {[30, 60, 90, 120, 180, 240, 300, 420].map((n) => (
                    <option key={n} value={n}>{t`${n} min`}</option>
                  ))}
                </select>
              </label>
            </div>
            <small>{t`Goals count song practice only.`}</small>
          </details>
        </>
      )}
      {(tab === 'songs' || tab === 'overview') && (
        <>
          {suggestions.length > 0 && <h3>{t`Worth revisiting`}</h3>}
          {suggestions.map(({ id, row, bar, count, attempts, errors, delays }) => (
            <div className="training-row" key={id}>
              <button disabled={busy} onClick={() => void revisit(row, bar)}>
                {filename(row.path)} · {handText(row.take.hand)} · {Number.isFinite(row.take.speed) ? row.take.speed + '%' : '–'} ·{' '}
                {modeText(waitedForNotes(row.take))} · {passageText(progressPassage(row.take))} ·{' '}
                {t`Bar ${bar} · ${count} of ${attempts} takes · ${errors} note errors · ${delays} slow takes`}
              </button>
              <button onClick={() => dismiss(id)}>{t`Dismiss today`}</button>
            </div>
          ))}
          <div className="training-row">
            {daily >= goal && <strong>{t`Daily goal reached`}</strong>}
            {week >= weekly && <strong>{t`Weekly goal reached`}</strong>}
            {streak >= 7 && <strong>{t`Seven days in a row`}</strong>}
            {selected.some(
              ({ take: k }) =>
                k.input !== 'mic' &&
                completedTake(k) &&
                k.counts.hit > 0 &&
                !k.counts.extra &&
                !k.counts.missed,
            ) && <strong>{t`Perfect take`}</strong>}
          </div>
        </>
      )}
      {tab === 'history' && (
        <>
          <h3>{t`Recent takes`}</h3>
          {!selected.length && <span>{t`No matching takes yet.`}</span>}
          {selected.slice(0, limit).map((row, i) => (
            <div key={i}>
              {filename(row.path)} · {handText(row.take.hand)} · {Number.isFinite(row.take.speed) ? row.take.speed + '%' : '–'} ·{' '}
              {modeText(waitedForNotes(row.take))} · {passageText(progressPassage(row.take))} ·{' '}
              {row.take.input === 'mic'
                ? t`Microphone · ${row.take.counts.hit} target notes · ${row.take.waitSec} s at cues`
                : totals([row]).accuracy}
              {' · '}
              {completedTake(row.take) ? t`Complete` : t`Partial`}{' '}
              {row.take.keyboard && `· ${row.take.keyboard.low}–${row.take.keyboard.high}`}
            </div>
          ))}
        </>
      )}
      {tab === 'songs' && (
        <>
          <h3>{t`Best completed songs`}</h3>
          {!groups.size && <small>{t`No matching takes yet.`}</small>}
          <small>{t`Consistency counts the last three completed takes at 95% accuracy or higher with matching settings.`}</small>
          {Array.from(groups.entries())
            .slice(0, limit)
            .map(([key, songs]) => {
              const { path, take: k } = songs[0]
              const accuracy = (row: History['takes'][number]) => {
                const { hit, missed, extra } = row.take.counts
                return hit / (hit + missed + extra)
              }
              const best = songs.reduce((a, b) => (accuracy(b) > accuracy(a) ? b : a))
              const consistent = songs.slice(0, 3).filter((row) => accuracy(row) >= 0.95).length
              return (
                <div key={key}>
                  {filename(path)} · {totals([best]).accuracy} · {k.speed}% · {handText(k.hand)} ·{' '}
                  {waitedForNotes(k) ? t`Wait` : t`Continuous`}
                  {' · '}
                  {k.assisted === undefined
                    ? t`Assistance unknown`
                    : k.assisted
                      ? t`Assisted`
                      : t`Unassisted`}
                  {k.keyboard && ` · ${k.keyboard.low}–${k.keyboard.high}`} · {consistent}/3
                </div>
              )
            })}
        </>
      )}
      {tab === 'skills' && (
        <>
          <h3>{t`Skills · first tries`}</h3>
          {!exercises.length && <small>{t`No matching takes yet.`}</small>}
          <div className="training-row">
            {exercises.map((mode) => {
              const rounds = roundsByExercise.get(mode)!
              return (
                <button key={mode} onClick={() => train(mode, rounds[0])}>
                  {modes[mode]} · {rounds.filter((a) => a.clean).length}/{rounds.length}
                </button>
              )
            })}
          </div>
          {attempts.some((a) => a.timing) && (
            <details>
              <summary>{t`Recent rhythm and lane timing`}</summary>
              {attempts
                .filter((a) => a.timing)
                .slice(0, 20)
                .map((a) => {
                  const { errors, extra, targets, offset, attempt, done } = a.timing!
                  const mean = errors.length
                    ? Math.round(errors.reduce((sum, v) => sum + v, 0) / errors.length)
                    : undefined
                  return (
                    <div key={a.id}>
                      {dayOf(a.at)} · {modes[a.exercise as Exercise]} · {a.bpm} BPM ·{' '}
                      {done ? t`Try ${attempt}` : t`Partial`} · {errors.length}/{targets} ·{' '}
                      {t`${extra} extra`} · {t`Offset ${offset} ms`}
                      {mean !== undefined && (
                        <div>
                          {mean < 0 ? t`Early by ${-mean} ms` : mean > 0 ? t`Late by ${mean} ms` : t`On time`}{' '}
                          · {errors.join(', ')} ms
                        </div>
                      )}
                    </div>
                  )
                })}
            </details>
          )}
          <h3>{t`Skills due for review`}</h3>
          {exercises
            .filter((mode) => {
              const recent = roundsByExercise.get(mode)!.slice(0, 5)
              return (
                dayOf(recent[0].at) <= dateAgo(recent.every((a) => a.clean) ? 7 : 2) &&
                !dismissed.includes('exercise.' + mode)
              )
            })
            .map((mode) => {
              const latest = roundsByExercise.get(mode)![0]
              return (
                <div key={mode} className="training-row">
                  <button onClick={() => train(mode, latest)}>
                    {modes[mode]} · {t`Last practised ${dayOf(latest.at)}`}
                  </button>
                  <button onClick={() => dismiss('exercise.' + mode)}>{t`Dismiss today`}</button>
                </div>
              )
            })}
        </>
      )}
      {tab === 'overview' && <Routine modes={modes} />}
      {(tab === 'songs' ? groups.size : tab === 'history' ? selected.length : 0) > limit && (
        <button onClick={() => expand((n) => n + 30)}>{t`Show more`}</button>
      )}
      {tab !== 'history' && data.more && (
        <button disabled={busy} onClick={older}>{t`Load older history`}</button>
      )}
      {data.more && <small>{t`Totals cover loaded history. Load older history to extend them.`}</small>}
    </div>
  )
}
