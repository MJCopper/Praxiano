import { fileHasLyrics, LYRICS_VERSION } from '../utils/lyricsCheck'
import { statement, type SqlStatement, type SqlRow } from './historySql'

// File paths are logical library names. Only the content table holds bytes.
// Keep entries independent of the practice index so resetting progress is safe.
export const midiLibrarySchema = [
  "CREATE TABLE IF NOT EXISTS midi_bin_folders (path_key TEXT PRIMARY KEY, path TEXT NOT NULL, removed INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS midi_bin (path_key TEXT PRIMARY KEY, removed INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS midi_lessons (song_id INTEGER PRIMARY KEY REFERENCES songs(id) ON DELETE CASCADE, data TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS midi_revisions (song_id INTEGER REFERENCES songs(id) ON DELETE CASCADE, digest TEXT, retired INTEGER, checkpoint TEXT, metadata TEXT, PRIMARY KEY(song_id,digest))",
  'CREATE TABLE IF NOT EXISTS midi_blobs (digest TEXT PRIMARY KEY, content BLOB NOT NULL CHECK(typeof(content) = \'blob\'))',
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
  'CREATE TABLE IF NOT EXISTS midi_library_state (id INTEGER PRIMARY KEY, root TEXT NOT NULL, imported INTEGER NOT NULL)',
].map(sql => statement(sql))

export function lyricsMetadata(digest: string, bytes: Uint8Array) {
  const lyrics = fileHasLyrics(bytes)
  return { lyrics, command: statement(
    'INSERT OR REPLACE INTO midi_lyrics(digest,version,present) VALUES (?,?,?)',
    digest, LYRICS_VERSION, Number(lyrics)) }
}

export const insertBlob = 'INSERT OR IGNORE INTO midi_blobs(digest, content) VALUES (?, ?)'
export const fileInfo = (key: string) => statement('SELECT path,digest,size,mtime,fingerprint,removed FROM midi_files LEFT JOIN midi_bin USING(path_key) WHERE path_key=?', key)
// Load lyric flags with the directory listing. A missing or outdated flag
// stays unknown so the idle scanner can backfill just those songs.
export const listMidi = () => statement(`SELECT path,present FROM midi_files
  LEFT JOIN midi_lyrics ON midi_files.digest=midi_lyrics.digest AND version=${LYRICS_VERSION}
  WHERE path_key NOT IN (SELECT path_key FROM midi_bin) ORDER BY path_key`)
export function libraryEntry(row: { [key: string]: unknown }, basename: (path: string) => string) {
  const path = String(row.path)
  return { path, name: basename(path), lyrics: row.present == null ? undefined : !!Number(row.present) }
}

export const putFile = (key: string, path: string, digest: string, size: number, mtime: number, fingerprint: string) =>
  statement('INSERT OR REPLACE INTO midi_files(path_key,path,digest,size,mtime,fingerprint) VALUES (?,?,?,?,?,?)',
    key, path, digest, size, mtime, fingerprint)
export const moveFile = (oldKey: string, key: string, path: string) =>
  statement('UPDATE midi_files SET path_key=?, path=? WHERE path_key=?', key, path, oldKey)
export const pruneBlob = (digest: string) => statement(
  'DELETE FROM midi_blobs WHERE digest=? AND NOT EXISTS (SELECT 1 FROM midi_files WHERE digest=?)', digest, digest)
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
