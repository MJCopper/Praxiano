import { usePracticing } from '../../piano/usePianoTransport'
import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import { setCurrentQueueView, useShownQueue } from '../../practice/queueViewState'
import { libraryDisplayName } from '../../utils/libraryNames'
import { openQueueAt } from '../../utils/queueControl'
import type { QueueView } from '../../utils/queueView'
import Tooltip from '../Tooltip'
import './playlist.css'

export function usePlaylistSearch(view: QueueView) {
  const paths = useStore((s) => s.queue.paths)
  const songFirst = useStore((s) => s.librarySongFirst)
  const shown = useShownQueue(view)
  const [query, setQuery] = useState('')
  const term = query.trim().toLocaleLowerCase()
  const results = useMemo(
    () =>
      term
        ? shown.filter((i) => {
            const path = paths[i]
            const name = libraryDisplayName(path.split(/[\\/]/).pop() ?? path, songFirst)
            return name.toLocaleLowerCase().includes(term) || path.toLocaleLowerCase().includes(term)
          })
        : shown,
    [term, shown, paths, songFirst],
  )
  return { query, setQuery, term, results, shown }
}

export function PlaylistSearch({
  search,
  beforeOpen,
  compact,
}: {
  compact?: boolean
  search: ReturnType<typeof usePlaylistSearch>
  beforeOpen?: () => void
}) {
  const { query, setQuery, results } = search
  return (
    <label className="playlist-search">
      <Search size={15} />
      <input
        type="search"
        aria-label={t`Search playlist`}
        placeholder={compact ? t`Search queue` : t`Search playlist`}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape' && query) {
            e.preventDefault()
            e.stopPropagation()
            setQuery('')
          }
          if (e.key === 'Enter' && results.length === 1) {
            e.preventDefault()
            e.stopPropagation()
            beforeOpen?.()
            void openQueueAt(results[0], false)
          }
        }}
      />
    </label>
  )
}

export function PlaylistViews({ view }: { view: QueueView }) {
  const practice = usePracticing()
  const options: { view: QueueView; label: string; tip: string }[] = practice
    ? [
        { view: 'lessons', label: t`Lessons`, tip: t`Songs ready to practise.` },
        {
          view: 'prepare',
          label: t`To prepare`,
          tip: t`Songs that can become lessons. Open one to try it or to prepare its hands.`,
        },
      ]
    : [
        {
          view: 'songs',
          label: t`Songs`,
          tip: t`Songs to listen to, or to practise as they are. Not lessons yet.`,
        },
        { view: 'lessons', label: t`Lessons`, tip: t`Songs ready to practise.` },
      ]
  const counts = {
    all: 0,
    songs: useShownQueue('songs').length,
    lessons: useShownQueue('lessons').length,
    prepare: useShownQueue('prepare').length,
  }
  return (
    <div role="group" className="playlist-views" aria-label={t`Show`}>
      {options.map((o) => {
        const on = o.view === view
        return (
          <Tooltip key={o.view} title={o.label} description={o.tip} placement="bottom">
            <button aria-pressed={on} onClick={() => setCurrentQueueView(o.view)}>
              {o.label}
              <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>{counts[o.view]}</span>
            </button>
          </Tooltip>
        )
      })}
    </div>
  )
}
