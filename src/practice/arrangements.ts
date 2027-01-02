import { statement, type SqlRow } from './historySql'
import type { Lesson } from './songImport'

// The curriculum analysis can be discarded. Work membership survives it,
// and each song_id still owns its own history, revisions and source.
export const arrangementSchema = [
  'CREATE TABLE IF NOT EXISTS curriculum_pieces (group_key TEXT PRIMARY KEY, category TEXT NOT NULL, title TEXT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS song_arrangements (
    song_id INTEGER PRIMARY KEY REFERENCES songs(id) ON DELETE CASCADE,
    work_key TEXT NOT NULL REFERENCES curriculum_pieces(group_key),
    difficulty TEXT, arrangement TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS arrangements_by_work ON song_arrangements(work_key,difficulty)',
]
export const difficulties = ['Simple','Very Easy','Beginner','Easy','Intermediate','Medium','Advanced','Hard']
const clean = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()
export function workKey(m: Lesson) {
  if (m.workId) return m.workId
  const title = clean(m.title || ''), artist = clean(m.artist || '')
  // Don't conflate unlabelled exports such as file.mid across unrelated folders.
  if (!title || (!artist && /^(file|score|untitled|song|track)$/.test(title))) return 'source:' + m.digest
  return 'work:' + JSON.stringify([artist,title])
}

export function arrangementWrites(key: string, m: Lesson) {
  const work = workKey(m)
  const label = m.workTitle || [m.artist,m.title].filter(Boolean).join(' - ')
  return [
    statement('INSERT OR IGNORE INTO curriculum_pieces(group_key,category,title) VALUES (?,?,?)',
      work, m.category || '', label),
    statement(`INSERT OR REPLACE INTO song_arrangements(song_id,work_key,difficulty,arrangement)
      SELECT s.id,?,?,? FROM songs s JOIN midi_files f USING(path_key) WHERE s.path_key=? AND f.digest=?`,
      work, m.difficulty?.trim() || null, m.arrangement || null, key, m.digest),
  ]
}

export const missingArrangements = statement(`SELECT s.path_key,f.path,f.digest,l.data,d.title,d.composer
  FROM midi_files f JOIN songs s USING(path_key)
  LEFT JOIN midi_lessons l ON l.song_id=s.id LEFT JOIN score_documents d ON d.digest=f.digest
  LEFT JOIN song_arrangements a ON a.song_id=s.id WHERE a.song_id IS NULL LIMIT 200`)

export function backfillArrangements(rows: SqlRow[], describe: (path:string,digest:string,id:string)=>Lesson) {
  return rows.flatMap(row => {
    const m = describe(String(row.path), String(row.digest), '')
    if (row.title) m.title = String(row.title)
    if (row.composer) m.artist = String(row.composer)
    if (row.data) {
      try {
        const saved = JSON.parse(String(row.data))
        for (const field of ['artist','title','difficulty','workId','workTitle','arrangement','category'] as const) {
          if (typeof saved?.[field] === 'string') m[field] = saved[field]
        }
      } catch { /* Keep filename and score metadata for malformed legacy records. */ }
    }
    m.digest = String(row.digest)
    return arrangementWrites(String(row.path_key),m)
  })
}
