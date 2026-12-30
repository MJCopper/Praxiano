import { SelectField, Toggle } from '../Workspace/Fields'
import { visit } from '../Workspace/navigation'
import { useCourse } from '../../store/curriculum'
import { grades, matchesLesson, type LessonFilters } from '../../practice/curriculum'
import { useEffect, useMemo } from 'react'
import { indexLesson, useLessonIndex } from '../../store/lessonIndex'
import { useStore } from '../../store'
import { useControllerRange } from '../../hooks/useControllerRange'
import { t } from '../../utils/i18n'

export function useIndexLesson() {
  const midi = useStore((s) => s.midi)
  useEffect(() => {
    void indexLesson(midi)
  }, [midi])
}

function filterDrawer(patch: Partial<LessonFilters>) {
  useCourse.setState({ ...patch, offset: 0 })
}

export function LessonFilterFields({ change = filterDrawer }: { change?: typeof filterDrawer }) {
  const level = useCourse((s) => s.level)
  const hands = useCourse((s) => s.hands)
  const fit = useCourse((s) => s.fit)
  const { low, high } = useControllerRange()
  return (
    <>
      <SelectField label={t`Difficulty`} value={level} onValue={(level) => change({ level })}>
        <option value="">{t`All levels`}</option>
        {grades.map((name, n) => (
          <option key={name} value={n}>
            {name}
          </option>
        ))}
        <option value="lesson">{t`Lesson suffix`}</option>
      </SelectField>
      <SelectField
        label={t`Hands`}
        value={hands}
        onValue={(hands) => change({ hands, ...(hands === 'unknown' && { fit: false }) })}
      >
        <option value="">{t`All songs`}</option>
        <option value="1">{t`Left only`}</option>
        <option value="2">{t`Right only`}</option>
        <option value="3">{t`Both hands`}</option>
        <option value="unknown">{t`Range unknown`}</option>
      </SelectField>
      <Toggle
        label={t`Fits my keyboard`}
        title={t`Fits keys ${low}–${high}`}
        checked={fit}
        onValue={(fit) => change({ fit, ...(hands === 'unknown' && { hands: '' }) })}
      />
    </>
  )
}

const matchAll = () => true

export function useLessonFilter(enabled = true) {
  const level = useCourse(s => enabled ? s.level : '')
  const hands = useCourse(s => enabled ? s.hands : '')
  const fit = useCourse(s => enabled && s.fit)
  const active = !!(level || hands || fit)
  const path = useStore(s => enabled ? s.midi?._filePath : undefined)
  // Library indexing publishes batches. An unfiltered list only needs the
  // current song's reach, so don't rebuild a path map for each batch.
  const songs = useLessonIndex(s => active ? s.songs : null)
  const catalogue = useCourse(s => active ? s.items : null)
  const entries = useMemo(() => catalogue && new Map(catalogue.map(i => [i.path, i])), [catalogue])
  const currentSong = useLessonIndex(s => path ? s.songs[path] : undefined)
  const reachForPath = useMemo(() => {
    let source: typeof catalogue = null
    let found: NonNullable<typeof catalogue>[number] | undefined
    return (s: ReturnType<typeof useCourse.getState>) => {
      if (!path || active) return undefined
      if (s.items !== source) {
        source = s.items
        found = source.find(i => i.path === path)
      }
      return found?.analysis
    }
  }, [active, path])
  const courseReach = useCourse(reachForPath)
  const { low, high } = useControllerRange()
  const current = path ? entries?.get(path)?.analysis ?? courseReach ?? currentSong : undefined
  const matches = useMemo(() => {
    if (!active) return matchAll
    const filters = { level, hands, fit }
    const range = { low, high }
    return (file: { path: string }) => {
      const entry = entries?.get(file.path)
      return matchesLesson(file.path, entry?.level, entry?.analysis ?? songs?.[file.path], filters, range)
    }
  }, [active, songs, level, hands, fit, low, high, entries])
  const controls = (
    <div className="library-lesson-filters">
      <LessonFilterFields />
      <button
        className="library-catalogue-link"
        onClick={() => {
          useCourse.setState({ offset: 0 })
          useStore.getState().setSettingsPanelOpen(false)
          visit('learn', '', true)
        }}
      >{t`Browse arrangements`}</button>
      {current && (
        <small>
          {current.low >= low && current.high <= high ? t`Fits keyboard` : t`Outside keyboard`} ·{' '}
          {current.low}–{current.high}
        </small>
      )}
    </div>
  )
  return { controls, matches, active }
}
