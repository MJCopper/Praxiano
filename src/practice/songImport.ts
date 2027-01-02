import { parseMidi } from 'midi-file'
import { statement } from './historySql'

export type Policy = 'update' | 'both' | 'skip' | 'cancel'
export type Summary = { added: number; changed: number; unchanged: number; renamed: number; librarySize?: number; relocated?: number }
export type ChooseImport = (summary: Summary) => Promise<Policy>
export type Lesson = {
  id: string; category: string; artist: string; title: string; difficulty: string
  custom?: boolean; notes?: string; arrangement?: string;
  simple: boolean; revision: number; digest: string; pairedId?: string
  engine?: string; validation?: string; updated?: string
}
export function readManifest(text?: string) {
  const entries = new Map<string, Lesson>()
  if (!text) return entries
  const parsed = JSON.parse(text)
  if (parsed.version !== 1 || !Array.isArray(parsed.lessons)) throw Error('Invalid lesson manifest')
  const ids = new Set<string>()
  for (const { path, ...lesson } of parsed.lessons) {
    if (typeof path !== 'string' || entries.has(path) || typeof lesson.id !== 'string' ||
        !lesson.id || ids.has(lesson.id) || !Number.isSafeInteger(lesson.revision) || lesson.revision < 1 ||
        !/^[a-f0-9]{64}$/.test(lesson.digest)) throw Error('Invalid or duplicate lesson entry')
    ids.add(lesson.id)
    entries.set(path, lesson as Lesson)
  }
  return entries
}

// A user may edit a score without regenerating its manifest. Preserve identity,
// but never attribute an earlier verification result to different bytes.
export function manifestEntry(entry: Lesson | undefined, digest: string): Lesson | undefined {
  if (!entry || entry.digest === digest) return entry
  return { ...entry, digest, revision: entry.revision + 1, engine: 'unverified',
    validation: 'modified', updated: undefined }
}
export type Candidate = { path: string; digest: string; lesson?: Lesson }
export type Match = { from: string; digest: string; lesson?: Lesson }
export type Planned = Candidate & { match?: Match; source?: string }
export const normal = (path: string) => path.replace(/\\/g, '/').normalize('NFC').toLowerCase()
const suffix = / - (Easy|Medium|Hard|Simple)\.midi?$/i
export function describe(path: string, digest: string, id: string): Lesson {
  const parts = path.split(/[\\/]/)
  const file = parts.pop()!
  const difficulty = file.match(suffix)?.[1] ?? ''
  const names = file.replace(suffix, '').replace(/\.(midi?|kar|musicxml|xml|mxl)$/i, '').split(' - ')
  const artist = names.length > 1 ? names.shift()! : ''
  return { id, category: parts.pop() ?? '', artist, title: names.join(' - '), difficulty,
    simple: difficulty.toLowerCase() === 'simple', digest, revision: 1 }
}
export function family(path: string) {
  return normal(path).replace(/ - (easy|medium|hard)\.midi?$/, ' - full.mid')
}

// Prefer the stored location. Legacy collections can have a different root.
// Never merge Simple and two-hand versions or consume another exact destination.
export function planImports(files: Candidate[], library: Candidate[]) {
  const summary: Summary = { added: 0, changed: 0, unchanged: 0, renamed: 0 }
  function unique(rows: Candidate[], key: (f: Candidate) => string) {
    const map = new Map<string, Candidate | null>()
    for (const row of rows) {
      const k = key(row)
      if (k) map.set(k, map.has(k) ? null : row)
    }
    return map
  }
  const path = (f: Candidate) => normal(f.path)
  const group = (f: Candidate) => family(f.path)
  const id = (f: Candidate) => f.lesson?.id ?? ''
  const known = unique(library, path), groups = unique(library, group), ids = unique(library, id)
  const requested = unique(files, path), targets = unique(files, group), incomingIds = unique(files, id)
  const filename = (f: Candidate) => normal(f.path).split('/').pop()!
  const graded = (f: Candidate) => filename(f).replace(/ - (easy|medium|hard|lesson)\.midi?$/, ' - full.mid')
  const names = unique(library, filename), incomingNames = unique(files, filename)
  const grades = unique(library, graded), incomingGrades = unique(files, graded)
  const reserved = new Set<string>()
  summary.librarySize = library.length
  const plans: Planned[] = files.map(file => {
    const source = file.path
    let old = known.get(path(file))
    if (old === undefined) {
      const previous = incomingIds.get(id(file)) && ids.get(id(file))
      const candidate = previous ?? (targets.get(group(file)) && groups.get(group(file)))
      if (candidate && !requested.has(path(candidate)) &&
          (!id(candidate) || !id(file) || id(candidate) === id(file))) old = candidate
    }
    // Pre-manifest libraries may have been imported one category at a time,
    // flattened, or synced under a different parent. Keep their folder layout.
    if (old === undefined && (file.lesson || suffix.test(file.path))) {
      const exact = incomingNames.get(filename(file)) && names.get(filename(file))
      const candidate = exact ?? (incomingGrades.get(graded(file)) && grades.get(graded(file)))
      if (candidate && !requested.has(path(candidate)) && !reserved.has(path(candidate)) &&
          !(id(candidate) && incomingIds.has(id(candidate)))) old = candidate
    }
    if (old && !requested.has(path(old))) {
      const folder = old.path.slice(0, Math.max(old.path.lastIndexOf('/'), old.path.lastIndexOf('\\')) + 1)
      const destination = filename(file) === filename(old) ? old.path : folder + file.path.split(/[\\/]/).pop()!
      const target = normal(destination)
      if (target !== path(old) && target !== path(file) && (known.has(target) || requested.has(target))) {
        old = undefined
      } else {
        if (normal(destination) !== path(file)) summary.relocated = (summary.relocated ?? 0) + 1
        file = { ...file, path: destination }
      }
    }
    if (old) reserved.add(path(old))
    if (!old) summary.added++
    else if (old.path !== file.path) summary.renamed++
    else if (old.digest === file.digest) summary.unchanged++
    else summary.changed++
    return { ...file, source, match: old ? { from: old.path, digest: old.digest, lesson: old.lesson } : undefined }
  })
  return { plans, summary }
}

export function revision(file: Planned): Lesson | undefined {
  const { match, lesson, digest, path } = file
  const old = match?.lesson
  if (!lesson && !old && !suffix.test(path)) return
  if (!lesson && old && match?.from === path && digest === old.digest) return old
  const data = lesson ?? describe(path, digest, old?.id ?? crypto.randomUUID())
  if (data.digest !== digest || !data.id || !Number.isSafeInteger(data.revision) || data.revision < 1)
    throw Error('Invalid lesson metadata')
  const edits = old?.custom ? {custom:true, title:old.title, artist:old.artist, category:old.category,
    notes:old.notes, arrangement:old.arrangement, difficulty:old.difficulty, simple:old.simple} : {}
  return { ...data, ...edits, revision: Math.max(data.revision, (old?.revision ?? 0) + Number(old?.digest !== digest)) }
}

export const lessonWrite = (key: string, lesson: Lesson) => statement(
  'INSERT OR REPLACE INTO midi_lessons(song_id,data) SELECT id,? FROM songs WHERE path_key=?',
  JSON.stringify(lesson), key)

// Position-dependent progress cannot be applied blindly to a different score.
// Archive it alongside the old revision and leave the session and take rows intact.
export function retireRevision(key: string, digest: string, fingerprint: string) {
  return [
    statement(`INSERT OR REPLACE INTO midi_revisions(song_id,digest,retired,checkpoint,metadata)
      SELECT s.id,?,?,c.data,m.data FROM songs s LEFT JOIN lesson_checkpoints c ON s.id=c.song_id
      LEFT JOIN midi_lessons m ON m.song_id=s.id WHERE s.path_key=?`, digest, Date.now(), key),
    // Take data is a JSON object produced by planSongHistory. Prefix its source
    // digest once without requiring SQLite JSON extensions on older phones.
    statement(`UPDATE takes SET data = ? || substr(data,2)
      WHERE song_id=(SELECT id FROM songs WHERE path_key=?) AND substr(data,1,1)='{'
      AND length(data)>2 AND instr(data,'"revisionDigest":')=0`,
      '{"revisionDigest":' + JSON.stringify(digest) + ',', key),
    statement('DELETE FROM lesson_checkpoints WHERE song_id=(SELECT id FROM songs WHERE path_key=?)', key),
    statement('DELETE FROM midi_lessons WHERE song_id=(SELECT id FROM songs WHERE path_key=?)', key),
    statement('UPDATE songs SET fingerprint=? WHERE path_key=?', fingerprint, key),
  ]
}

export const importInventory = statement(`SELECT f.path,f.digest,m.data FROM midi_files f
  LEFT JOIN songs s USING(path_key) LEFT JOIN midi_lessons m ON s.id=m.song_id`)
export function asCandidate(row: Record<string, unknown>): Candidate {
  return { path: String(row.path), digest: String(row.digest), lesson: row.data ? JSON.parse(String(row.data)) : undefined }
}
export function summaryText(s: Summary) {
  return [s.added + ' new', s.changed + ' changed', s.renamed + ' renamed', s.unchanged + ' unchanged'].join(' · ') +
    (s.librarySize == null ? '' : '\nSongs in this library: ' + s.librarySize) +
    (s.relocated ? '\nMatched in existing folders: ' + s.relocated : '')
}

// Check the new score before retiring a working copy.
export function checkReplacement(path: string, bytes: Uint8Array) {
  if (!/\.(midi?|kar)$/i.test(path)) return
  const { header, tracks } = parseMidi(bytes)
  if (!tracks.length || tracks.length !== header.numTracks || tracks.some(t => !t.length))
    throw Error('Incomplete MIDI file')
}
