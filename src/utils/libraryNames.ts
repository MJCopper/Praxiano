// ── How the Library shows a file: "Artist - Song", or "Song — Artist" ────────
// Display and sort order only: files on disk are never renamed. Artist and song
// use the stored fields when the label matches. Older filenames fall back to File
// info. Unlike that split this one keeps Praxiano's version suffix on screen, or
// two saved versions of a song would look identical, and keeps the extension of
// imported formats, as the Library always has (only .mid/.midi are hidden).
import { stripPraxianoSuffix } from './praxianoVersioning'

interface Parts { artist: string | null; song: string; tail: string }

function parts(fileName: string): Parts {
  const ext = /\.[a-z0-9]{1,8}$/i.exec(fileName)?.[0] ?? ''
  const stem = ext ? fileName.slice(0, -ext.length) : fileName
  const base = stripPraxianoSuffix(stem)
  const tail = stem.slice(base.length) + (/^\.(mid|midi)$/i.test(ext) ? '' : ext)
  const sep = base.indexOf(' - ')
  const artist = sep === -1 ? '' : base.slice(0, sep).trim()
  const song = sep === -1 ? '' : base.slice(sep + 3).trim()
  // one half missing: there is nothing to swap, the name stands as it is
  return artist && song ? { artist, song, tail } : { artist: null, song: base.trim(), tail }
}

type Credits = { artist?: string; title?: string }
function displayParts(label: string, file?: Credits): Parts {
  // A shared work heading may intentionally differ from this arrangement.
  if (file?.title && label === [file.artist, file.title].filter(Boolean).join(' - '))
    return { artist: file.artist || null, song: file.title, tail: '' }
  return parts(label)
}

/** The name a Library row shows */
export function libraryDisplayName(fileName: string, songFirst: boolean, file?: Credits): string {
  if (!songFirst) return fileName.replace(/\.(mid|midi)$/i, '')
  const { artist, song, tail } = displayParts(fileName, file)
  return artist ? `${song} — ${artist}${tail}` : `${song}${tail}`
}

const compare = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true }).compare

/** A copy sorted by song, then artist: a song's versions stay side by side */
export function sortBySong<T extends Credits & { name: string; workTitle?: string }>(files: T[]): T[] {
  if (files.length < 2) return files.slice()
  return files
    .map(f => ({ f, p: displayParts(f.workTitle || f.name, f) }))
    .sort((a, b) => compare(a.p.song, b.p.song)
      || compare(a.p.artist ?? '', b.p.artist ?? '')
      || compare(a.p.tail, b.p.tail))
    .map(x => x.f)
}
