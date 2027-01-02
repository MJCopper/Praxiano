import { useCourse } from '../../store/curriculum'
import { useLayoutEffect, useRef } from 'react'
import { Info, ListPlus, Star, X } from 'lucide-react'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import type { LibraryFile } from '../../types'
import { songDetails } from '../Workspace/navigation'
import { difficulties } from '../../practice/arrangements'

export function ArrangementPicker({ files, close, choose }: {
  files: LibraryFile[]
  close: () => void
  choose: (file: LibraryFile) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const items = useCourse(s => s.items)
  const root = useStore(s => s.libraryFolder)
  const favourites = useStore(s => s.libraryFavourites)
  const queue = useStore(s => s.queue.paths)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  const rank = (f: LibraryFile) => {
    const i = difficulties.findIndex(d => d.toLowerCase() === f.difficulty?.toLowerCase())
    return i < 0 ? difficulties.length : i
  }
  return <dialog ref={dialog} className="library-version-picker" aria-modal="true" aria-labelledby="arrangement-title"
    onCancel={close} onClick={e => { if (e.target === e.currentTarget) close() }}>
    <div>
      <header><div><strong id="arrangement-title">{t`Choose arrangement`}</strong>
        <small>{files[0].workTitle || files[0].name}</small></div>
        <button aria-label={t`Cancel`} onClick={close}><X size={18}/></button></header>
      {[...files].sort((a,b) => rank(a)-rank(b) || a.path.localeCompare(b.path)).map(file => {
        const { path, difficulty, arrangement } = file
        const entry = items.find(i => i.path === path)
        const progress = entry?.progress
        const hands = entry?.analysis?.hands
        const handLabel = hands === 3 ? t`Two hands` : hands === 1 || hands === 2 ? t`Single hand` : ''
        const label = [difficulty, arrangement, file.arranger].filter(Boolean).join(' · ') || file.name
        const details = [
          /\.(mxl|xml|musicxml)$/i.test(path) ? 'MusicXML' : /\.(mid|midi|kar)$/i.test(path) ? 'MIDI' : '',
          handLabel !== arrangement && handLabel,
          file.hasFingering && t`Fingering`, file.lyrics && t`Lyrics`, file.hasChords && t`Chords`,
          progress?.count ? t`${progress.count} takes` : '',
        ].filter(Boolean).join(' · ')
        return <div key={path}>
          <button onClick={() => { close(); choose(file) }}>
            <strong>{label}</strong>
            {details && <small>{details}</small>}
            <small>{root && path.startsWith(root) ? path.slice(root.length).replace(/^[/\\]/,'') : path}</small>
          </button>
          <button aria-label={t`Song details`} onClick={() => { close(); songDetails(path) }}><Info size={17}/></button>
          <button aria-label={t`Add to practice queue`} disabled={queue.includes(path)}
            onClick={() => useStore.getState().queueAdd([path])}><ListPlus size={18}/></button>
          <button aria-label={t`Favourite`} aria-pressed={favourites.has(path)}
            onClick={() => useStore.getState().toggleFavourite(path)}><Star size={16}/></button>
        </div>
      })}
    </div>
  </dialog>
}
