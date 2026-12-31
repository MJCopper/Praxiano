/** Shared SQLite schema and bound statements for the desktop and mobile stores. */
export type SqlValue = string | number | null
export interface SqlStatement { sql: string; args: SqlValue[] }
export type SqlRow = Record<string, SqlValue>
// Android and iOS validate literal command prefixes. Normalize only those
// keywords so SQL strings, comments and bound values retain their whitespace.
const commandPrefix = /^(?:SELECT|INSERT|UPDATE|DELETE|CREATE\s+(?:TABLE|INDEX)\s+IF\s+NOT\s+EXISTS)\s+/
export function statement(sql: string, ...args: SqlValue[]): SqlStatement {
  sql = sql.trimStart()
  if (!/^(?:SELECT|INSERT|UPDATE|DELETE) \S/.test(sql)) {
    sql = sql.replace(commandPrefix, prefix => prefix.replace(/\s+/g, ' '))
  }
  return { sql, args }
}

export const historySchema = [
  'CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY)',
  `CREATE TABLE IF NOT EXISTS songs (
    id INTEGER PRIMARY KEY, path_key TEXT NOT NULL UNIQUE, path TEXT NOT NULL,
    name TEXT NOT NULL, fingerprint TEXT, updated_at INTEGER NOT NULL DEFAULT 0,
    history TEXT, has_sessions INTEGER NOT NULL DEFAULT 0
  )`,
  'CREATE INDEX IF NOT EXISTS songs_fingerprint ON songs(fingerprint)',
  `CREATE TABLE IF NOT EXISTS sheet_settings (
    song_id INTEGER PRIMARY KEY REFERENCES songs(id) ON DELETE CASCADE, data TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS lesson_checkpoints (
    song_id INTEGER PRIMARY KEY REFERENCES songs(id) ON DELETE CASCADE,
    saved_at INTEGER NOT NULL, data TEXT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS checkpoint_date ON lesson_checkpoints(saved_at DESC)',
  `CREATE TABLE IF NOT EXISTS file_events (
    id INTEGER PRIMARY KEY, song_id INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
    type TEXT NOT NULL, timestamp INTEGER NOT NULL, summary TEXT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS file_events_song ON file_events(song_id, id)',
  `CREATE TABLE IF NOT EXISTS sessions (
    song_id INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, data TEXT NOT NULL, has_takes INTEGER NOT NULL,
    PRIMARY KEY(song_id, position)
  )`,
  `CREATE TABLE IF NOT EXISTS takes (
    song_id INTEGER NOT NULL, session_position INTEGER NOT NULL, position INTEGER NOT NULL,
    hand TEXT, mode TEXT, ended_at INTEGER, wait INTEGER, speed REAL,
    from_bar INTEGER, to_bar INTEGER, hits INTEGER, misses INTEGER, extras INTEGER,
    data TEXT NOT NULL, played TEXT,
    PRIMARY KEY(song_id, session_position, position),
    FOREIGN KEY(song_id, session_position) REFERENCES sessions(song_id, position) ON DELETE CASCADE
  )`,
  'CREATE TABLE IF NOT EXISTS training_attempts (id TEXT PRIMARY KEY, at INTEGER NOT NULL, exercise TEXT NOT NULL, data TEXT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS training_date ON training_attempts(at DESC)',
  'CREATE INDEX IF NOT EXISTS takes_date ON takes(ended_at DESC)',
  'CREATE INDEX IF NOT EXISTS takes_song_hand_date ON takes(song_id, hand, ended_at)',
].map(sql => statement(sql))

export const songPathKey = (path: string) => path.replace(/\\/g, '/').toLowerCase()
const fileName = (path: string) => path.split(/[\\/]/).at(-1) ?? path
const songId = '(SELECT id FROM songs WHERE path_key = ?)'
const json = (value: unknown): string => JSON.stringify(value) ?? 'null'
const numberOrNull = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

export const insertIndexedSong = (path: string, key: string) =>
  statement('INSERT OR IGNORE INTO songs(path_key, path, name) VALUES (?, ?, ?)', key, path, fileName(path))

type IndexedSong = { path: string; name: string }
export function indexSongs(songs: readonly IndexedSong[], exactPaths = false): SqlStatement[] {
  const commands: SqlStatement[] = []
  // Three arguments per song. Stay under older Android SQLite's 999-argument limit.
  for (let i = 0; i < songs.length; i += 250) {
    const chunk = songs.slice(i, i + 250)
    const values = chunk.map(() => '(?, ?, ?)').join(', ')
    const args = chunk.flatMap(({ path, name }) => [exactPaths ? path : songPathKey(path), path, name])
    // On Android the path is the exact key and includes the filename. There
    // is no existing path or name to update when that key already exists.
    commands.push(exactPaths
      ? statement(`INSERT OR IGNORE INTO songs(path_key, path, name) VALUES ${values}`, ...args)
      : statement(`INSERT INTO songs(path_key, path, name) VALUES ${values}
        ON CONFLICT(path_key) DO UPDATE SET path = excluded.path, name = excluded.name
        WHERE songs.path != excluded.path OR songs.name != excluded.name`, ...args))
  }
  return commands
}

type HistorySaveOptions = { time?: number; fingerprint?: string | null; key?: string; previous?: SqlRow[] }

export function saveSongHistory(path: string, data: unknown, options: HistorySaveOptions = {}): SqlStatement[] {
  return planSongHistory(path, data, options).commands
}

export function planSongHistory(path: string, data: unknown, options: HistorySaveOptions & { keepSnapshot?: boolean }) {
  const { time = Date.now(), fingerprint = null, key = songPathKey(path), previous = [], keepSnapshot } = options
  const commands: SqlStatement[] = []
  const root = object(data) ? data : null
  const sessions = Array.isArray(root?.sessions) ? root.sessions : []
  const splitRoot = Array.isArray(root?.sessions)
  const { sessions: _, ...rest } = root ?? {}
  const header = json(splitRoot ? rest : data)
  const next: SqlRow[] | undefined = keepSnapshot ? [{
    kind: 0, session_position: -1, take_position: -1, data: header, split: Number(splitRoot),
    played: null, fingerprint: fingerprint ?? previous[0]?.fingerprint ?? null,
  }] : undefined
  const priorSessions = new Map<number, { row: SqlRow; takes: Map<number, SqlRow>; lastTake: number }>()
  let lastSession = -1
  for (let i = 1; i < previous.length; i++) {
    const row = previous[i]
    const position = Number(row.session_position)
    if (row.kind === 1) {
      priorSessions.set(position, { row, takes: new Map(), lastTake: -1 })
      lastSession = position
    } else {
      const session = priorSessions.get(position)
      if (session) {
        session.lastTake = Number(row.take_position)
        session.takes.set(session.lastTake, row)
      }
    }
  }
  if (options.previous === undefined) commands.push(statement(`DELETE FROM sessions WHERE song_id = ${songId}`, key))
  else if (lastSession >= sessions.length) commands.push(statement(
    `DELETE FROM sessions WHERE song_id = ${songId} AND position >= ?`, key, sessions.length))

  sessions.forEach((session, position) => {
    const { takes, ...meta } = object(session) ? session : {}
    const split = Array.isArray(takes)
    const sessionData = json(split ? meta : session)
    const old = priorSessions.get(position)
    next?.push({ kind: 1, session_position: position, take_position: -1, data: sessionData,
      split: Number(split), played: null, fingerprint: null })
    if (!old) {
      commands.push(statement(`INSERT INTO sessions VALUES (${songId}, ?, ?, ?)`, key, position, sessionData, Number(split)))
    } else {
      if (old.row.data !== sessionData || old.row.split !== Number(split)) commands.push(statement(
        `UPDATE sessions SET data = ?, has_takes = ? WHERE song_id = ${songId} AND position = ?`,
        sessionData, Number(split), key, position))
      const length = split ? takes.length : 0
      if (old.lastTake >= length) commands.push(statement(
        `DELETE FROM takes WHERE song_id = ${songId} AND session_position = ? AND position >= ?`, key, position, length))
    }
    if (!split) return
    takes.forEach((take, slot) => {
      const { played, ...fields } = object(take) ? take : {}
      const takeData = json(object(take) ? fields : take)
      const playedData = played === undefined ? null : json(played)
      const oldTake = old?.takes.get(slot)
      next?.push({ kind: 2, session_position: position, take_position: slot, data: takeData,
        split: 0, played: playedData, fingerprint: null })
      if (oldTake?.data === takeData && oldTake.played === playedData) return
      const counts = object(fields.counts) ? fields.counts : {}
      commands.push(statement(`INSERT OR REPLACE INTO takes VALUES (${songId}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, key, position, slot,
        typeof fields.hand === 'string' ? fields.hand : null, typeof fields.way === 'string' ? fields.way : null,
        numberOrNull(fields.at), fields.way === 'wait' ? 1 : typeof fields.wait === 'boolean' ? Number(fields.wait) : null,
        numberOrNull(fields.speed), numberOrNull(fields.fromBar), numberOrNull(fields.toBar),
        numberOrNull(counts.hit), numberOrNull(counts.missed), numberOrNull(counts.extra),
        takeData, playedData))
    })
  })
  const oldHeader = previous[0]
  if (commands.length || oldHeader?.data !== header || oldHeader.split !== Number(splitRoot)
    || (fingerprint !== null && oldHeader.fingerprint !== fingerprint)) {
    commands.unshift(statement(
      'UPDATE songs SET history = ?, has_sessions = ?, updated_at = ?, fingerprint = COALESCE(?, fingerprint) WHERE path_key = ?',
      header, Number(splitRoot), time, fingerprint, key))
    if (!oldHeader) commands.unshift(insertIndexedSong(path, key))
  }
  return { commands, next }
}

// Each payload is returned once. The Android bridge would otherwise serialize
// the song header and session metadata again for every recorded take.
export const readSongHistory = (path: string, key = songPathKey(path), includeReplay = true) => statement(`
  SELECT 0 AS kind, -1 AS session_position, -1 AS take_position, history AS data, has_sessions AS split,
    NULL AS played, fingerprint
  FROM songs WHERE path_key = ? AND history IS NOT NULL
  UNION ALL
  SELECT 1, sessions.position, -1, sessions.data, sessions.has_takes, NULL, NULL
  FROM songs JOIN sessions ON sessions.song_id = songs.id WHERE songs.path_key = ? AND songs.history IS NOT NULL
  UNION ALL
  SELECT 2, takes.session_position, takes.position, takes.data, 0, ${includeReplay ? 'takes.played' : 'NULL'}, NULL
  FROM songs JOIN takes ON takes.song_id = songs.id WHERE songs.path_key = ? AND songs.history IS NOT NULL
  ORDER BY session_position, take_position`, key, key, key)

export function unpackHistory(rows: SqlRow[]): unknown | null {
  if (!rows.length) return null
  const root = JSON.parse(String(rows[0].data))
  if (!rows[0].split) return root
  const sessions: unknown[] = []
  let takes: unknown[] = []
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i]
    const data = JSON.parse(String(row.data))
    if (row.kind === 1) {
      takes = []
      sessions.push(row.split ? { ...data, takes } : data)
    } else {
      takes.push(row.played === null ? data : { ...data, played: JSON.parse(String(row.played)) })
    }
  }
  return { ...root, sessions }
}

/** Copy a variant's history without reading take payloads into JavaScript. */
export function copySongHistory(from: string, to: string, fingerprint: string | null, time = Date.now()): SqlStatement[] {
  const source = songPathKey(from)
  const target = songPathKey(to)
  if (source === target) return []
  return [
    insertIndexedSong(to, target),
    statement(`INSERT INTO sessions(song_id, position, data, has_takes)
      SELECT target.id, sessions.position, sessions.data, sessions.has_takes
      FROM songs source JOIN sessions ON sessions.song_id = source.id
      JOIN songs target ON target.path_key = ? AND target.history IS NULL
      WHERE source.path_key = ? AND source.history IS NOT NULL AND source.history != 'null'`, target, source),
    statement(`INSERT INTO takes
      SELECT target.id, takes.session_position, takes.position, takes.hand, takes.mode, takes.ended_at,
        takes.wait, takes.speed, takes.from_bar, takes.to_bar, takes.hits, takes.misses, takes.extras, takes.data, takes.played
      FROM songs source JOIN takes ON takes.song_id = source.id
      JOIN songs target ON target.path_key = ? AND target.history IS NULL
      WHERE source.path_key = ? AND source.history IS NOT NULL AND source.history != 'null'`, target, source),
    statement(`UPDATE songs SET (history, has_sessions) = (
        SELECT history, has_sessions FROM songs WHERE path_key = ?),
        updated_at = ?, fingerprint = COALESCE(?, fingerprint)
      WHERE path_key = ? AND history IS NULL
      AND EXISTS (SELECT 1 FROM songs WHERE path_key = ? AND history IS NOT NULL AND history != 'null')`,
      source, time, fingerprint, target, source),
  ]
}

export interface TimedCheckpoint { at: number; progress: unknown }
export function checkpointWrites(path: string, data: unknown, key = songPathKey(path), at = Date.now()) {
  return [
    insertIndexedSong(path, key),
    statement(`INSERT OR REPLACE INTO lesson_checkpoints(song_id, saved_at, data)
      SELECT ${songId}, ?, ? WHERE NOT EXISTS (SELECT 1 FROM lesson_checkpoints WHERE song_id = ${songId} AND saved_at > ?)`, key, at, json(data), key, at),
  ]
}

export function readCheckpoints(key?: string | string[]) {
  const query = 'SELECT songs.path, c.data FROM lesson_checkpoints c JOIN songs ON songs.id = c.song_id'
  if (Array.isArray(key)) {
    if (key.length > 400) throw new RangeError('Too many lesson paths')
    if (!key.length) return statement(query + ' WHERE 0')
    return statement(query + ' WHERE songs.path_key IN (' + key.map(() => '?').join(',') + ')', ...key)
  }
  return key === undefined ? statement(query + ' ORDER BY c.saved_at DESC LIMIT 20')
    : statement(query + ' WHERE songs.path_key = ?', key)
}

export function unpackCheckpoints(rows: SqlRow[]) {
  return rows.flatMap(row => {
    try {
      const progress = JSON.parse(String(row.data))
      return progress && typeof progress === 'object' ? [{ path: String(row.path), progress }] : []
    } catch {
      return []
    }
  })
}

export function forgetSongHistory(path: string, key = songPathKey(path)): SqlStatement[] {
  return [
    statement(`DELETE FROM sessions WHERE song_id = ${songId}`, key),
    statement(`DELETE FROM lesson_checkpoints WHERE song_id = ${songId}`, key),
    statement('UPDATE songs SET history = NULL, has_sessions = 0, updated_at = 0, fingerprint = NULL WHERE path_key = ?', key),
  ]
}

export function moveIndexedSong(from: string, to: string, oldKey = songPathKey(from), newKey = songPathKey(to)): SqlStatement[] {
  if (oldKey === newKey) return [statement('UPDATE songs SET path = ?, name = ? WHERE path_key = ?', to, fileName(to), oldKey)]
  // Listen and interrupted lessons can have a checkpoint before their first scored take.
  const placeholder = 'history IS NULL AND NOT EXISTS (SELECT 1 FROM lesson_checkpoints WHERE song_id = songs.id) AND NOT EXISTS (SELECT 1 FROM sheet_settings WHERE song_id = songs.id)'
  return [
    // If the destination is just an index row, keep the source ID and attach
    // any destination events before dropping that placeholder.
    statement(`UPDATE file_events SET song_id = ${songId}
      WHERE song_id = (SELECT id FROM songs WHERE path_key = ? AND ${placeholder})
      AND EXISTS (SELECT 1 FROM songs WHERE path_key = ?)`, oldKey, newKey, oldKey),
    statement(`DELETE FROM songs WHERE path_key = ? AND ${placeholder} AND EXISTS (SELECT 1 FROM songs WHERE path_key = ?)`, newKey, oldKey),
    statement('UPDATE OR IGNORE songs SET path_key = ?, path = ?, name = ? WHERE path_key = ?', newKey, to, fileName(to), oldKey),
    // A destination with progress of its own keeps its ID and practice history.
    statement(`UPDATE file_events SET song_id = ${songId} WHERE song_id = ${songId}
      AND EXISTS (SELECT 1 FROM songs WHERE path_key = ?)`, newKey, oldKey, newKey),
  ]
}

export interface TrainingAttempt {
  blockId?:string
  source?:{path:string;bar:number;revision:string;speed:number;errors:number;mode:string}
  octaves?:number;direction?:string
  reference?: number
  id: string
  at: number
  exercise: string
  seed: number
  low: number
  high: number
  length: number
  bpm: number
  seconds: number
  clean: boolean
  hand?: 'L'|'R'|'B'
  timing?: { errors:number[]; extra:number; targets:number; offset:number; attempt:number; done:boolean }
}

export function trainingWrite(attempt: TrainingAttempt) {
  if (typeof attempt.id !== 'string' || !Number.isSafeInteger(attempt.at) || typeof attempt.exercise !== 'string')
    throw new Error('Invalid training attempt')
  return statement('INSERT OR IGNORE INTO training_attempts VALUES (?, ?, ?, ?)',
    attempt.id, attempt.at, attempt.exercise, json(attempt))
}

// Read summary fields only. The replay stream lives in the separate played column.
export function dashboardQueries(page = 0) {
  const offset = Number.isSafeInteger(page) && page >= 0 ? page*500 : 0
  return [
    statement('SELECT songs.path, takes.data FROM takes JOIN songs ON songs.id = takes.song_id WHERE ended_at IS NOT NULL ORDER BY ended_at DESC, song_id DESC, session_position DESC, position DESC LIMIT 500 OFFSET ?', offset),
    statement('SELECT data FROM training_attempts ORDER BY at DESC, id DESC LIMIT 500 OFFSET ?', offset),
  ]
}

export function dashboardRows(takes: SqlRow[], attempts: SqlRow[]) {
  const parse = (row: SqlRow) => {
    try { return JSON.parse(String(row.data)) } catch { return null }
  }
  return {
    more: takes.length === 500 || attempts.length === 500,
    takes: takes.flatMap(row => {
      const k = parse(row)
      if (!k?.counts || !Number.isFinite(k.at)) return []
      const { bars, ...take } = k
      const opportunities = Array.isArray(bars) ? bars.filter(b => Array.isArray(b) && (b[1] || b[2] || b[3] || b[4])) : []
      return [{ path: String(row.path), take: { ...take, bars: opportunities } }]
    }),
    attempts: attempts.map(parse).filter(Boolean) as TrainingAttempt[],
  }
}

export const readSheet = (key:string) => statement(
  `SELECT data FROM sheet_settings WHERE song_id = ${songId}`,key)
export function sheetWrites(path:string,key:string,data:unknown) {
  return [insertIndexedSong(path,key),statement(
    `INSERT OR REPLACE INTO sheet_settings(song_id,data) VALUES (${songId},?)`,key,json(data))]
}
