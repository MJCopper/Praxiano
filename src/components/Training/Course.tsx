import LibraryManager from '../LibraryManager'
import { PianoEngine } from '../../piano/PianoEngine'
import {
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  FilePlus2,
  RefreshCw,
  Settings,
  BookOpen,
  Dumbbell,
} from 'lucide-react'
import { SearchField, Toggle } from '../Workspace/Fields'
import { DailyGoal } from '../Workspace/DailyGoal'
import { Action, Card, Meter, Stepper, FilterActions } from '../Workspace/Controls'
import { visit } from '../Workspace/navigation'
import { useId, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../../store'
import { useControllerRange } from '../../hooks/useControllerRange'
import { LessonFilterFields } from '../Practice/LessonFilter'
import { useLessonIndex } from '../../store/lessonIndex'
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
  matchesLesson,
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
  type Block,
} from '../../store/curriculum'
import { dismissTimer, startBlock } from './RoutineTimer'
import { PassageDrill } from './PassageDrill'
import { dayOf } from '../../practice/progress'
import { t } from '../../utils/i18n'
import ResumeLesson from '../Practice/ResumeLesson'

let learnScroll = 0
const set = useCourse.setState
const filter = (patch: Partial<ReturnType<typeof useCourse.getState>>) => {
  learnScroll = 0
  // Filtering or paging ends an explicit selection in the wide inspector.
  set({ page: 'learn', offset: 0, ...patch })
}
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
export function Course({ train, modes }: { train: (e: Exercise) => void; modes: Record<Exercise, string> }) {
  const [importing, setImporting] = useState(false)
  async function importFile() {
    setImporting(true)
    message('')
    try {
      const file = await window.electronAPI.openMidiFile()
      if (file?.filePath) await useStore.getState().notifyLibrarySaved(file.filePath)
    } catch {
      message(t`Could not import the song.`)
    } finally {
      setImporting(false)
    }
  }
  function openFiles() {
    const s = useStore.getState()
    s.setSettingsPanelOpen(true)
  }
  const files = useStore((s) => s.libraryFiles)
  const handPlans = useStore((s) => s.handPlans)
  const current = useStore((s) => s.midi?._filePath)
  const range = useControllerRange()
  const songs = useLessonIndex((s) => s.songs)
  const state = useCourse()
  const {
    page,
    items: catalogue,
    tag,
    folder,
    busy,
    checked,
    ready,
    search,
    practisedOnly,
    orderBy,
    level,
    hands,
    category,
    fit,
    status,
    stars,
    rules,
    schedule,
    offset,
  } = state
  const favourites = useStore((s) => s.libraryFavourites)
  const tags = useStore((s) => s.libraryTags)
  const songTags = useStore((s) => s.songTags)
  const hidden = useStore((s) => s.hiddenLibraryFiles)
  const showHidden = useStore((s) => s.showHiddenLibraryFiles)
  const items = useMemo(() => {
    if (showHidden || !hidden.length) return catalogue
    const exclude = new Set(hidden)
    return catalogue.filter((i) => !exclude.has(i.path))
  }, [catalogue, hidden, showHidden])
  const [savedLessons, setSavedLessons] = useState<Set<string>>(new Set())
  const [filtersOpen, showFilters] = useState(false)
  const filtersId = useId()
  const filterCount = [
    practisedOnly,
    orderBy !== 'category',
    folder,
    tag,
    category,
    level,
    hands,
    status,
    stars,
    fit,
  ].filter(Boolean).length
  function clearFilters() {
    filter({
      practisedOnly: false,
      orderBy: 'category',
      search: '',
      folder: '',
      tag: '',
      category: '',
      level: '',
      hands: '',
      status: '',
      stars: false,
      fit: false,
    })
  }
  const [retry, refresh] = useState(0)
  const [opening, lock] = useState(false)
  const [error, message] = useState('')

  const [link, pair] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(false)
  const wideLibrary = wide && (page === 'learn' || page === 'practice')
  const [minutes, duration] = useState(20)
  const [replace, swap] = useState('')
  const [clock, setClock] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => setClock(Date.now()), 60000)
    return () => clearInterval(id)
  }, [])
  useEffect(() => {
    if (page !== 'learn') swap('')
  }, [page])
  const labels = { new: t`New`, learning: t`Learning`, mastered: t`Mastered`, review: t`Ready for review` }
  const reasons: Record<string, string> = {
    method: t`Next method lesson`,
    continue: t`Continue learning`,
    next: t`Next arrangement`,
    skill: t`Practise a skill from a difficult passage`,
    favorite: t`Favourite`,
    category: t`Preferred category`,
    level: t`Suitable for your level`,
  }
  useEffect(() => scan(files, retry > 0), [files, handPlans, retry, rules.accuracy, rules.speed, rules.passes])
  useEffect(() => {
    const node = wideLibrary ? results.current : list.current
    if (node) node.scrollTop = page === 'learn' || wideLibrary ? learnScroll : 0
  }, [page, ready, wideLibrary])
  const firstFilter = useRef(true)
  useEffect(() => {
    if (firstFilter.current) {
      firstFilter.current = false
      return
    }
    const node = (wideLibrary ? results : list).current
    // On a short screen, keep the field being edited in reach.
    if (
      node?.contains(document.activeElement) &&
      document.activeElement?.closest('.lesson-filters, .ws-search-row')
    )
      return
    node?.scrollTo(0, 0)
  }, [practisedOnly, orderBy, search, category, level, hands, status, fit, stars, tag, folder, offset])
  const byPath = useMemo(() => new Map(items.map((i) => [i.path, i])), [items])
  const drillItem = byPath.get(state.selected)
  const drill = state.drillBar && drillItem ? { item: drillItem, bar: state.drillBar } : null
  useEffect(() => {
    const node = list.current
    if (!node) return
    const resize = new ResizeObserver(([entry]) =>
      setWide(entry.contentRect.width >= 860 && entry.contentRect.height >= 340),
    )
    resize.observe(node)
    return () => resize.disconnect()
  }, [!!drill])
  const browsing = page === 'learn' || wideLibrary
  const needsGroups = browsing || page === 'practice'
  const all = useMemo(() => groups(needsGroups ? items : []), [items, needsGroups])
  const categories = useMemo(() => browsing ? [...new Set(items.map(i => i.category))].sort() : [], [items, browsing])
  const ranked = useMemo(
    () => (page === 'today' ? recommend(items, range, rules, clock, favourites, 6) : []),
    [page, items, range.low, range.high, rules, clock, favourites],
  )
  // The clock affects membership only when a progress filter is selected.
  const filterTime = status ? clock : 0
  const visible = useMemo(() => {
    if (!browsing) return []
    const term = search.trim().toLowerCase()
    const prefix = folder && folder.toLowerCase().replaceAll('\\', '/') + '/'
    const filters = { level, hands, fit }
    const filtered = practisedOnly || term || prefix || tag || category || level || hands || fit || stars || status
    const matches = filtered ? groups(items.filter(i =>
      (!practisedOnly || (i.progress.last > 0 && !i.edit?.exclude)) &&
      (!term || i.title.toLowerCase().includes(term) || i.path.toLowerCase().includes(term)) &&
      (!prefix || i.path.toLowerCase().replaceAll('\\', '/').includes(prefix)) &&
      (!tag || songTags[i.path]?.includes(tag)) &&
      (!category || i.category === category) &&
      matchesLesson(i.path, i.level, i.analysis ?? songs[i.path], filters, range) &&
      (!stars || isFavourite(i, favourites)) &&
      (!status || stateOf(i.progress, rules, filterTime) === status),
    )) : all
    const results = [...matches.values()]
    // Compute each arrangement group's best value once, outside the sort.
    const scores = new Map<Item[], number>()
    if (orderBy === 'recent' || orderBy === 'progress') {
      for (const group of results) {
        let best = -Infinity
        for (const item of group)
          best = Math.max(best, orderBy === 'recent' ? item.progress.last : item.progress.best ?? -1)
        scores.set(group, best)
      }
    }
    return results.sort((left, right) => {
      const a = left[0], b = right[0]
      const rank = orderBy === 'difficulty' ? a.level - b.level
        : scores.size ? scores.get(right)! - scores.get(left)!
        : orderBy === 'title' ? 0
        : a.category.localeCompare(b.category) || a.order - b.order
      return rank || a.title.localeCompare(b.title)
    })
  }, [browsing, all, songs, favourites, items, practisedOnly, orderBy, search, category, level, hands, stars,
    tag, folder, songTags, fit, range.low, range.high, status, rules, filterTime])
  // Home shows only recent lessons. Look up every visible arrangement here,
  // including checkpoints older than the twenty most recent ones.
  const pagePaths = JSON.stringify(visible.slice(offset, offset + 30).flatMap(rows => rows.map(i => i.path)))
  useEffect(() => {
    let live = true
    const paths: string[] = JSON.parse(pagePaths)
    async function loadSaved() {
      const saved = new Set<string>()
      for (let start = 0; live && start < paths.length; start += 400) {
        const rows = await window.electronAPI.lessonCheckpoints(paths.slice(start, start + 400))
        for (const row of rows) if (row.progress) saved.add(row.path)
      }
      if (live) setSavedLessons(saved)
    }
    void loadSaved().catch(console.error)
    return () => { live = false }
  }, [pagePaths])
  useEffect(() => {
    if (ready && !busy && offset >= visible.length && page === 'learn' && offset > 0) set({ offset: 0 })
  }, [ready, busy, offset, visible.length, page])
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
  const selected =
    page === 'learn'
      ? visible[offset]?.[0]
      : state.selected
        ? byPath.get(state.selected)
        : byPath.get(current ?? '') || ranked[0]?.i || items[0]
  const inspect = page === 'practice' || wideLibrary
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
    if (replace && state.page === 'learn') {
      dismissTimer()
      void changeBlock(
        replace,
        {
          path: i.path,
          songId: i.id,
          revision: i.analysis?.revision,
          exercise: undefined,
          bar: undefined,
          left: undefined,
          status: undefined,
        },
        false,
      )
      swap('')
      set({ page: 'today' })
      return
    }
    message('')
    if (page !== 'practice') visit('practice')
    set({ selected: i.path, page: 'practice', activeBar: i.progress.weak?.bar ?? 1 })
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
        (!before.practiceModeEnabled || before.noteEditorActive)
      ) {
        message(t`Enable Practice in Settings and close the Note Editor first.`)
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
        closeTraining()
        PianoEngine.startPlayback()
        return
      }
      if (action === 'arrange') {
        set({ tool: 'arrange' })
        useTraining.setState({ open: true })
        return
      }
      if (action === 'loop' && s.barStarts[from - 1] === undefined) {
        useTraining.setState({ open: true })
        set({ error: true })
        message(t`Choose a bar within this song.`)
        return
      }
      if (block?.revision && s.songKey && block.revision !== s.songKey) {
        set({ error: true })
        useTraining.setState({ open: true })
        return
      }
      const entry = PianoEngine.lessonEntry(true)
      if (entry === 'trial') {
        closeTraining()
        return
      }
      if (entry === 'unavailable') {
        useTraining.setState({ open: true })
        set({ selected: i.path, page: 'practice', error: true })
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
  function choice(i: Item, detail = false) {
    const a = i.analysis
    return (
      <div className="training-row lesson-version" data-grade={i.level} key={i.path}>
        {detail ? (
          <small>{labels[stateOf(i.progress, rules, clock)]}</small>
        ) : (
          <button
            aria-pressed={wideLibrary && selected?.path === i.path}
            data-hint={i.path}
            onClick={() => focus(i)}
          >
            {grades[i.level]} · {labels[stateOf(i.progress, rules, clock)]}
          </button>
        )}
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
        {!detail && !replace && (
          <div className="pf-song-actions">
            <Action disabled={opening} onClick={() => open(i, 'listen')}>{t`Play`}</Action>
            <Action disabled={opening} onClick={() => open(i, 'play')}>{t`Practice`}</Action>
            {savedLessons.has(i.path) && (
              <Action disabled={opening} onClick={() => open(i, 'guided')}>{t`Resume`}</Action>
            )}
          </div>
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
      className={'course training-browse' + (wideLibrary ? ' ws-library' : '')}
      onScroll={(e) => {
        if (!wideLibrary && page === 'learn') learnScroll = e.currentTarget.scrollTop
      }}
    >
      {(page === 'learn' || wideLibrary) && (
        <div className="training-row course-summary">
          <div className="ws-library-stats">
            <strong>
              {t`Pieces · ${all.size}`} · {t`Arrangements · ${items.length}`}
            </strong>
            <span>
              {t`Keyboard`} {range.low}–{range.high}
            </span>
          </div>
          {busy && (
            <>
              <small>
                {t`Checking library`} {checked}/{items.length}
              </small>
              <button onClick={() => set({ paused: !state.paused })}>
                {state.paused ? t`Resume` : t`Pause scan`}
              </button>
            </>
          )}
          <Action data-hint={t`Folders and files`} aria-label={t`Folders and files`} onClick={openFiles}>
            <FolderOpen size={18} />
            <span>{t`Folders and files`}</span>
          </Action>
          <Action
            data-hint={t`Import file`}
            aria-label={t`Import file`}
            disabled={importing}
            onClick={importFile}
          >
            <FilePlus2 size={18} />
            <span>{t`Import file`}</span>
          </Action>
          {!busy && (
            <Action
              aria-label={t`Refresh and retry`}
              data-hint={t`Refresh and retry`}
              onClick={() => refresh((n) => n + 1)}
            >
              <RefreshCw size={17} />
            </Action>
          )}
          <LibraryManager refresh={async()=>{
            const state=useStore.getState()
            if (state.libraryFolder) state.setLibraryFiles(await window.electronAPI.scanMidiFolder(state.libraryFolder))
          }}/>
        </div>
      )}
      {page === 'practice' && !selected && ready && !busy && (
        <p role="status">{t`This song is unavailable. Select another arrangement in Library.`}</p>
      )}
      {(state.error || error) && (
        <span role="alert">{error || t`Unable to read or save course data. Retry the scan.`}</span>
      )}
      {ready && !items.length && (
        <Card title={t`Welcome to Praxiano`}>
          <Action primary onClick={openFiles}>{t`Import songs`}</Action>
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
                      swap(b.id)
                      filter({ page: 'learn' })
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
      {(page === 'learn' || wideLibrary) && (
        <div
          ref={results}
          className="ws-results"
          onScroll={(e) => {
            if (wideLibrary) learnScroll = e.currentTarget.scrollTop
          }}
        >
          {replace && (
            <div className="training-row">
              <strong>{t`Pick a replacement arrangement`}</strong>
              <button
                onClick={() => {
                  swap('')
                  set({ page: 'today' })
                }}
              >{t`Cancel`}</button>
            </div>
          )}
          <div className="ws-search-row">
            <SearchField
              label={t`Search lessons`}
              placeholder={t`Title or artist`}
              value={search}
              onValue={(search) => filter({ search })}
            />

            <FilterActions
              filtersId={filtersId}
              filtersOpen={filtersOpen}
              showFilters={showFilters}
              filterCount={filterCount}
              clearFilters={clearFilters}
              search={search}
            />
          </div>
          <div className="lesson-filters" id={filtersId} hidden={!filtersOpen}>
            <select
              aria-label={t`Sort by`}
              value={orderBy}
              onChange={(e) => filter({ orderBy: e.target.value })}
            >
              <option value="category">{t`Category`}</option>
              <option value="title">{t`Title`}</option>
              <option value="difficulty">{t`Difficulty`}</option>
              <option value="recent">{t`Last practised`}</option>
              <option value="progress">{t`Best passing accuracy`}</option>
            </select>
            <SearchField label={t`Folder`} value={folder} onValue={(folder) => filter({ folder })} />
            {tags.length > 0 && (
              <select aria-label={t`Tags`} value={tag} onChange={(e) => filter({ tag: e.target.value })}>
                <option value="">{t`All tags`}</option>
                {tags.map((tag) => (
                  <option key={tag}>{tag}</option>
                ))}
              </select>
            )}
            <select
              aria-label={t`All categories`}
              value={category}
              onChange={(e) => filter({ category: e.target.value })}
            >
              <option value="">{t`All categories`}</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <LessonFilterFields change={filter} />
            <select
              aria-label={t`All progress`}
              value={status}
              onChange={(e) => filter({ status: e.target.value })}
            >
              <option value="">{t`All progress`}</option>
              {Object.entries(labels).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <Toggle
              label={t`Recently practised`}
              checked={practisedOnly}
              onValue={(enabled) => filter(enabled
                ? { practisedOnly: true, orderBy: 'recent' }
                : { practisedOnly: false })}
            />
            <Toggle label={t`Favourites`} checked={stars} onValue={(stars) => filter({ stars })} />
          </div>
          {(visible.length > 30 || filterCount > 0 || !!search) && (
            <div className="ws-pages">
              {visible.length > 30 && (
                <Action
                  aria-label={t`Previous`}
                  disabled={!offset}
                  onClick={() => filter({ offset: Math.max(0, offset - 30) })}
                >
                  <ChevronLeft size={18} />
                </Action>
              )}
              <small role="status">
                {visible.length > 30
                  ? `${offset + 1}–${Math.min(offset + 30, visible.length)} / ${visible.length}`
                  : t`Pieces · ${visible.length}`}
              </small>
              {visible.length > 30 && (
                <Action
                  aria-label={t`Next`}
                  disabled={offset + 30 >= visible.length}
                  onClick={() => filter({ offset: offset + 30 })}
                >
                  <ChevronRight size={18} />
                </Action>
              )}
            </div>
          )}
          {ready && items.length > 0 && visible.length === 0 && (
            <Card title={t`No matching songs`}>
              <Action onClick={clearFilters}>{t`Clear filters`}</Action>
            </Card>
          )}
          {visible.slice(offset, offset + 30).map((rows) => {
            const i = rows[0],
              done = (all.get(i.group) ?? []).filter((x) => x.progress.passes >= rules.passes)
            return (
              <div className="course-card pf-song-group" key={i.group}>
                <Action aria-label={t`Favourite` + ' ' + i.title} aria-pressed={isFavourite(i, favourites)}
                  onClick={() => {
                    useStore.getState().setFavourites([i.path], !isFavourite(i, favourites))
                    if (i.edit?.favorite) void editEntry(i, {favorite:false})
                  }}>{isFavourite(i, favourites) ? '★' : '☆'}</Action>
                <strong>{i.title}</strong> <small>{i.category}</small>{' '}
                {done.length > 0 && <small> · ✓ {done.map((x) => grades[x.level]).join(', ')}</small>}
                {rows.map((row) => choice(row))}
              </div>
            )
          })}
        </div>
      )}
      {(page === 'practice' || wideLibrary) &&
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
                <strong>{i.title}</strong> <small>{i.category}</small>
                <div className="training-row">
                  {versions.map((v) => (
                    <button key={v.path} aria-pressed={v.path === i.path} onClick={() => focus(v)}>
                      {grades[v.level]}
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
                {choice(i, true)}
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
