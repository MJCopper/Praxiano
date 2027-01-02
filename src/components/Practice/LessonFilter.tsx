import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import type { LibraryFile } from '../../types'
import { SearchField, SelectField, Toggle } from '../Workspace/Fields'
import { libraryFilterDefaults, useCourse } from '../../store/curriculum'
import { difficulties } from '../../practice/arrangements'
import { grades, matchesLesson, stateOf, isFavourite } from '../../practice/curriculum'
import { useEffect, useMemo, useRef, useState } from 'react'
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

const change = useCourse.setState

function LessonFilterFields() {
  const level = useCourse((s) => s.level)
  const hands = useCourse((s) => s.hands)
  const lyricsOnly = useCourse(s => s.lyricsOnly)
  const fit = useCourse((s) => s.fit)
  const { low, high } = useControllerRange()
  return (
    <>
      <SelectField label={t`Difficulty`} value={level} onValue={(level) => change({ level })}>
        <option value="">{t`All levels`}</option>
        {difficulties.map(name => (
          <option key={name} value={name}>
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
      <Toggle label={t`Has lyrics`} checked={lyricsOnly} onValue={lyricsOnly => change({ lyricsOnly })} />
    </>
  )
}

function FilterDialog({ close, reset }: { close: () => void; reset: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const s = useCourse()
  const tags = useStore(s => s.libraryTags)
  const path = useStore(s => s.midi?._filePath)
  const indexed = useLessonIndex(s => path ? s.songs[path] : undefined)
  const current = path ? s.items.find(i => i.path === path)?.analysis ?? indexed : undefined
  const {low, high} = useControllerRange()
  const categories = useMemo(() => [...new Set(s.items.map(i => i.category))].sort(), [s.items])
  useEffect(() => { dialog.current?.showModal() }, [])
  return createPortal(
    <dialog ref={dialog} className="file-filters" aria-label={t`Library filters`} onCancel={close}
      onKeyDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
      <strong>{t`Library filters`}</strong>
      <div className="library-lesson-filters">
        <SelectField label={t`Sort by`} value={s.orderBy} onValue={orderBy => change({orderBy})}>
          <option value="">{t`Default order`}</option>
          <option value="category">{t`Category`}</option>
          <option value="title">{t`Title`}</option>
          <option value="difficulty">{t`Difficulty`}</option>
          <option value="recent">{t`Last practised`}</option>
          <option value="progress">{t`Best passing accuracy`}</option>
        </SelectField>
        <SelectField label={t`All progress`} value={s.status} onValue={status => change({status})}>
          <option value="">{t`All progress`}</option>
          <option value="new">{t`New`}</option>
          <option value="learning">{t`Learning`}</option>
          <option value="mastered">{t`Mastered`}</option>
          <option value="review">{t`Ready for review`}</option>
        </SelectField>
        <Toggle label={t`Recently practised`} checked={s.practisedOnly}
          onValue={on => change({practisedOnly:on, orderBy:on ? 'recent' : s.orderBy === 'recent' ? '' : s.orderBy})} />
        <Toggle label={t`Favourites`} checked={s.stars} onValue={stars => change({stars})} />
        <SelectField label={t`All categories`} value={s.category} onValue={category => change({category})}>
          <option value="">{t`All categories`}</option>
          {categories.map(c => <option key={c}>{c}</option>)}
        </SelectField>
        <SearchField label={t`Folder`} value={s.folder} onValue={folder => change({folder})} />
        <LessonFilterFields />
        {tags.length > 0 && <SelectField label={t`Tags`} value={s.tag} onValue={tag => change({tag})}>
          <option value="">{t`All tags`}</option>
          {tags.map(tag => <option key={tag}>{tag}</option>)}
        </SelectField>}
      </div>
      {current && <small>{current.low >= low && current.high <= high ? t`Fits keyboard` : t`Outside keyboard`} · {current.low}–{current.high}</small>}
      {s.busy && <div>{t`Checking library`} {s.checked}/{s.items.length}{' '}
        <button onClick={() => change({paused: !s.paused})}>{s.paused ? t`Resume` : t`Pause scan`}</button>
      </div>}
      {!s.busy && <button onClick={() => change({ retryScan: s.retryScan + 1 })}>{t`Refresh and retry`}</button>}
      <footer>
        <button onClick={reset}>{t`Clear filters`}</button>
        <button onClick={close}>{t`Done`}</button>
      </footer>
    </dialog>, document.body)
}

export function useLessonFilter(search: string, clearTags?: () => void) {
  const [open, show] = useState(false)
  const {level, hands, fit, lyricsOnly, stars, category, status, practisedOnly, orderBy, folder, tag} =
    useCourse(useShallow(({level, hands, fit, lyricsOnly, stars, category, status, practisedOnly, orderBy, folder, tag}) =>
      ({level, hands, fit, lyricsOnly, stars, category, status, practisedOnly, orderBy, folder, tag})))
  const count = [level, hands, fit, lyricsOnly, stars, category, status, practisedOnly, orderBy, folder, tag].filter(Boolean).length
  const active = !!(count || search)
  const rules = useCourse(s => s.rules)
  const tags = useStore(s => tag ? s.songTags : null)
  const favourites = useStore(s => stars ? s.libraryFavourites : null)
  const lyrics = useStore(s => lyricsOnly ? s.lyricSongs : null)
  const songs = useLessonIndex(s => hands || fit ? s.songs : null)
  const catalogue = useCourse(s => active ? s.items : null)
  const entries = useMemo(() => catalogue && new Map(catalogue.map(i => [i.path, i])), [catalogue])
  const { low, high } = useControllerRange()
  const matches = useMemo(() => {
    const filters = { level, hands, fit }
    const range = { low, high }
    const prefix = folder.trim().toLowerCase().replaceAll('\\', '/').replace(/\/+$/, '')
    const now = Date.now()
    return ({path,difficulty}: LibraryFile) => {
      if (lyrics && !lyrics.has(path)) return false
      if (tags && !tags[path]?.includes(tag)) return false
      if (prefix && !path.toLowerCase().replaceAll('\\', '/').includes(prefix + '/')) return false
      const i = entries?.get(path)
      if (favourites && !(i ? isFavourite(i, favourites) : favourites.has(path))) return false
      if (category && i?.category !== category) return false
      if (practisedOnly && (!i?.progress.last || i.edit?.exclude)) return false
      if (status && (!i || stateOf(i.progress, rules, now) !== status)) return false
      if (level && difficulties.includes(level)) {
        const label = difficulty || (i && grades[i.level])
        if (label?.toLowerCase() !== level.toLowerCase()) return false
        return matchesLesson(path, i?.level, i?.analysis ?? songs?.[path], {...filters,level:''}, range)
      }
      return matchesLesson(path, i?.level, i?.analysis ?? songs?.[path], filters, range)
    }
  }, [lyrics, tags, tag, folder, entries, favourites, category, practisedOnly, status, rules, songs, level, hands, fit, low, high])
  const sort = useMemo(() => (files: LibraryFile[]) => {
    if (!orderBy) return files
    return files.sort((left, right) => {
      const a = entries?.get(left.path), b = entries?.get(right.path)
      if (!a || !b) return Number(!!b) - Number(!!a) || left.name.localeCompare(right.name)
      const rank = orderBy === 'difficulty'
        ? difficulties.indexOf(left.difficulty || grades[a.level]) - difficulties.indexOf(right.difficulty || grades[b.level])
        : orderBy === 'recent' ? b.progress.last - a.progress.last
        : orderBy === 'progress' ? (b.progress.best ?? -1) - (a.progress.best ?? -1)
        : orderBy === 'category' ? a.category.localeCompare(b.category) || a.order - b.order : 0
      return rank || a.title.localeCompare(b.title)
    })
  }, [orderBy, entries])
  const reset = () => { change(libraryFilterDefaults); clearTags?.() }
  const controls = <>
    <button type="button" aria-haspopup="dialog" onClick={() => show(true)}>{t`Filters`}{count ? ' (' + count + ')' : ''}</button>
    {open && <FilterDialog close={() => show(false)} reset={reset}/>}
  </>
  return { controls, matches, active, entries, sort }
}
