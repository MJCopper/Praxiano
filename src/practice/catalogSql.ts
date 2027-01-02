import { arrangementSchema } from './arrangements'
import { statement, songPathKey, insertIndexedSong, type SqlStatement, type SqlRow } from './historySql'
import { describe, fresh, addProgressTake, progressReader, type Entry, type Rules, type Item, defaults } from './curriculum'
import type { TakeRecord } from './take'

export const catalogSchema = [
  "CREATE TABLE IF NOT EXISTS midi_lessons (song_id INTEGER PRIMARY KEY REFERENCES songs(id) ON DELETE CASCADE, data TEXT NOT NULL)",
  ...arrangementSchema,
  'CREATE INDEX IF NOT EXISTS curriculum_category ON curriculum_pieces(category,title)',
  'CREATE TABLE IF NOT EXISTS curriculum_versions (song_id INTEGER PRIMARY KEY REFERENCES songs(id) ON DELETE CASCADE, group_key TEXT NOT NULL REFERENCES curriculum_pieces(group_key), grade INTEGER NOT NULL, stamp TEXT NOT NULL, revision TEXT, since INTEGER NOT NULL, data TEXT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS curriculum_grade ON curriculum_versions(group_key,grade)',
  'CREATE INDEX IF NOT EXISTS curriculum_stamp ON curriculum_versions(stamp)',
  'CREATE INDEX IF NOT EXISTS curriculum_history ON takes(song_id,ended_at)',
].map((sql) => statement(sql))
export type Request = { paths: string[]; write?: Entry[]; rules?: Rules }
export type Result = Item[]
export function migrateCatalogue(values: Record<string, unknown>, exact: boolean) {
  const reach = values['lessons.reach.v1'] as Record<string, unknown> | undefined
  const links = values['lessons.links'] as Record<string, string> | undefined
  const writes: SqlStatement[] = []
  for (const path of new Set([...Object.keys(reach ?? {}), ...Object.keys(links ?? {})])) {
    const linked = links?.[path]
    const group = linked && links?.[linked] === path ? JSON.stringify([path, linked].sort()) : undefined
    const p = describe({ path, stamp: '', edit: { group } })
    const id = exact ? path : songPathKey(path)
    writes.push(
      insertIndexedSong(path, id),
      statement(
        'INSERT OR IGNORE INTO curriculum_pieces(group_key,category,title) VALUES(?,?,?)',
        p.group,
        p.category,
        p.title,
      ),
      statement(
        "INSERT OR IGNORE INTO curriculum_versions(song_id,group_key,grade,stamp,since,data) SELECT id,?,?,'',0,? FROM songs WHERE path_key=?",
        p.group,
        p.level,
        JSON.stringify({ legacyReach: reach?.[path] }),
        id,
      ),
    )
  }
  return writes
}
export async function catalogue(
  req: Request,
  exact: boolean,
  query: (s: SqlStatement) => SqlRow[] | Promise<SqlRow[]>,
  batch: (s: SqlStatement[]) => unknown,
) {
  if (
    !Array.isArray(req.paths) ||
    req.paths.length > 200 ||
    req.paths.some((p) => typeof p !== 'string') ||
    (req.write?.length ?? 0) > 200
  )
    throw Error('Invalid catalogue batch')
  const key = (path: string) => (exact ? path : songPathKey(path))
  const writes: SqlStatement[] = []
  for (const row of req.write ?? []) {
    if (typeof row.path !== 'string' || !row.path || typeof row.stamp !== 'string') throw Error('Invalid entry')
    const p = describe(row)
    writes.push(
      insertIndexedSong(row.path, key(row.path)),
      statement(
        'INSERT OR IGNORE INTO curriculum_pieces(group_key,category,title) VALUES(?,?,?)',
        p.group,
        p.category,
        p.title,
      ),
      statement(
        `INSERT OR REPLACE INTO curriculum_versions(song_id,group_key,grade,stamp,revision,since,data)
    SELECT s.id,?,?,?,coalesce(?,v.revision),CASE WHEN v.revision IS NOT NULL AND v.revision<>? THEN ? ELSE coalesce(v.since,0) END,?
    FROM songs s LEFT JOIN curriculum_versions v ON s.id=v.song_id WHERE s.path_key=?`,
        p.group,
        p.level,
        row.stamp,
        row.analysis?.revision ?? null,
        row.analysis?.revision ?? null,
        Date.now(),
        JSON.stringify({ analysis: row.analysis, error: row.error, edit: row.edit }),
        key(row.path),
      ),
    )
  }
  if (writes.length) await batch(writes)
  if (!req.paths.length) return []
  const keys = req.paths.map(key)
  const marks = keys.map(() => '?').join(',')
  const entries = await query(
    statement(
      `SELECT s.id,s.path,v.stamp,v.since,v.data,l.data AS metadata,a.work_key,a.difficulty FROM songs s LEFT JOIN song_arrangements a ON a.song_id=s.id JOIN curriculum_versions v ON s.id=v.song_id LEFT JOIN midi_lessons l ON s.id=l.song_id WHERE s.path_key IN (${marks})`,
      ...keys,
    ),
  )
  if (!entries.length) return []
  const items: Item[] = entries.map((row) => {
    const p = describe({
      ...JSON.parse(String(row.data)),
      ...(row.metadata ? {metadata: JSON.parse(String(row.metadata))}: {}),
      path: row.path,
      stamp: row.stamp,
      since: row.since,
      id: row.id,
    })
    if (row.work_key && !p.edit?.group) p.group = String(row.work_key)
    return { ...p, progress: fresh() }
  })
  const byId = new Map(items.map(item => [Number(item.id), item]))
  const ids = Array.from(byId.keys())
  const slots = ids.map(() => '?').join(',')
  let current: Item | undefined
  let reader: ReturnType<typeof progressReader> | undefined
  let last: SqlRow | undefined
  for (;;) {
    const rows: SqlRow[] = await query(statement(
      `SELECT t.song_id,t.ended_at,t.session_position,t.position,t.data
       FROM takes t JOIN curriculum_versions v ON v.song_id=t.song_id
       WHERE t.song_id IN (${slots}) AND t.ended_at>=v.since
       ${last ? 'AND (t.song_id,t.ended_at,t.session_position,t.position) > (?,?,?,?)' : ''}
       ORDER BY t.song_id,t.ended_at,t.session_position,t.position LIMIT 250`,
      ...ids,
      ...(last ? [last.song_id, last.ended_at, last.session_position, last.position] : []),
    ))
    for (const row of rows) {
      const item = byId.get(Number(row.song_id))
      if (!item) continue
      if (!reader || current !== item) {
        if (current && reader) current.progress = reader.finish()
        current = item
        reader = progressReader(item.analysis?.hands ?? 4, req.rules ?? defaults)
      }
      let take: TakeRecord
      try { take = JSON.parse(String(row.data)) } catch { continue }
      reader.add(take)
    }
    if (rows.length < 250) break
    last = rows[rows.length - 1]
  }
  if (current && reader) current.progress = reader.finish()
  return items
}

// Read the entire selected calendar year, independently of Dashboard's paging.
// Use bounded pages and omit the replay stream. Android's SQLite may lack JSON1.
export async function courseYear(
  year: number,
  query: (s: SqlStatement) => SqlRow[] | Promise<SqlRow[]>,
  rules: Rules = defaults,
) {
  if (!Number.isInteger(year) || year < 1970 || year > 9998) throw Error('Invalid year')
  const start = new Date(year, 0, 1).getTime(),
    end = new Date(year + 1, 0, 1).getTime()
  const days = new Set<string>(),
    songs = new Set<number>(),
    pieces = new Set<string>(),
    blocks = new Set<string>()
  const skills = new Map<string, boolean[]>()
  let seconds = 0,
    attempts = 0,
    mastered = 0,
    review = 0,
    prior = -1,
    hand = 4,
    group = '',
    summary = fresh()
  function flush() {
    const p = summary
    if (p.passes >= rules.passes) {
      mastered++
      pieces.add(group)
      if (p.due <= Math.min(Date.now(), end - 1)) review++
    }
    summary = fresh()
  }
  // Seek past the full sort key. Multiple takes can finish at the same
  // millisecond, and a song can span several pages.
  let lastTake: SqlRow | undefined
  for (;;) {
    const rows: SqlRow[] = await query(
      statement(
        `SELECT t.song_id,t.ended_at,t.session_position,t.position,t.data,coalesce(a.work_key,v.group_key) AS group_key,v.data AS info,v.since
         FROM takes t INDEXED BY curriculum_history LEFT JOIN curriculum_versions v ON v.song_id=t.song_id LEFT JOIN song_arrangements a ON a.song_id=t.song_id
         WHERE t.ended_at>=? AND t.ended_at<?
         ${lastTake ? 'AND (t.song_id,t.ended_at,t.session_position,t.position) > (?,?,?,?)' : ''}
         ORDER BY t.song_id,t.ended_at,t.session_position,t.position LIMIT 250`,
        start, end,
        ...(lastTake ? [lastTake.song_id, lastTake.ended_at, lastTake.session_position, lastTake.position] : []),
      ),
    )
    for (const row of rows) {
      try {
        const k: TakeRecord = JSON.parse(String(row.data))
        if (k.trial) continue
        const id = Number(row.song_id)
        if (prior !== id) {
          flush()
          prior = id
          group = String(row.group_key ?? id)
          hand = row.info ? (JSON.parse(String(row.info)).analysis?.hands ?? 4) : 4
        }
        if (k.at >= Number(row.since ?? 0)) addProgressTake(summary, k, hand, rules)
        songs.add(id)
        days.add(new Date(k.at).toDateString())
        seconds += k.realSec || 0
        if (k.blockId) blocks.add(k.blockId)
      } catch {}
    }
    if (rows.length < 250) break
    lastTake = rows[rows.length - 1]
  }
  flush()
  let lastAttempt: SqlRow | undefined
  for (;;) {
    const rows: SqlRow[] = await query(
      statement(
        `SELECT at,id,data FROM training_attempts WHERE at>=? AND at<?
         ${lastAttempt ? 'AND (at,id) > (?,?)' : ''}
         ORDER BY at,id LIMIT 500`,
        lastAttempt?.at ?? start, end,
        ...(lastAttempt ? [lastAttempt.at, lastAttempt.id] : []),
      ),
    )
    for (const row of rows) {
      try {
        const a = JSON.parse(String(row.data))
        attempts++
        days.add(new Date(a.at).toDateString())
        if (a.blockId) blocks.add(a.blockId)
        if (!skills.has(a.exercise)) skills.set(a.exercise, [])
        const recent = skills.get(a.exercise)!
        recent.push(a.clean === true)
        if (recent.length > 10) recent.shift()
      } catch {}
    }
    if (rows.length < 500) break
    lastAttempt = rows[rows.length - 1]
  }
  const improving = [...skills]
    .filter(([, a]) => a.length === 10 && a.slice(5).filter(Boolean).length > a.slice(0, 5).filter(Boolean).length)
    .map(([name]) => name)
  const first = await query(
    statement(
      'SELECT min(first_at) AS first_at FROM (SELECT min(ended_at) AS first_at FROM takes UNION ALL SELECT min(at) FROM training_attempts)',
    ),
  )
  return {
    first: new Date(Number(first[0]?.first_at || Date.now())).getFullYear(),
    minutes: Math.round(seconds / 60),
    days: days.size,
    songs: songs.size,
    attempts,
    mastered,
    pieces: pieces.size,
    review,
    improving,
    blocks: blocks.size,
  }
}
export type YearData = Awaited<ReturnType<typeof courseYear>>
