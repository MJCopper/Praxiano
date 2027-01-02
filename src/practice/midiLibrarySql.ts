import { arrangementSchema } from './arrangements'
import type { MusicalDocument } from './musicalDocument'
import { indexMidi } from '../utils/midiIndex'
import { fileHasLyrics, LYRICS_VERSION } from '../utils/lyricsCheck'
import { statement, type SqlStatement, type SqlRow, type SqlValue } from './historySql'

// Source bytes stay in midi_blobs. Playback is disposable and never a second library file.
// Increment when the canonical index or playback conversion changes. Older
// rows are rebuilt on demand, without touching history or the source bytes.
export const scoreVersion = 1
export const nativeMidiPath = /\.(midi?|kar)$/i
export const musicXmlPath = /\.(musicxml|xml|mxl)$/i
export const saveScoreSql = `INSERT OR REPLACE INTO score_playback
  (digest,format,version,content) VALUES (?,'midi',${scoreVersion},?)`

// Keep entries independent of the practice index so resetting progress is safe.
export const midiLibrarySchema = [
  ...arrangementSchema,
  "CREATE TABLE IF NOT EXISTS midi_bin_folders (path_key TEXT PRIMARY KEY, path TEXT NOT NULL, removed INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS midi_bin (path_key TEXT PRIMARY KEY, removed INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS midi_lessons (song_id INTEGER PRIMARY KEY REFERENCES songs(id) ON DELETE CASCADE, data TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS midi_revisions (song_id INTEGER REFERENCES songs(id) ON DELETE CASCADE, digest TEXT, retired INTEGER, checkpoint TEXT, metadata TEXT, PRIMARY KEY(song_id,digest))",
  'CREATE TABLE IF NOT EXISTS midi_blobs (digest TEXT PRIMARY KEY, content BLOB NOT NULL CHECK(typeof(content) = \'blob\'))',
  `CREATE TABLE IF NOT EXISTS score_playback (
    digest TEXT NOT NULL REFERENCES midi_blobs(digest) ON DELETE CASCADE,
    format TEXT NOT NULL, version INTEGER NOT NULL,
    content BLOB NOT NULL CHECK(typeof(content)='blob' AND length(content)>0),
    PRIMARY KEY(digest,format)
  )`,
  `CREATE TABLE IF NOT EXISTS score_documents (
    id INTEGER PRIMARY KEY, digest TEXT UNIQUE NOT NULL REFERENCES midi_blobs(digest) ON DELETE CASCADE,
    format TEXT NOT NULL, version INTEGER NOT NULL, title TEXT NOT NULL, composer TEXT NOT NULL,
    credits TEXT NOT NULL, playback_key TEXT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS score_title ON score_documents(title COLLATE NOCASE)',
  'CREATE INDEX IF NOT EXISTS score_composer ON score_documents(composer COLLATE NOCASE)',
  'CREATE INDEX IF NOT EXISTS score_identity ON score_documents(playback_key)',
  `CREATE TABLE IF NOT EXISTS score_parts (
    document INTEGER NOT NULL REFERENCES score_documents(id) ON DELETE CASCADE,
    part TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY(document,part)
  )`,
  `CREATE TABLE IF NOT EXISTS score_measures (
    document INTEGER NOT NULL REFERENCES score_documents(id) ON DELETE CASCADE,
    part TEXT NOT NULL, measure INTEGER NOT NULL, label TEXT NOT NULL, length REAL NOT NULL,
    PRIMARY KEY(document,part,measure)
  )`,
  `CREATE TABLE IF NOT EXISTS score_events (
    document INTEGER NOT NULL REFERENCES score_documents(id) ON DELETE CASCADE,
    part TEXT NOT NULL, measure INTEGER NOT NULL, position INTEGER NOT NULL, kind TEXT NOT NULL,
    onset REAL NOT NULL, duration REAL NOT NULL, voice TEXT, staff TEXT, pitch REAL,
    fingers TEXT, lyrics TEXT, harmony TEXT, markings TEXT, channel INTEGER, velocity INTEGER,
    PRIMARY KEY(document,part,measure,position)
  ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS midi_lyrics (
    digest TEXT PRIMARY KEY REFERENCES midi_blobs(digest) ON DELETE CASCADE,
    version INTEGER NOT NULL, present INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS midi_files (
    path_key TEXT PRIMARY KEY, path TEXT NOT NULL, digest TEXT NOT NULL REFERENCES midi_blobs(digest),
    size INTEGER NOT NULL, mtime INTEGER NOT NULL, fingerprint TEXT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS midi_files_digest ON midi_files(digest)',
  'CREATE TABLE IF NOT EXISTS midi_folders (path_key TEXT PRIMARY KEY, path TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS folder_identity (path_key TEXT PRIMARY KEY, uid TEXT NOT NULL UNIQUE)',
  'INSERT OR IGNORE INTO folder_identity SELECT path_key,lower(hex(randomblob(16))) FROM midi_folders WHERE path_key NOT IN (SELECT path_key FROM folder_identity)',
  'CREATE TABLE IF NOT EXISTS midi_library_state (id INTEGER PRIMARY KEY, root TEXT NOT NULL, imported INTEGER NOT NULL)',
].map(sql => statement(sql))

export function lyricsMetadata(digest: string, bytes: Uint8Array, writtenLyrics = false) {
  const lyrics = writtenLyrics || fileHasLyrics(bytes)
  return { lyrics, command: statement(
    'INSERT OR REPLACE INTO midi_lyrics(digest,version,present) VALUES (?,?,?)',
    digest, LYRICS_VERSION, Number(lyrics)) }
}

export const insertBlob = 'INSERT OR IGNORE INTO midi_blobs(digest, content) VALUES (?, ?)'
export const fileInfo = (key: string) => statement('SELECT path,digest,size,mtime,fingerprint,removed FROM midi_files LEFT JOIN midi_bin USING(path_key) WHERE path_key=?', key)
// Load lyric flags with the directory listing. A missing or outdated flag
// stays unknown so the idle scanner can backfill just those songs.
export const listMidi = () => statement(`SELECT midi_files.path,present,l.data AS metadata,a.work_key,p.title AS work_label,n.artist,n.title,a.arrangement,a.difficulty FROM midi_files
  LEFT JOIN songs USING(path_key)
  LEFT JOIN song_metadata n ON n.song_id=songs.id
  LEFT JOIN song_arrangements a ON a.song_id=songs.id
  LEFT JOIN midi_lessons l ON l.song_id=songs.id
  LEFT JOIN curriculum_pieces p ON p.group_key=a.work_key
  LEFT JOIN midi_lyrics ON midi_files.digest=midi_lyrics.digest AND version=${LYRICS_VERSION}
  WHERE path_key NOT IN (SELECT path_key FROM midi_bin) ORDER BY path_key`)
export function libraryEntry(row: { [key: string]: unknown }, basename: (path: string) => string) {
  const path = String(row.path)
  let meta: import('./songImport').Lesson | undefined
  if (row.metadata) {
    try { meta = JSON.parse(String(row.metadata)) } catch { /* Older, unreadable metadata */ }
  }
  const text = (s: unknown) => typeof s === 'string' ? s : ''
  const artist = text(row.artist) || text(meta?.artist)
  const title = text(row.title) || text(meta?.title)
  return { path, name: basename(path), artist, title,
    searchTerms: [artist,title,meta?.sourceArtist,meta?.arranger,...(Array.isArray(meta?.aliases) ? meta.aliases : [])]
      .map(text).filter(Boolean).join(' '),
    ...(meta ? {
      catalogueCategory: meta.workId ? text(meta.category) : undefined,
      arranger: text(meta.arranger), hasFingering: meta.hasFingering === true, hasChords: meta.hasChords === true,
    } : {}),
    ...(row.work_key ? { workKey: String(row.work_key), workTitle: text(meta?.workTitle) || String(row.work_label || ''),
      arrangement: String(row.arrangement || ''), difficulty: String(row.difficulty || '') } : {}),
    lyrics: meta?.hasLyrics === true ? true : row.present == null ? undefined : !!Number(row.present) }
}

export const putFile = (key: string, path: string, digest: string, size: number, mtime: number, fingerprint: string) =>
  statement('INSERT OR REPLACE INTO midi_files(path_key,path,digest,size,mtime,fingerprint) VALUES (?,?,?,?,?,?)',
    key, path, digest, size, mtime, fingerprint)
export const moveFile = (oldKey: string, key: string, path: string) =>
  statement('UPDATE midi_files SET path_key=?, path=? WHERE path_key=?', key, path, oldKey)
export const pruneBlob = (digest: string) => statement(
  'DELETE FROM midi_blobs WHERE digest=? AND NOT EXISTS (SELECT 1 FROM midi_files WHERE digest=?)', digest, digest)
export const folderId=(key:string)=>statement('INSERT OR IGNORE INTO folder_identity VALUES(?,lower(hex(randomblob(16))))',key)
export const addFolder = (key: string, path: string) => statement(
  'INSERT OR IGNORE INTO midi_folders(path_key,path) VALUES (?,?)', key, path)
export const supportedSong = /\.(mid|midi|kar|musicxml|xml|mxl|gp|gp3|gp4|gp5|gpx|cap)$/i

export const MIDI_STATS_BATCH = 128

// Keep each query below mobile bind limits. IN doesn't preserve input order
// or duplicates, so reconstruct the result using the caller's original paths.
export async function midiStats(
  paths: string[],
  keyOf: (path: string) => string,
  query: (command: SqlStatement) => SqlRow[] | Promise<SqlRow[]>,
) {
  const results: {path: string; size: number; mtime: number}[] = []
  for (let start = 0; start < paths.length; start += MIDI_STATS_BATCH) {
    const keys = paths.slice(start, start + MIDI_STATS_BATCH).map(keyOf)
    const rows = await query(statement(
      `SELECT path_key,size,mtime FROM midi_files WHERE path_key IN (${keys.map(() => '?').join(',')})`,
      ...keys))
    const byKey = new Map(rows.map(row => [row.path_key, row]))
    for (let i = 0; i < keys.length; i++) {
      const row = byKey.get(keys[i])
      if (row) results.push({ path: paths[start + i], size: Number(row.size), mtime: Number(row.mtime) })
    }
  }
  return results
}

// One index per source digest. Bind the digest once per batch, keeping note
// rows compact even on older Android devices with a 999-parameter limit.
export function writtenScoreWrites(digest: string, score: MusicalDocument, playbackKey: string): SqlStatement[] {
  const commands = [
    statement('DELETE FROM score_documents WHERE digest=?', digest),
    statement(`INSERT INTO score_documents(digest,format,version,title,composer,credits,playback_key)
      VALUES (?,?,?,?,?,?,?)`, digest, score.format, scoreVersion, score.title, score.composer, score.credits, playbackKey),
  ]
  function append(table: string, rows: SqlValue[][]) {
    if (!rows.length) return
    const width = rows[0].length
    const limit = Math.floor(998 / width)
    const tuple = '(' + Array(width).fill('?').join(',') + ')'
    for (let i = 0; i < rows.length; i += limit) {
      const group = rows.slice(i, i + limit)
      commands.push(statement(`INSERT INTO ${table} SELECT d.id, v.* FROM score_documents d
        CROSS JOIN (VALUES ${group.map(() => tuple).join(',')}) v WHERE d.digest=?`, ...group.flat(), digest))
    }
  }
  append('score_parts', score.parts.map(p => [p.id,p.name]))
  append('score_measures', score.measures.map(m => [m.part,m.index,m.label,m.length]))
  append('score_events', score.events.map(e => [e.part,e.measure,e.order,e.kind,e.onset,e.duration,
    e.voice,e.staff,e.pitch,e.fingers,e.lyrics,e.harmony,e.markings,e.channel ?? null,e.velocity ?? null]))
  return commands
}

export const sourceIndexJoin = `LEFT JOIN score_documents d ON d.digest=f.digest AND d.version=${scoreVersion}`
export const playbackLookup = `FROM score_playback p JOIN score_documents d USING(digest)
  WHERE p.digest=? AND p.format='midi' AND p.version=${scoreVersion} AND d.version=${scoreVersion}`

export function midiIndexWrites(digest: string, bytes: Uint8Array, key: string) {
  const doc = indexMidi(bytes)
  return doc ? writtenScoreWrites(digest, doc, key) : []
}
