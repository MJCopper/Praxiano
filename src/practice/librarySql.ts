import { SONG_KEYS, PART_KEYS, type LibraryPart } from '../utils/resetPrefs'
import { statement, insertIndexedSong, songPathKey, type SqlRow, type SqlStatement, type SqlValue } from './historySql'

// The previous storage version split library collections from other settings.
// Keep that distinction only when importing each legacy source.
const libraryKeys = new Set(SONG_KEYS.filter(key => key !== 'libraryFolder'))
export type LibraryPrefs = Record<string, unknown>
export const libraryPrefsFrom = (prefs: LibraryPrefs) =>
  Object.fromEntries(Object.entries(prefs).filter(([key]) => libraryKeys.has(key)))
export const startupPrefsFrom = (prefs: LibraryPrefs) =>
  Object.fromEntries(Object.entries(prefs).filter(([key]) => !libraryKeys.has(key)))

export const librarySchema = [
  'CREATE TABLE IF NOT EXISTS library_values (key TEXT PRIMARY KEY, data TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS hand_readings (key TEXT NOT NULL UNIQUE, reading TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS hand_scans (key TEXT NOT NULL UNIQUE)',
  'CREATE TABLE IF NOT EXISTS file_signatures (path_key TEXT PRIMARY KEY, size INTEGER NOT NULL, mtime INTEGER NOT NULL, fingerprint TEXT NOT NULL)',
].map(sql => statement(sql))

export function putLibraryPrefs(prefs: LibraryPrefs, importing = false): SqlStatement[] {
  return putPrefs(libraryPrefsFrom(prefs), importing)
}

export function putPrefs(prefs: LibraryPrefs, importing = false): SqlStatement[] {
  const sql = importing
    ? 'INSERT OR IGNORE INTO library_values(key, data) VALUES (?, ?)'
    : `INSERT OR REPLACE INTO library_values(key, data)
      SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM library_values WHERE key = ?1 AND data = ?2)`
  return Object.entries(prefs).flatMap(([key, value]) => value === undefined
    ? importing ? [] : [statement('DELETE FROM library_values WHERE key = ?', key)]
    : [statement(sql, key, JSON.stringify(value))])
}
export function prefKeys(input: unknown): string[] | undefined {
  // No list means the complete snapshot. Keep selections bounded across IPC.
  return Array.isArray(input)
    ? [...new Set(input.filter((key): key is string => typeof key === 'string').slice(0, 64))]
    : undefined
}

export function readLibraryPrefs(keys?: readonly string[]): SqlStatement {
  if (!keys) return statement('SELECT key, data FROM library_values')
  if (!keys.length) return statement('SELECT key, data FROM library_values WHERE 0')
  return statement(`SELECT key, data FROM library_values WHERE key IN (${keys.map(() => '?').join(', ')})`, ...keys)
}

export function deleteOtherPrefs(keep: string[]): SqlStatement {
  return keep.length
    ? statement(`DELETE FROM library_values WHERE key NOT IN (${keep.map(() => '?').join(', ')})`, ...keep)
    : statement('DELETE FROM library_values')
}
export const unpackLibraryPrefs = (rows: SqlRow[]): LibraryPrefs =>
  Object.fromEntries(rows.map(row => [String(row.key), JSON.parse(String(row.data))]))

export interface FileEvent { type: string; timestamp: number; summary: string }
export function fileEventWrites(path: string, events: readonly FileEvent[], options: { key?: string; limit?: number } = {}): SqlStatement[] {
  const { key = songPathKey(path), limit } = options
  const entries = events.filter(event => event && typeof event.type === 'string' && typeof event.summary === 'string' && Number.isFinite(event.timestamp))
  if (!entries.length) return []
  const changes = [insertIndexedSong(path, key)]
  for (const event of entries) changes.push(statement(`INSERT INTO file_events(song_id, type, timestamp, summary)
    SELECT id, ?, ?, ? FROM songs WHERE path_key = ?`, event.type, event.timestamp, event.summary, key))
  if (limit !== undefined) changes.push(statement(`DELETE FROM file_events
    WHERE song_id = (SELECT id FROM songs WHERE path_key = ?)
    AND id <= (SELECT id FROM file_events WHERE song_id = (SELECT id FROM songs WHERE path_key = ?)
      ORDER BY id DESC LIMIT 1 OFFSET ?)`, key, key, limit))
  return changes
}
export const readFileEvents = (key: string) => statement(`SELECT type, timestamp, summary FROM file_events
  JOIN songs ON songs.id = file_events.song_id WHERE songs.path_key = ? ORDER BY file_events.id`, key)
export const unpackFileEvents = (rows: SqlRow[]): FileEvent[] =>
  rows.map(row => ({ type: String(row.type), timestamp: Number(row.timestamp), summary: String(row.summary) }))

// Older Android databases accept at most 999 bound values per statement.
function insertRows(sql: string, rows: SqlValue[][], width: number): SqlStatement[] {
  const commands: SqlStatement[] = []
  const limit = Math.floor(999 / width)
  const tuple = `(${Array<string>(width).fill('?').join(', ')})`
  for (let i = 0; i < rows.length; i += limit) {
    const chunk = rows.slice(i, i + limit)
    commands.push(statement(`${sql} VALUES ${chunk.map(() => tuple).join(', ')}`, ...chunk.flat()))
  }
  return commands
}

export interface HandCache { readings: [string, string][]; done: string[] }
export function putHandCache({ readings, done }: HandCache): SqlStatement[] {
  const validReadings = readings.filter(pair => Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string')
    .map(([key, reading]) => [key, reading])
  const validScans = done.filter(key => typeof key === 'string').map(key => [key])
  const commands = [
    ...insertRows('INSERT OR REPLACE INTO hand_readings(key, reading)', validReadings, 2),
    ...insertRows('INSERT OR REPLACE INTO hand_scans(key)', validScans, 1),
  ]
  if (validReadings.length) commands.push(statement(
    'DELETE FROM hand_readings WHERE rowid <= (SELECT rowid FROM hand_readings ORDER BY rowid DESC LIMIT 1 OFFSET 4000)'))
  if (validScans.length) commands.push(statement(
    'DELETE FROM hand_scans WHERE rowid <= (SELECT rowid FROM hand_scans ORDER BY rowid DESC LIMIT 1 OFFSET 20000)'))
  return commands
}
export const readHandReadings = () => statement('SELECT key, reading FROM hand_readings ORDER BY rowid')
export const readHandScans = () => statement('SELECT key FROM hand_scans ORDER BY rowid')
export const unpackHandReadings = (rows: SqlRow[]): HandCache['readings'] =>
  rows.map(row => [String(row.key), String(row.reading)])
export const unpackHandScans = (rows: SqlRow[]): string[] => rows.map(row => String(row.key))
export const readHandCache = () => statement(`SELECT key, reading FROM (
  SELECT key, reading, 0 AS kind, rowid AS slot FROM hand_readings
  UNION ALL SELECT key, NULL, 1, rowid FROM hand_scans
) ORDER BY kind, slot`)
export const unpackHandCache = (rows: SqlRow[]): HandCache => ({
  readings: unpackHandReadings(rows.filter(row => row.reading !== null)),
  done: unpackHandScans(rows.filter(row => row.reading === null)),
})
export const clearHandCache = () => [statement('DELETE FROM hand_readings'), statement('DELETE FROM hand_scans')]

export interface FileSignature { size: number; mtime: number; key: string }
export type FileSignatures = Record<string, FileSignature>
export const readFileSignatures = () => statement('SELECT path_key, size, mtime, fingerprint FROM file_signatures')
export const unpackFileSignatures = (rows: SqlRow[]): FileSignatures =>
  Object.fromEntries(rows.map(row => [String(row.path_key), { size: Number(row.size), mtime: Number(row.mtime), key: String(row.fingerprint) }]))
export function updateFileSignatures(before: FileSignatures, after: FileSignatures): SqlStatement[] {
  const changed: SqlValue[][] = []
  for (const [path, record] of Object.entries(after)) {
    if (!record || !Number.isFinite(record.size) || !Number.isFinite(record.mtime) || typeof record.key !== 'string') continue
    const old = before[path]
    if (old?.size === record.size && old.mtime === record.mtime && old.key === record.key) continue
    changed.push([path, record.size, record.mtime, record.key])
  }
  const commands = insertRows('INSERT OR REPLACE INTO file_signatures(path_key, size, mtime, fingerprint)', changed, 4)
  const removed = Object.keys(before).filter(path => !Object.hasOwn(after, path))
  for (let i = 0; i < removed.length; i += 999) {
    const chunk = removed.slice(i, i + 999)
    commands.push(statement(`DELETE FROM file_signatures WHERE path_key IN (${chunk.map(() => '?').join(', ')})`, ...chunk))
  }
  return commands
}

export function clearLibraryData(parts: LibraryPart[]): SqlStatement[] {
  const commands = parts.flatMap(part => PART_KEYS[part]
    .map(key => statement('DELETE FROM library_values WHERE key = ?', key)))
  if (parts.includes('folder')) commands.push(...clearHandCache(), statement('DELETE FROM file_signatures'))
  if (parts.includes('marks')) commands.push(statement('DELETE FROM file_events'))
  if (parts.includes('practice')) commands.push(
    statement('DELETE FROM training_attempts'),
    statement("DELETE FROM library_values WHERE key LIKE 'training.best.%' OR key = 'goals.dismissed'"),
    statement('DELETE FROM lesson_checkpoints'),
    statement('DELETE FROM sessions'),
    statement('UPDATE songs SET history = NULL, has_sessions = 0, updated_at = 0, fingerprint = NULL WHERE history IS NOT NULL'),
  )
  return commands
}

export interface LegacyLibrary {
  prefs?: LibraryPrefs
  logs?: [path: string, events: FileEvent[]][]
  handCache?: HandCache
  signatures?: FileSignatures
}
export function migrateLibrary(legacy: LegacyLibrary, exactPaths = false): SqlStatement[] {
  const commands = putLibraryPrefs(legacy.prefs ?? {}, true)
  for (const [path, events] of legacy.logs ?? []) {
    if (!Array.isArray(events)) continue
    for (const command of fileEventWrites(path, events, { key: exactPaths ? path : songPathKey(path) })) commands.push(command)
  }
  if (legacy.handCache) {
    for (const command of putHandCache(legacy.handCache)) commands.push(command)
  }
  for (const command of updateFileSignatures({}, legacy.signatures ?? {})) commands.push(command)
  return commands
}
