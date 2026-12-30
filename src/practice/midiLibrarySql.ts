import { statement } from './historySql'

// File paths are logical library names. Only the content table holds bytes.
// Keep entries independent of the practice index so resetting progress is safe.
export const midiLibrarySchema = [
  'CREATE TABLE IF NOT EXISTS midi_blobs (digest TEXT PRIMARY KEY, content BLOB NOT NULL CHECK(typeof(content) = \'blob\'))',
  `CREATE TABLE IF NOT EXISTS midi_files (
    path_key TEXT PRIMARY KEY, path TEXT NOT NULL, digest TEXT NOT NULL REFERENCES midi_blobs(digest),
    size INTEGER NOT NULL, mtime INTEGER NOT NULL, fingerprint TEXT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS midi_files_digest ON midi_files(digest)',
  'CREATE TABLE IF NOT EXISTS midi_folders (path_key TEXT PRIMARY KEY, path TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS midi_library_state (id INTEGER PRIMARY KEY, root TEXT NOT NULL, imported INTEGER NOT NULL)',
].map(sql => statement(sql))

export const insertBlob = 'INSERT OR IGNORE INTO midi_blobs(digest, content) VALUES (?, ?)'
export const fileInfo = (key: string) => statement('SELECT path,digest,size,mtime,fingerprint FROM midi_files WHERE path_key=?', key)
export const listMidi = () => statement('SELECT path FROM midi_files ORDER BY path_key')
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
