import type { CSSProperties } from 'react'
import { MicVocal } from 'lucide-react'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import { MarqueeText } from '../MarqueeText'

// ── A Library row's song name, with the amber lyrics mark when the song carries
// lyrics. The mark is pinned at the right end of
// the name's space, just before the star: a long name scrolls under it on hover
// while the mark stays put and always shows. It's drawn here, never part of the
// name, so renaming can't touch it. Also used by the practice queue's list. ────
export function LibrarySongName({ path, name, spanStyle }: { path: string; name: string; spanStyle: CSSProperties }) {
  return (
    <>
      <MarqueeText name={name} spanStyle={spanStyle} />
      <LyricsMark path={path} />
    </>
  )
}

export function LyricsMark({ path }: { path: string }) {
  const mark = useStore(s => s.lyricSongs.has(path))
  if (!mark) return null
  return (
    <span role="img" aria-label={t`Has lyrics`} data-hint={t`Has lyrics`} style={{ display: 'inline-flex', alignSelf: 'center', flexShrink: 0, marginLeft: 4, color: 'var(--text-amber)' }}>
      <MicVocal size={11} strokeWidth={1.75} />
    </span>
  )
}
