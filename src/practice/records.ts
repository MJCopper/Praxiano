import { migrateAgreements } from '../sync/agreement'
// The library owns unsent edits. The remote snapshot is replaceable, so it must
// never own them. Both use the same column definitions and lossless row codec.
import { sharedSchema, sharedWrites, readShared, recordQueries } from '../../server/shared'
import type { SqlStatement, SqlRow } from './historySql'
type Kind = 'song' | 'checkpoint' | 'attempt' | 'take' | 'session'
const owners: Record<Kind, string> = {
  song: 'SELECT data FROM midi_lessons UNION ALL SELECT metadata FROM midi_revisions',
  checkpoint: 'SELECT data FROM lesson_checkpoints UNION ALL SELECT checkpoint FROM midi_revisions',
  take: 'SELECT substr(data,1,39) AS data FROM takes',
  attempt: 'SELECT data FROM training_attempts',
  session: 'SELECT data FROM sessions',
}
const kinds = Object.keys(owners) as Kind[]
const tables = new Set(kinds.flatMap((kind) => recordQueries(kind, '').map((q) => q.table)))
const local = (sql: string) => sql.replaceAll('shared_', 'working_')
const q = (sql: string, ...args: SqlStatement['args']): SqlStatement => ({ sql, args })
export const recordSchema = sharedSchema
  .filter((sql) =>
    [...tables].some((t) => sql.includes('shared_' + t + '(') || sql.includes('shared_' + t + ' (')),
  )
  .map((sql) => q(local(sql)))
// The wire tables use (kind,id,position). Offline reads batch by unique id
// across kinds, so give those lookups an id-first index.
for (const table of new Set(
  kinds.flatMap((kind) =>
    recordQueries(kind, '')
      .slice(1)
      .map((r) => r.table),
  ),
))
  recordSchema.push(q('CREATE INDEX IF NOT EXISTS working_by_id_' + table + ' ON working_' + table + '(id)'))
const prefix = '@r:'
export function record(command: SqlStatement, kind: Kind, index: number): SqlStatement {
  return { ...command, record: { kind, index } }
}
function pack(kind: Kind, value: any) {
  switch (kind) {
    case 'song':
      return { path: value.originalFilename || 'record.mid', digest: value.digest, lesson: value }
    case 'take':
      return { take: value }
    case 'checkpoint':
      return { progress: value }
    case 'session':
      return {
        started: value.id,
        notes: value.notes,
        extra: Object.fromEntries(Object.entries(value).filter(([k]) => k !== 'id' && k !== 'notes')),
      }
    default:
      return value
  }
}
function unpack(kind: string, d: any) {
  switch (kind) {
    case 'song':
      return d.lesson
    case 'take':
      return d.take
    case 'checkpoint':
      return d.progress
    case 'session':
      return { id: d.started, notes: d.notes, ...d.extra }
    default:
      return d
  }
}
export function typedWrites(command: SqlStatement): SqlStatement[] {
  if (!command.record) return [command]
  const { kind, index } = command.record
  const args = command.args.slice()
  let value
  try {
    value = JSON.parse(String(args[index]))
  } catch (error) {
    if (command.sql.startsWith('UPDATE ') && command.sql.includes('WHERE rowid=?')) return []
    throw error
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [q(command.sql, ...args)]
  const id = prefix + crypto.randomUUID()
  args[index] = id
  const writes = sharedWrites({
    kind,
    id,
    version: 1,
    seq: 0,
    data: JSON.parse(JSON.stringify(pack(kind, value))),
  })
  const out = [q(command.sql, ...args)]
  for (const row of writes) {
    const table = /^INSERT OR REPLACE INTO shared_(\w+)/.exec(row.sql)?.[1]
    if (table && tables.has(table)) out.push(q(local(row.sql), ...row.args))
  }
  return out
}
type Query = (command: SqlStatement) => SqlRow[] | Promise<SqlRow[]>
// Batch each relation once per page, including on the native mobile bridge.
export function* hydrate(rows: SqlRow[]): Generator<SqlStatement, SqlRow[], SqlRow[]> {
  const refs = new Map<string, { row: SqlRow; key: string; digest: string }[]>()
  for (const row of rows)
    for (const key of ['data', 'metadata', 'progress', 'checkpoint']) {
      const val = row[key]
      if (typeof val !== 'string' || !/^@r:[\da-f-]{36}(?:$|:)/.test(val)) continue
      const id = val.slice(0, 39)
      if (!refs.has(id)) refs.set(id, [])
      refs.get(id)!.push({ row, key, digest: val.slice(40) })
    }
  const ids = [...refs.keys()]
  for (let i = 0; i < ids.length; i += 200) {
    const page = ids.slice(i, i + 200)
    const where = ' WHERE id IN (' + page.map(() => '?').join(',') + ')'
    const shapes = yield q('SELECT * FROM working_shapes' + where, ...page)
    if (shapes.length !== page.length) throw Error('Missing library record')
    const results: Record<string, SqlRow[]> = { shapes }
    for (const kind of new Set(shapes.map((r) => String(r.kind)))) {
      for (const { table } of recordQueries(kind, '')) {
        if (!results[table]) results[table] = yield q('SELECT * FROM working_' + table + where, ...page)
      }
    }
    const records = readShared(results)
    if (records.length !== page.length) throw Error('Incomplete library record')
    for (const event of records)
      for (const { row, key, digest } of refs.get(event.id)!) {
        const value = unpack(event.kind, event.data)
        row[key] = JSON.stringify(
          digest && !value.revisionDigest ? { revisionDigest: digest, ...value } : value,
        )
      }
  }
  return rows
}
export function hydrateSync(rows: SqlRow[], query: (q: SqlStatement) => SqlRow[]) {
  const it = hydrate(rows)
  let step = it.next()
  while (!step.done) step = it.next(query(step.value))
  return step.value
}
export async function hydrateMobile(rows: SqlRow[], query: Query) {
  const it = hydrate(rows)
  let step = it.next()
  while (!step.done) step = it.next(await query(step.value))
  return step.value
}
const sources: [string, string, Kind][] = [
  ['sessions', 'data', 'session'],
  ['takes', 'data', 'take'],
  ['lesson_checkpoints', 'data', 'checkpoint'],
  ['training_attempts', 'data', 'attempt'],
  ['midi_lessons', 'data', 'song'],
  ['midi_revisions', 'metadata', 'song'],
  ['midi_revisions', 'checkpoint', 'checkpoint'],
]
// Each batch owns the replacement and its reference in the same transaction.
// Already converted rows are skipped if the app exits during the upgrade.
export function* migrateRecords(): Generator<SqlStatement | SqlStatement[], void, SqlRow[]> {
  if (!(yield q("SELECT name FROM migrations WHERE name='typed-records-v1'")).length) {
    for (const [table, col, kind] of sources) {
      let cursor = 0
      for (;;) {
        const rows = yield q(
          'SELECT rowid AS n,' +
            col +
            ' AS payload FROM ' +
            table +
            ' WHERE rowid>? AND substr(' +
            col +
            ',1,1)=? ORDER BY rowid LIMIT 100',
          cursor,
          '{',
        )
        if (!rows.length) break
        yield rows.map((r) =>
          record(q('UPDATE ' + table + ' SET ' + col + '=? WHERE rowid=?', r.payload, r.n), kind, 0),
        )
        cursor = Number(rows.at(-1)!.n)
      }
    }
    yield [q("INSERT OR IGNORE INTO migrations VALUES('typed-records-v1')")]
  }
  if (!(yield q("SELECT name FROM migrations WHERE name='compact-take-index-v1'")).length) {
    const columns = yield q("SELECT sql FROM sqlite_master WHERE name='takes' AND type='table'")
    const finish = [q("INSERT OR IGNORE INTO migrations VALUES('compact-take-index-v1')")]
    // The mobile bridge deliberately excludes schema drops. Retire only
    // duplicates whose typed row was successfully converted.
    if (/\bhits\s+INTEGER/i.test(String(columns[0]?.sql)))
      finish.unshift(
        q(`UPDATE takes SET hand=NULL,mode=NULL,wait=NULL,speed=NULL,
        from_bar=NULL,to_bar=NULL,hits=NULL,misses=NULL,extras=NULL
        WHERE EXISTS(SELECT 1 FROM working_takes w WHERE w.id=substr(takes.data,1,39))`),
      )
    yield finish
  }
  yield* migrateAgreements()
  yield cleanRecords
}
// References may be shared by a copied history or archived score revision.
export const cleanRecords = kinds.flatMap((kind) =>
  recordQueries(kind, '').map(({ table }, i) =>
    q(
      'DELETE FROM working_' +
        table +
        ' WHERE ' +
        (i ? "kind='" + kind + "' AND " : '') +
        'id NOT IN (SELECT * FROM (' +
        owners[kind] +
        ') WHERE data IS NOT NULL)',
    ),
  ),
)

// Clean up within the transaction on destructive operations. Routine edits
// collect superseded references in batches to avoid scanning on each note.
export function recordWriter() {
  let pending = 0
  return (commands: SqlStatement[]) => {
    let purge = false
    for (const command of commands) {
      if (command.record) pending++
      if (/^DELETE FROM (songs|training_attempts|midi_files)\b/.test(command.sql)) purge = true
    }
    const writes = commands.flatMap(typedWrites)
    if (purge || pending >= 500) {
      pending = 0
      writes.push(...cleanRecords)
    }
    return writes
  }
}
