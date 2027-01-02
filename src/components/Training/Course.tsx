import { phoneLibrary } from '../../utils/libraryWidth'
import { PianoEngine } from '../../piano/PianoEngine'
import {
  Settings,
  BookOpen,
  Dumbbell,
} from 'lucide-react'
import { DailyGoal } from '../Workspace/DailyGoal'
import { Action, Card, Meter, Stepper } from '../Workspace/Controls'
import { visit, openLibrary, songDetails } from '../Workspace/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../../store'
import { useControllerRange } from '../../hooks/useControllerRange'
import { LyricsMark } from '../SettingsPanel/LibrarySongName'
import { openSongByPath } from '../../utils/queueControl'
import {
  usePractice,
  setSpeedPercent,
} from '../../practice/practiceMode'
import { lessonSteps, prepareLessonStep } from '../../practice/guidedPractice'
import { validCheckpoint } from '../../practice/checkpoints'
import { practiseBars } from '../../practice/session'
import { closeTraining, useTraining, type Exercise } from '../../practice/training'
import {
  daily,
  fits,
  grades,
  isFavourite,
  recommend,
  stateOf,
  skill,
  type Item,
  type Hand,
} from '../../practice/curriculum'
import {
  scan,
  useCourse,
  editEntry,
  savePlan,
  newPlan,
  changeBlock,
  libraryFilterDefaults,
  type Block,
} from '../../store/curriculum'
import { dismissTimer, startBlock } from './RoutineTimer'
import { PassageDrill } from './PassageDrill'
import { t } from '../../utils/i18n'
import ResumeLesson from '../Practice/ResumeLesson'

const set = useCourse.setState
function groups(items: Item[]) {
  const map = new Map<string, Item[]>()
  for (const i of items) {
    const list = map.get(i.group) ?? []
    list.push(i)
    map.set(i.group, list)
  }
  for (const list of map.values()) list.sort((a, b) => a.level - b.level)
  return map
}
export function Course({ train, modes, drawer = false }: { drawer?: boolean; train: (e: Exercise) => void; modes: Record<Exercise, string> }) {
  const files = useStore((s) => s.libraryFiles)
  const handPlans = useStore((s) => s.handPlans)
  const current = useStore((s) => s.midi?._filePath)
  const range = useControllerRange()
  const state = useCourse()
  const page = drawer ? 'practice' : state.page
  const { items: catalogue, busy, ready, rules, schedule } = state
  const favourites = useStore((s) => s.libraryFavourites)
  const hidden = useStore((s) => s.hiddenLibraryFiles)
  const items = useMemo(() => {
    if (!hidden.length) return catalogue
    const exclude = new Set(hidden)
    return catalogue.filter((i) => !exclude.has(i.path))
  }, [catalogue, hidden])
  const [opening, lock] = useState(false)
  const [error, message] = useState('')

  const [link, pair] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const [minutes, duration] = useState(20)
  const swap = (replacement: string) => set({ replacement })
  const [clock, setClock] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => setClock(Date.now()), 60000)
    return () => clearInterval(id)
  }, [])
  const labels = { new: t`New`, learning: t`Learning`, mastered: t`Mastered`, review: t`Ready for review` }
  const reasons: Record<string, string> = {
    continue: t`Continue learning`,
    next: t`Next arrangement`,
    skill: t`Practise a skill from a difficult passage`,
    favorite: t`Favourite`,
    category: t`Preferred category`,
    level: t`Suitable for your level`,
  }
  const panelActive = useStore(s => s.settingsPanelOpen)
  const scanning = drawer || !panelActive || state.libraryView === 'queue'
  useEffect(() => scanning ? scan(files) : undefined, [scanning, files, handPlans, rules.accuracy, rules.speed, rules.passes])
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [page, ready])
  const byPath = useMemo(() => new Map(items.map((i) => [i.path, i])), [items])
  const drillItem = byPath.get(state.selected)
  const drill = drawer && state.drillBar && drillItem ? { item: drillItem, bar: state.drillBar } : null
  const all = useMemo(() => groups(page === 'practice' ? items : []), [items, page])
  const ranked = useMemo(
    () => (page === 'today' ? recommend(items, range, rules, clock, favourites, 6) : []),
    [page, items, range.low, range.high, rules, clock, favourites],
  )
  const recent = useMemo(
    () =>
      page === 'today'
        ? items
            .filter((i) => i.progress.last > 0)
            .sort((a, b) => b.progress.last - a.progress.last)
            .slice(0, 5)
        : [],
    [items, page],
  )
  const mastered = useMemo(() => page === 'today'
    ? items.reduce((count, i) => count + Number(i.progress.passes >= rules.passes), 0)
    : 0, [items, page, rules.passes])
  const selected = state.selected ? byPath.get(state.selected) : byPath.get(current ?? '') || ranked[0]?.i || items[0]
  const inspect = page === 'practice'
  const weak = useMemo(
    () =>
      (inspect ? items : [])
        .filter((i) => i.progress.weak && !i.edit?.exclude)
        .sort((a, b) => b.progress.last - a.progress.last),
    [items, inspect],
  )
  const exams = useMemo(
    () =>
      (page === 'today' ? items : []).filter(
        (i) => i.progress.due && i.progress.due <= clock && !i.edit?.exclude && (i.edit?.later ?? 0) <= clock,
      ),
    [items, clock, page],
  )
  const next = ranked[0]
  const deferred = useMemo(() => page === 'today' ? items.find(
    (i) =>
      i.progress.last > 0 &&
      !i.edit?.exclude &&
      !i.error &&
      !fits(i.analysis, range) &&
      (fits(i.analysis?.left, range) || fits(i.analysis?.right, range)),
  ) : undefined, [page, items, range.low, range.high])
  function focus(i: Item) {
    message('')
    songDetails(i.path, i.progress.weak?.bar ?? 1)
  }
  async function open(
    i: Item,
    action: 'listen' | 'guided' | 'play' | 'loop' | 'arrange',
    from = 1,
    block?: Block,
    hand?: Hand,
  ) {
    if (opening) return
    lock(true)
    message('')
    try {
      const before = useStore.getState()
      if (
        action !== 'listen' &&
        action !== 'arrange' &&
        before.noteEditorActive
      ) {
        message(t`Close the Note Editor first.`)
        return
      }
      const checkpoint =
        action === 'guided'
          ? (await window.electronAPI.lessonCheckpoints(i.path)).find((r) => r.path === i.path)?.progress
          : undefined
      if (useStore.getState().midi?._filePath !== i.path) {
        const result = await openSongByPath(i.path, false)
        if (result === 'cancelled') return
        if (result !== 'opened') throw Error()
      }
      const s = useStore.getState()
      if (!s.midi || s.midi._filePath !== i.path) throw Error()
      set({ selected: i.path, activeBar: from })
      if (action === 'listen') {
        if (drawer && phoneLibrary()) s.setSettingsPanelOpen(false)
        closeTraining()
        PianoEngine.startPlayback()
        return
      }
      if (action === 'arrange') {
        visit('studio', 'arrange')
        return
      }
      if (action === 'loop' && s.barStarts[from - 1] === undefined) {
        if (!drawer) useTraining.setState({ open: true })
        set({ error: true })
        message(t`Choose a bar within this song.`)
        return
      }
      if (block?.revision && s.songKey && block.revision !== s.songKey) {
        set({ error: true })
        if (!drawer) useTraining.setState({ open: true })
        return
      }
      const entry = action === 'play' ? PianoEngine.libraryPractice() : PianoEngine.lessonEntry(true)
      if (entry !== 'unavailable' && drawer && phoneLibrary()) s.setSettingsPanelOpen(false)
      if (entry === 'trial') {
        closeTraining()
        return
      }
      if (entry === 'unavailable') {
        if (!drawer) useTraining.setState({ open: true })
        songDetails(i.path)
        set({ error: true })
        return
      }
      closeTraining()
      const p = usePractice.getState()
      if (!p.songReady) return
      if (block && (!block.revision || block.revision === s.songKey))
        startBlock(block.minutes, i.title, block)
      if (action === 'guided' && block && i.progress.passes >= rules.passes && i.progress.due <= Date.now()) {
        if (s.loopRegionActive) s.setLoopRegionActive(false)
        if (prepareLessonStep('perform', undefined, null)) PianoEngine.startPlayback()
      } else if (action === 'guided') {
        const saved = validCheckpoint(checkpoint, s.midi.duration, s.songKey) ? checkpoint : undefined
        const steps = lessonSteps(p.onlyHand)
        const next = saved?.ready && rules.auto ? steps[steps.indexOf(saved.step) + 1] : undefined
        if (prepareLessonStep(next ?? saved?.step ?? 'listen', next ? undefined : saved, saved)) {
          usePractice.setState({ autoAdvance: rules.auto })
          PianoEngine.startPlayback()
        }
      } else if (action === 'loop') {
        const issue = i.progress.weak
        const at = practiseBars(Math.max(1, from - 1), from + 1, {
          hand: p.onlyHand ?? hand ?? issue?.hand ?? 'B',
          wait: issue?.wait ?? true,
        })
        if (at !== null) {
          setSpeedPercent(issue?.speed || 70)
          useStore.setState({ currentTime: at })
          PianoEngine.startPlayback()
        }
      }
    } catch {
      message(t`Could not open the lesson. Check the library and try again.`)
    } finally {
      lock(false)
    }
  }
  function start(b: Block) {
    if (b.exercise) {
      train(b.exercise)
      startBlock(b.minutes, modes[b.exercise], b)
      return
    }
    const i = byPath.get(b.path ?? '')
    if (!i || i.error || (b.revision && b.revision !== i.analysis?.revision)) {
      message(t`This file changed or is missing. Replace this activity.`)
      return
    }
    void open(i, b.bar ? 'loop' : 'guided', b.bar, b)
  }
  function choice(i: Item) {
    const a = i.analysis
    return (
      <div className="training-row lesson-version" data-grade={i.level} key={i.path}>
        <small>{labels[stateOf(i.progress, rules, clock)]}</small>
        {a && (
          <small data-fits={fits(a, range)}>
            {a.low}–{a.high} ·{' '}
            {a.hands === 1 ? t`Left` : a.hands === 2 ? t`Right` : a.hands === 3 ? t`Both` : t`Check hands`} ·{' '}
            {fits(a, range) ? t`Fits` : t`Outside range`}
          </small>
        )}
        {i.error && <small>{t`Analysis unavailable`}</small>}
        {typeof i.progress.best === 'number' && (
          <small className="pf-best">
            {t`Best passing accuracy`} {i.progress.best}%
          </small>
        )}
        {i.progress.last > 0 && <small>{new Date(i.progress.last).toLocaleDateString()}</small>}
      </div>
    )
  }
  const names = [t`Warm up`, t`Technique`, t`Repair`, t`Learn`, t`Review`]
  if (drill)
    return (
      <PassageDrill
        item={drill.item}
        bar={drill.bar}
        back={() => set({ drillBar: 0 })}
        repair={(hand) => {
          set({ drillBar: 0, repair: { path: drill.item.path, bar: drill.bar, after: Date.now() } })
          void open(drill.item, 'loop', drill.bar, undefined, hand)
        }}
      />
    )
  return (
    <div
      ref={list}
      className="course training-browse"
    >
      {page === 'practice' && !selected && ready && !busy && (
        <p role="status">{t`This song is unavailable. Select another arrangement in Library.`}</p>
      )}
      {(state.error || error) && (
        <span role="alert">{error || t`Unable to read or save course data. Retry the scan.`}</span>
      )}
      {ready && !items.length && (
        <Card title={t`Welcome to Praxiano`}>
          <Action primary onClick={() => openLibrary('files')}>{t`Open library`}</Action>
          <Action onClick={() => visit('exercises')}>{t`Exercises`}</Action>
        </Card>
      )}
      {page === 'today' && (
        <>
          <div className="course-card ws-hero">
            <div className="ws-home-head">
              <h2>{t`Continue`}</h2>
              <DailyGoal />
            </div>
            <ResumeLesson />
            {next && (
              <div className="ws-next-lesson">
                <div>
                  <strong>{next.i.title}</strong>
                  <small>
                    {grades[next.i.level]} · {reasons[next.reason]}
                  </small>
                </div>
                <Action
                  primary
                  disabled={opening}
                  onClick={() => open(next.i, 'guided')}
                >{t`Start lesson`}</Action>
                <Action
                  onClick={() => editEntry(next.i, { later: Date.now() + 86400000 })}
                >{t`Suggest tomorrow`}</Action>
              </div>
            )}
            <div className="training-row ws-home-links">
              {current && byPath.has(current) && (
                <button onClick={() => focus(byPath.get(current)!)}>
                  {t`Current song`} · {byPath.get(current)!.title}
                </button>
              )}
              <Action onClick={() => visit('learn')}>
                <BookOpen size={16} />
                {t`Browse library`}
              </Action>
              <Action onClick={() => visit('exercises')}>
                <Dumbbell size={16} />
                {t`Find an exercise`}
              </Action>
            </div>
            {deferred && (
              <button onClick={() => focus(deferred)}>
                {t`One hand fits your keyboard`} · {deferred.title}
              </button>
            )}
            {ranked.length > 1 && (
              <details>
                <summary>{t`Other suggestions`}</summary>
                {ranked.slice(1, 6).map(({ i, reason }) => (
                  <div className="training-row" key={i.path}>
                    <button onClick={() => focus(i)}>
                      {i.title} · {grades[i.level]}
                    </button>{' '}
                    {reasons[reason]}
                  </div>
                ))}
              </details>
            )}
            {!next && ready && items.length > 0 && !busy && (
              <small>{t`No new lesson fits the current filters and range. Browse Library or try a hand separately.`}</small>
            )}
          </div>
          {recent.length > 0 && (
            <Card title={t`Recently played`}>
              {recent.map((i) => (
                <Action key={i.path} onClick={() => focus(i)}>
                  {i.title} · {grades[i.level]}
                </Action>
              ))}
            </Card>
          )}
          <div className="course-card">
            <div className="training-row">
              <strong>{t`Daily routine`}</strong>
              <select
                aria-label={t`Daily routine`}
                value={minutes}
                onChange={(e) => duration(+e.target.value)}
              >
                {[10, 20, 30].map((n) => (
                  <option value={n} key={n}>
                    {n} min
                  </option>
                ))}
              </select>
              <button
                disabled={!ready}
                onClick={() => {
                  if (
                    schedule &&
                    schedule.blocks.some((b) => b.left !== undefined || b.status) &&
                    !window.confirm(t`Replace your saved routine and its timer progress?`)
                  )
                    return
                  dismissTimer()
                  swap('')
                  void savePlan(newPlan(daily(items, range, rules, minutes, Date.now(), favourites)))
                }}
              >
                {schedule ? t`Replace routine` : t`Plan today`}
              </button>
            </div>
            {schedule && (
              <small>
                {schedule.date} · {schedule.blocks.filter((b) => b.status === 'done').length}/
                {schedule.blocks.length} · {schedule.blocks.reduce((a, b) => a + b.minutes, 0)} min
              </small>
            )}
            {schedule && (
              <Meter
                label={t`Daily routine`}
                value={schedule.blocks.filter((b) => b.status === 'done').length}
                max={schedule.blocks.length}
              />
            )}
            {schedule?.blocks.map((b, n) => {
              const title = b.exercise
                ? modes[b.exercise]
                : (byPath.get(b.path ?? '')?.title ?? t`Missing lesson`)
              return (
                <div key={b.id} className="routine-block">
                  <strong>{names[n]}</strong>
                  <button disabled={opening || !!b.status} onClick={() => start(b)}>
                    {b.status === 'done'
                      ? '✓ '
                      : b.status === 'skip'
                        ? '↷ '
                        : b.left !== undefined
                          ? '▶ '
                          : ''}
                    {title}
                    {b.bar && t` · Bar ${b.bar}`}
                  </button>
                  <Stepper
                    label={names[n] + ' · ' + t`Minutes`}
                    min={1}
                    max={60}
                    value={b.minutes}
                    change={(minutes) => {
                      dismissTimer()
                      void changeBlock(b.id, { minutes, left: undefined }, false)
                    }}
                  />
                  <button
                    onClick={() => {
                      dismissTimer()
                      void changeBlock(
                        b.id,
                        { status: b.status ? undefined : 'skip', left: undefined },
                        false,
                      )
                    }}
                  >
                    {b.status ? t`Reset` : t`Skip`}
                  </button>
                  <select
                    aria-label={t`Replace with an exercise`}
                    value=""
                    onChange={(e) => {
                      dismissTimer()
                      void changeBlock(
                        b.id,
                        {
                          exercise: e.target.value as Exercise,
                          path: undefined,
                          revision: undefined,
                          bar: undefined,
                          left: undefined,
                          status: undefined,
                        },
                        false,
                      )
                    }}
                  >
                    <option disabled value="">{t`Choose exercise`}</option>
                    {Object.entries(modes).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => {
                      openLibrary('files')
                      set({ ...libraryFilterDefaults, filesFolder: null, replacement: b.id })
                    }}
                  >{t`Replace`}</button>
                </div>
              )
            })}
          </div>
          <div className="course-card">
            {t`${mastered} arrangements mastered · ${exams.length} due for review`}
            {exams.slice(0, 4).map((i) => (
              <div className="training-row" key={i.path}>
                <button onClick={() => focus(i)}>
                  {i.title} · {grades[i.level]}
                </button>
                <button onClick={() => editEntry(i, { later: Date.now() + 86400000 })}>{t`Tomorrow`}</button>
              </div>
            ))}
          </div>
          <div className="training-row ws-home-links">
            <Action onClick={() => useStore.getState().openSettingsWindow('practice', 'learning')}>
              <Settings size={16} />
              {t`Learning preferences`}
            </Action>
            <Action onClick={() => train('pitch')}>{t`Try a pitch assessment`}</Action>
          </div>
        </>
      )}
      {(page === 'practice') &&
        selected &&
        (() => {
          const i = selected,
            a = i.analysis,
            p = i.progress,
            versions = all.get(i.group) ?? []
          const higher = versions.find((x) => x.level > i.level)
          const issue = p.weak
          const target = state.selected === i.path ? state.activeBar : (issue?.bar ?? 1)
          return (
            <div className="ws-inspector" key={i.path}>
              <div className="course-card">
                <strong>{i.title}<LyricsMark path={i.path} /></strong> <small>{i.category}</small>
                <div className="training-row">
                  {versions.map((v) => (
                    <button key={v.path} aria-pressed={v.path === i.path} onClick={() => focus(v)}>
                      {grades[v.level]}<LyricsMark path={v.path} />
                    </button>
                  ))}
                  <button
                    aria-pressed={isFavourite(i, favourites)}
                    onClick={() => {
                      useStore.getState().setFavourites([i.path], !isFavourite(i, favourites))
                      // Clear the old catalogue flag once the library owns this favourite.
                      if (i.edit?.favorite) void editEntry(i, { favorite: false })
                    }}
                  >
                    ★ {t`Favourite`}
                  </button>
                </div>
                {choice(i)}
                {a && !fits(a, range) && (
                  <p>{t`Written notes extend outside this keyboard. Original octaves are preserved.`}</p>
                )}
                <div className="training-row ws-song-actions">
                  <Action disabled={opening} onClick={() => open(i, 'listen')}>{t`Listen`}</Action>
                  <Action disabled={opening} onClick={() => open(i, 'play')}>{t`Practice`}</Action>
                  <Action
                    primary
                    disabled={opening}
                    onClick={() => open(i, 'guided')}
                  >{t`Learn or resume`}</Action>
                </div>
                <details className="ws-song-details">
                  <summary>{t`Song details and practice goals`}</summary>
                  {a && (
                    <p>{t`${Math.round((a.seconds / 60) * 10) / 10} min · ${Math.round(a.tempo)} BPM · ${a.density.toFixed(1)} notes/s · largest chord ${a.chord} · span ${a.span} semitones`}</p>
                  )}
                  {a && (
                    <small>
                      {t`Left`} {a.left ? a.left.low + '–' + a.left.high : '—'} · {t`Right`}{' '}
                      {a.right ? a.right.low + '–' + a.right.high : '—'} · {t`Technique`} {modes[skill(i)]}
                    </small>
                  )}
                  <small>{t`${p.passes} qualifying performances · goal ${rules.passes} · ${rules.accuracy}% accuracy at ${rules.speed}% speed`}</small>
                  <p>{t`Play the entire arrangement continuously using the intended hands, with all notes reachable and without assistance. Keep average timing within 150 ms.`}</p>
                  <div className="training-row">
                    <button
                      disabled={opening}
                      onClick={() => open(i, 'arrange')}
                    >{t`Create intermediate copy`}</button>
                    <button onClick={() => train(skill(i))}>{modes[skill(i)]}</button>
                    <button onClick={() => editEntry(i, { exclude: !i.edit?.exclude })}>
                      {i.edit?.exclude ? t`Include in suggestions` : t`Hide from suggestions`}
                    </button>
                  </div>
                </details>
                {p.passes >= rules.passes && higher && (
                  <button onClick={() => focus(higher)}>
                    {t`Next arrangement`} · {grades[higher.level]}
                  </button>
                )}
                {p.due > 0 && (
                  <small>
                    {' '}
                    · {t`Review`} {new Date(p.due).toLocaleDateString()}
                  </small>
                )}
                <details>
                  <summary>{t`Edit library details`}</summary>
                  <small style={{ overflowWrap: 'anywhere' }}>{i.path}</small>
                  <div className="training-row">
                    <select
                      aria-label={t`Arrangement difficulty`}
                      value={i.level}
                      onChange={(e) => editEntry(i, { level: +e.target.value })}
                    >
                      {grades.map((g, n) => (
                        <option key={g} value={n}>
                          {g}
                        </option>
                      ))}
                    </select>
                    <button
                      disabled={!i.id}
                      onClick={() => editEntry(i, { group: 'separate/' + i.id })}
                    >{t`Separate this version`}</button>
                    <button
                      onClick={() => editEntry(i, { group: undefined, level: undefined })}
                    >{t`Restore filename matching`}</button>
                    <input
                      type="search"
                      value={link}
                      placeholder={t`Find another version`}
                      onChange={(e) => pair(e.target.value)}
                    />
                  </div>
                  {link &&
                    items
                      .filter(
                        (x) => x.group !== i.group && x.title.toLowerCase().includes(link.toLowerCase()),
                      )
                      .slice(0, 6)
                      .map((x) => (
                        <button
                          key={x.path}
                          onClick={() => {
                            void editEntry(i, { group: x.group })
                            pair('')
                          }}
                        >
                          {x.category} · {x.title} · {grades[x.level]}
                        </button>
                      ))}
                </details>
              </div>
              <div className="course-card">
                {issue && (
                  <p>
                    {t`Revisit bar ${issue.bar} · ${issue.count} takes`} ·{' '}
                    {issue.reason === 'delay'
                      ? t`Slow Wait cues`
                      : issue.reason === 'miss'
                        ? t`Missed notes`
                        : t`Extra notes`}
                  </p>
                )}
                <div className="training-row">
                  <label>
                    {t`Bar`}{' '}
                    <input
                      type="number"
                      min="1"
                      style={{ width: 70 }}
                      value={target}
                      onChange={(e) => {
                        const n = Math.max(1, Math.round(+e.target.value))
                        set({ selected: i.path, activeBar: n })
                      }}
                    />
                  </label>
                  <button
                    disabled={opening}
                    onClick={() => open(i, 'loop', target)}
                  >{t`Loop with context`}</button>
                  {a?.left && (
                    <button disabled={opening} onClick={() => open(i, 'loop', target, undefined, 'L')}>
                      {t`Left hand`} {fits(a.left, range) ? '✓' : ''}
                    </button>
                  )}
                  {a?.right && (
                    <button disabled={opening} onClick={() => open(i, 'loop', target, undefined, 'R')}>
                      {t`Right hand`} {fits(a.right, range) ? '✓' : ''}
                    </button>
                  )}
                  <button
                    disabled={!a}
                    onClick={() => set({ selected: i.path, activeBar: target, drillBar: target })}
                  >{t`Build a drill`}</button>
                </div>
              </div>
              {weak.length > 0 && (
                <details>
                  <summary>{t`Other difficult passages`}</summary>
                  {weak.slice(0, 12).map((x) => (
                    <button key={x.path} onClick={() => focus(x)}>
                      {x.title} · {x.progress.weak!.bar}
                    </button>
                  ))}
                </details>
              )}
            </div>
          )
        })()}
    </div>
  )
}
