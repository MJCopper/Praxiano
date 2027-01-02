export const sharedVersion = 5
const clean = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()
export function workKey(m: { workId?: string; title: string; artist: string; digest: string }) {
  if (m.workId) return m.workId
  const title = clean(m.title || ''),
    artist = clean(m.artist || '')
  // Don't conflate unlabelled exports such as file.mid across unrelated folders.
  if (!title || (!artist && /^(file|score|untitled|song|track)$/.test(title))) return 'source:' + m.digest
  return 'work:' + JSON.stringify([artist, title])
}

// Shared, queryable current state. The immutable event envelope remains available
// for retries, audit, and lossless transport across different client versions.
type Value = string | number | null
type Command = { sql: string; args: Value[] }
type EventRow = {
  kind: string
  id: string
  version: number
  seq: number
  deleted?: number
  at?: number
  device?: string
  data: any
}
type Fields = Record<string, string>
const fields = (type: string, names: string): Fields =>
  Object.fromEntries(names.split(' ').map((name) => [name, type]))
const text = (names: string) => fields('TEXT', names)
const integer = (names: string) => fields('INTEGER', names)
const real = (names: string) => fields('REAL', names)
const ref = text('song digest')
const progress = {
  ...text('hand outcome step revision lastTake'),
  ...integer('difficultRounds streak loop strict rounds ready'),
  ...real('speed start end cue'),
}
const tables: Record<string, Fields> = {
  purges: integer('deletedVersion deletedAt confirm'),
  sessions: integer('started notes'),
  folders: text('path'),
  retention: integer('days'),
  songs: {
    ...text(
      'path digest folder artist title category workId workTitle arrangement arranger difficulty format sourceId originalFilename sourceArtist pairedId engine validation updated notes lessonId',
    ),
    ...integer('simple revision custom hasFingering hasChords hasLyrics'),
  },
  takes: {
    ...ref,
    ...integer(
      'epoch session notes at level wait ramp bestStreak unstable assisted fromBar toBar waits delayedCues',
    ),
    ...text('blockId input way hand end revisionDigest recordedDigest'),
    ...real('speed from to realSec overTempo waitSec delayedCueSeconds'),
    ...integer('hit missed extra leftHit leftMissed leftExtra rightHit rightMissed rightExtra'),
    ...real('timingMean timingSpread'),
    ...integer('timingCount expected unreachable complete low high'),
    ...text('passageKind'),
    ...real('passageFrom passageTo'),
    ...integer('passageFromBar passageToBar'),
  },
  checkpoints: { ...ref, ...integer('epoch at'), ...progress },
  attempts: {
    ...text('exercise blockId direction hand'),
    ...integer('at seed low high length octaves clean'),
    ...real('reference bpm seconds timingExtra timingTargets timingOffset timingAttempt timingDone'),
  },
  marks: { ...ref, ...integer('favourite grade handCount'), ...text('pair handMode handVersion') },
  resets: { ...ref, ...integer('at confirm') },
  lessons: { ...ref, ...integer('grade') },
  tempos: { ...ref, ...real('bpm') },
}
const children: Record<string, Fields> = {
  attempt_sources: { ...text('path revision mode'), ...integer('bar errors'), ...real('speed') },
  take_flags: { ...text('syncId'), ...integer('trial') },
  aliases: text('alias'),
  tags: text('tag'),
  hands: { ...text('origin hand'), ...integer('note') },
  bars: { ...integer('bar hit missed extra waits'), ...real('waitSec') },
  timing_errors: real('error'),
  tempo_segments: real('start anchor period beatsPerBar den ratio barShift'),
  tempo_pattern: { ...integer('segment'), ...real('beats') },
  tempo_grid: { ...integer('segment'), ...text('gridKind'), ...real('time bpm num den') },
  lesson_steps: text('step status'),
  rules: real('start target threshold increase rounds failures decrease floor'),
  take_progress: progress,
}
const kinds: Record<string, string> = {
  purge: 'purges',
  session: 'sessions',
  folder: 'folders',
  retention: 'retention',
  song: 'songs',
  take: 'takes',
  checkpoint: 'checkpoints',
  attempt: 'attempts',
  marks: 'marks',
  reset: 'resets',
  lesson: 'lessons',
  tempo: 'tempos',
}
const nested: Record<string, string[]> = {
  song: ['aliases'],
  marks: ['tags', 'hands', 'tempo_segments', 'tempo_pattern', 'tempo_grid'],
  take: ['take_flags', 'bars', 'rules', 'take_progress', 'lesson_steps'],
  checkpoint: ['rules', 'lesson_steps'],
  attempt: ['timing_errors', 'attempt_sources'],
}
const keys = Object.keys
const cmd = (sql: string, ...args: Value[]): Command => ({ sql, args })
const inserts = new Map<string, string>()
export const sharedSchema: string[] = []
export const clearShared: Command[] = []
for (const [name, cols] of Object.entries({ ...tables, ...children })) {
  const child = name in children
  const identity = child
    ? 'kind TEXT, id TEXT, position INTEGER'
    : 'id TEXT PRIMARY KEY, version INTEGER NOT NULL, seq INTEGER NOT NULL, deleted INTEGER NOT NULL, changed_at INTEGER, device TEXT'
  const columns = Object.entries(cols).map(([key, type]) => '"' + key + '" ' + type)
  const table = 'shared_' + name
  sharedSchema.push(
    'CREATE TABLE IF NOT EXISTS ' +
      table +
      ' (' +
      identity +
      ', ' +
      columns.join(', ') +
      (child ? ', PRIMARY KEY(kind,id,position)' : '') +
      ')',
  )
  clearShared.push(cmd('DELETE FROM ' + table))
  const names = [
    ...(child ? ['kind', 'id', 'position'] : ['id', 'version', 'seq', 'deleted', 'changed_at', 'device']),
    ...keys(cols),
  ]
  inserts.set(
    name,
    'INSERT OR REPLACE INTO ' +
      table +
      ' ("' +
      names.join('","') +
      '") VALUES (' +
      names.map(() => '?').join(',') +
      ')',
  )
}
sharedSchema.push(
  'CREATE INDEX IF NOT EXISTS shared_artist ON shared_songs(artist COLLATE NOCASE,title COLLATE NOCASE)',
  'CREATE INDEX IF NOT EXISTS shared_title ON shared_songs(title COLLATE NOCASE,artist COLLATE NOCASE)',
  'CREATE INDEX IF NOT EXISTS shared_work ON shared_songs(workId,difficulty)',
  'CREATE INDEX IF NOT EXISTS shared_history ON shared_takes(song,epoch,at)',
  'CREATE INDEX IF NOT EXISTS shared_tags_by_name ON shared_tags(tag,id)',
  'CREATE INDEX IF NOT EXISTS shared_folder ON shared_songs(folder,deleted)',
)
function scalar(value: unknown): Value {
  if (typeof value === 'boolean') return +value
  if ((typeof value === 'number' && Number.isFinite(value)) || typeof value === 'string') return value
  return null
}
function list(value: unknown): any[] {
  return Array.isArray(value) ? value : []
}
function object(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

// A wire shape records optional fields, their types and ordering. Known values
// are references into typed columns. Preserve extensions from newer clients.
class Slot {
  value: string | number | boolean
  ref?: [string, number, string, string]
  constructor(value: string | number | boolean) {
    this.value = value
  }
  toString() {
    return String(this.value)
  }
}
function bind(value: any): any {
  if (Array.isArray(value)) return value.map(bind)
  if (value === null) return null
  if (typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, bind(v)]))
  return new Slot(value)
}
function shape(value: any): any {
  if (value instanceof Slot) return value.ref ?? value.value
  if (Array.isArray(value)) return [null, ...value.map(shape)]
  if (value === null) return null
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shape(v)]))
}
type Row = Record<string, any>
export const sharedTables = [...Object.values(kinds), ...keys(children), 'shapes']
export function readShared(rows: Record<string, Row[]>): EventRow[] {
  const groups = new Map<string, Record<string, Row[]>>()
  for (const table of [...keys(children), 'shapes'])
    for (const r of rows[table] ?? []) {
      const key = r.kind + ':' + r.id
      let group = groups.get(key)
      if (!group) groups.set(key, (group = Object.create(null) as Record<string, Row[]>))
      ;(group[table] ??= [])[r.position ?? 0] = r
    }
  const events: EventRow[] = []
  for (const [kind, table] of Object.entries(kinds))
    for (const r of rows[table] ?? []) {
      const group = groups.get(kind + ':' + r.id)!
      function decode(v: any): any {
        if (Array.isArray(v)) {
          if (v[0] === null) return v.slice(1).map(decode)
          if (v[0] === '$hands')
            return Object.fromEntries(
              (group.hands ?? []).filter((x) => x.origin === v[1]).map((x) => [x.note, x.hand]),
            )
          if (v[0] === '$bars')
            return (group.bars ?? []).map((x) =>
              [x.bar, x.hit, x.missed, x.extra, x.waits, x.waitSec].slice(0, v[1]),
            )
          if (v[0] === '$list') return (group[v[1]] ?? []).map((x) => x[v[2]])
          const [name, pos, col, type] = v
          const value = (name ? group[name][pos] : r)[col]
          if (value == null) throw Error('Incomplete sync record. Run a full sync.')
          return type === 'b' ? !!Number(value) : type === 's' ? String(value) : Number(value)
        }
        if (v && typeof v === 'object')
          return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)]))
        return v
      }
      events.push({
        kind,
        id: r.id,
        version: r.version,
        seq: r.seq,
        deleted: r.deleted,
        at: r.changed_at,
        device: r.device,
        data: decode(JSON.parse(group.shapes[0].layout)),
      })
    }
  return events
}
export function recordQueries(kind: string, id: string) {
  if (!Object.hasOwn(kinds, kind)) return []
  return [kinds[kind], ...(nested[kind] ?? []), 'shapes'].map((table, i) => ({
    table,
    ...(i
      ? cmd('SELECT * FROM shared_' + table + ' WHERE kind=? AND id=?', kind, id)
      : cmd('SELECT * FROM shared_' + table + ' WHERE id=?', id)),
  }))
}
const entities: Fields = {
  shapes: 'kind TEXT,id TEXT,layout TEXT NOT NULL,PRIMARY KEY(kind,id)',
  artists: 'id TEXT PRIMARY KEY,name TEXT NOT NULL',
  works: 'id TEXT PRIMARY KEY,title TEXT NOT NULL',
  arrangements:
    'song_id TEXT PRIMARY KEY,id TEXT NOT NULL,work_id TEXT NOT NULL,artist_id TEXT NOT NULL,name TEXT,difficulty TEXT',
  revisions:
    'song_id TEXT,version INTEGER,seq INTEGER UNIQUE,digest TEXT,path TEXT,deleted INTEGER,changed_at INTEGER,PRIMARY KEY(song_id,version)',
}
for (const [name, columns] of Object.entries(entities)) {
  sharedSchema.push('CREATE TABLE IF NOT EXISTS shared_' + name + ' (' + columns + ')')
  clearShared.push(cmd('DELETE FROM shared_' + name))
}
sharedSchema.push(
  'CREATE INDEX IF NOT EXISTS shared_work_members ON shared_arrangements(work_id)',
  'CREATE INDEX IF NOT EXISTS shared_artist_works ON shared_arrangements(artist_id)',
  'CREATE INDEX IF NOT EXISTS shared_revision_digest ON shared_revisions(digest)',
)
export const pruneShared = [
  cmd(
    'DELETE FROM shared_works WHERE NOT EXISTS (SELECT 1 FROM shared_arrangements WHERE work_id=shared_works.id)',
  ),
  cmd(
    'DELETE FROM shared_artists WHERE NOT EXISTS (SELECT 1 FROM shared_arrangements WHERE artist_id=shared_artists.id)',
  ),
]
// All records tied to a source, including older epochs and immutable takes.
// Resolve child ids before deleting their parent rows.
export function songMembers(id: string) {
  return ['take', 'marks', 'reset', 'checkpoint', 'lesson', 'tempo'].map((kind) => ({
    kind,
    table: kinds[kind],
    ids: 'SELECT id FROM shared_' + kinds[kind] + ' WHERE song=?',
    id,
  }))
}
function purgeWrites(id: string) {
  const out: Command[] = []
  for (const { kind, table, ids } of songMembers(id)) {
    for (const child of [...(nested[kind] ?? []), 'shapes'])
      out.push(cmd('DELETE FROM shared_' + child + ' WHERE kind=? AND id IN (' + ids + ')', kind, id))
    out.push(cmd('DELETE FROM shared_' + table + ' WHERE song=?', id))
  }
  out.push(
    cmd("DELETE FROM shared_shapes WHERE kind='song' AND id=?", id),
    cmd("DELETE FROM shared_aliases WHERE kind='song' AND id=?", id),
    cmd('DELETE FROM shared_arrangements WHERE song_id=?', id),
    cmd('DELETE FROM shared_revisions WHERE song_id=?', id),
    cmd('DELETE FROM shared_songs WHERE id=?', id),
  )
  return out
}
export function sharedWrites(event: EventRow): Command[] {
  const { kind, id, seq, version, data } = event
  const d = bind(data)
  if (!Object.hasOwn(kinds, kind)) return []
  const name = kinds[kind]
  const commands: Command[] = kind === 'purge' ? purgeWrites(id) : []
  function values(table: string, row: any, position = 0) {
    return keys(tables[table] ?? children[table]).map((k) => {
      const value = row?.[k]
      if (!(value instanceof Slot)) return scalar(value)
      const v = value.value
      // Numeric affinity can change strings such as "001".
      if (typeof v !== 'string' || (tables[table] ?? children[table])[k] === 'TEXT')
        value.ref = [
          table === name ? '' : table,
          position,
          k,
          typeof v === 'boolean' ? 'b' : typeof v === 'string' ? 's' : 'n',
        ]
      return scalar(v)
    })
  }
  // Immutable takes and attempts are written once per snapshot. A page
  // replay replaces the same positions without clearing unrelated data.
  if (kind !== 'take' && kind !== 'attempt')
    for (const child of nested[kind] ?? [])
      commands.push(cmd('DELETE FROM shared_' + child + ' WHERE kind=? AND id=?', kind, id))
  // Bound the number of calls across the mobile SQLite bridge. Even the
  // widest child row stays below the legacy 999 bind parameter limit.
  const batches = new Map<string, { position: number; count: number; args: Value[] }>()
  function flush(table: string, batch: { count: number; args: Value[] }) {
    if (!batch.count) return
    const sql = inserts.get(table)!
    const tuple = sql.slice(sql.lastIndexOf('('))
    commands.push({ sql: sql + (',' + tuple).repeat(batch.count - 1), args: batch.args })
    batch.args = []
    batch.count = 0
  }
  function add(table: string, row: any) {
    let batch = batches.get(table)
    if (!batch) {
      batch = { position: 0, count: 0, args: [] }
      batches.set(table, batch)
    }
    batch.args.push(kind, id, batch.position, ...values(table, row, batch.position))
    batch.position++
    if (++batch.count === 40) flush(table, batch)
  }
  function steps(value: any) {
    for (const [step, status] of Object.entries(object(value?.marks))) add('lesson_steps', { step, status })
  }
  let row = d
  if (kind === 'song') {
    const m = d.lesson
    const path = String(d.path),
      parts = path.split('/'),
      base = parts.pop()!
    const simple = base
      .replace(/\.[^.]+$/, '')
      .replace(/ - (Very Easy|Beginner|Intermediate|Advanced|Easy|Medium|Hard|Simple)$/i, '')
    const pos = simple.indexOf(' - ')
    row = {
      ...m,
      path: d.path,
      digest: d.digest,
      folder: parts.join('/'),
      lessonId: m?.id,
      title: m?.title ?? simple.slice(pos < 0 ? 0 : pos + 3),
      artist: m?.artist ?? (pos < 0 ? '' : simple.slice(0, pos)),
      format: m?.format ?? base.split('.').pop()?.toLowerCase(),
    }
    const artist = String(row.artist).trim(),
      title = String(row.workTitle ?? '').trim() || String(row.title).trim()
    const artistId = clean(artist)
    const workId = workKey({
      workId: data.lesson?.workId,
      artist,
      title: String(row.title),
      digest: data.digest,
    })
    commands.push(
      cmd('INSERT OR REPLACE INTO shared_artists VALUES(?,?)', artistId, artist),
      cmd('INSERT OR REPLACE INTO shared_works VALUES(?,?)', workId, title),
      cmd(
        'INSERT OR REPLACE INTO shared_arrangements VALUES(?,?,?,?,?,?)',
        id,
        String(m?.id ?? id),
        workId,
        artistId,
        m?.arrangement == null ? null : String(m.arrangement),
        m?.difficulty == null ? null : String(m.difficulty),
      ),
      cmd(
        'INSERT OR REPLACE INTO shared_revisions VALUES(?,?,?,?,?,?,?)',
        id,
        version,
        seq,
        data.digest,
        path,
        +!!event.deleted,
        event.at ?? null,
      ),
    )
    for (const alias of list(m?.aliases)) add('aliases', { alias })
  } else if (kind === 'take') {
    const t = d.take
    if (t.syncId || t.trial) add('take_flags', t)
    row = {
      ...t,
      song: d.song,
      digest: d.digest,
      recordedDigest: d.recordedDigest,
      session: d.session,
      notes: d.notes,
      epoch: d.epoch ?? 0,
      hit: t.counts?.hit,
      missed: t.counts?.missed,
      extra: t.counts?.extra,
      leftHit: t.L?.hit,
      leftMissed: t.L?.missed,
      leftExtra: t.L?.extra,
      rightHit: t.R?.hit,
      rightMissed: t.R?.missed,
      rightExtra: t.R?.extra,
      timingMean: t.timing?.mean,
      timingSpread: t.timing?.spread,
      timingCount: t.timing?.n,
      expected: t.coverage?.expected,
      unreachable: t.coverage?.unreachable,
      complete: t.coverage?.complete,
      low: t.keyboard?.low,
      high: t.keyboard?.high,
      passageKind: t.passage?.kind,
      passageFrom: t.passage?.from,
      passageTo: t.passage?.to,
      passageFromBar: t.passage?.fromBar,
      passageToBar: t.passage?.toBar,
    }
    for (const b of list(t.bars))
      if (Array.isArray(b))
        add('bars', { bar: b[0], hit: b[1], missed: b[2], extra: b[3], waits: b[4], waitSec: b[5] })
    if (t.tempoRule) add('rules', t.tempoRule)
    if (t.lesson) {
      add('take_progress', t.lesson)
      steps(t.lesson)
    }
  } else if (kind === 'checkpoint') {
    row = { ...d.progress, at: d.at, song: d.song, digest: d.digest, epoch: d.epoch ?? 0 }
    if (d.progress.tempoRule) add('rules', d.progress.tempoRule)
    steps(d.progress)
  } else if (kind === 'attempt') {
    if (d.source) add('attempt_sources', d.source)
    const t = d.timing
    row = {
      ...d,
      timingExtra: t?.extra,
      timingTargets: t?.targets,
      timingOffset: t?.offset,
      timingAttempt: t?.attempt,
      timingDone: t?.done,
    }
    for (const error of list(t?.errors)) add('timing_errors', { error })
  } else if (kind === 'marks') {
    row = { ...d, handMode: d.hands?.mode, handCount: d.hands?.count, handVersion: d.hands?.version }
    for (const tag of list(d.tags)) add('tags', { tag })
    for (const origin of ['auto', 'manual'])
      for (const [note, hand] of Object.entries(object(d.hands?.[origin])))
        add('hands', { origin, note: Number(note), hand })
    list(d.tempo?.segments).forEach((s, segment) => {
      if (!s) return
      add('tempo_segments', { ...s, ratio: s.snap?.ratio, barShift: s.snap?.barShift })
      for (const beats of list(s.pattern)) add('tempo_pattern', { segment, beats })
      for (const kind of ['beats', 'bars', 'tempo', 'sigs'])
        for (const entry of list(s.map?.[kind]))
          add('tempo_grid', {
            ...object(entry),
            segment,
            gridKind: kind,
            time: entry instanceof Slot ? entry : entry?.time,
          })
    })
  }
  for (const [table, batch] of batches) flush(table, batch)
  commands.push(
    cmd(
      inserts.get(name)!,
      id,
      version,
      seq,
      Number(!!event.deleted),
      event.at ?? null,
      event.device ?? null,
      ...values(name, row),
    ),
  )
  // Keep large repeated collections out of the wire shape. In particular,
  // a long score can have tens of thousands of hand assignments.
  const layout = shape(d)
  if (kind === 'marks') {
    for (const origin of ['auto', 'manual']) {
      const hands = data.hands?.[origin]
      if (
        hands &&
        typeof hands === 'object' &&
        !Array.isArray(hands) &&
        Object.entries(hands).every(
          ([key, v]) =>
            String(Number(key)) === key && Number.isSafeInteger(Number(key)) && typeof v === 'string',
        )
      )
        layout.hands[origin] = ['$hands', origin]
    }
    if (Array.isArray(data.tags) && data.tags.every((x: unknown) => typeof x === 'string'))
      layout.tags = ['$list', 'tags', 'tag']
  }
  if (kind === 'song' && data.lesson) {
    if (data.lesson.digest === data.digest) layout.lesson.digest = layout.digest
    if (
      Array.isArray(data.lesson.aliases) &&
      data.lesson.aliases.every((x: unknown) => typeof x === 'string')
    )
      layout.lesson.aliases = ['$list', 'aliases', 'alias']
  }
  if (kind === 'take') {
    const bars = data.take.bars,
      width = bars?.[0]?.length
    if (
      Array.isArray(bars) &&
      width > 0 &&
      width <= 6 &&
      bars.every((b) => Array.isArray(b) && b.length === width && b.every(Number.isFinite))
    )
      layout.take.bars = ['$bars', width]
  }
  if (kind === 'attempt' && Array.isArray(data.timing?.errors) && data.timing.errors.every(Number.isFinite))
    layout.timing.errors = ['$list', 'timing_errors', 'error']
  commands.push(cmd('INSERT OR REPLACE INTO shared_shapes VALUES(?,?,?)', kind, id, JSON.stringify(layout)))
  return commands
}

// Reset markers supersede history without destroying the event audit trail.
// A replaced score keeps takes, but cannot reuse a previous score's checkpoint.
export const sharedCounts = `SELECT
  (SELECT count(*) FROM shared_songs WHERE deleted=0) AS song,
  (SELECT count(*) FROM shared_attempts WHERE deleted=0) AS attempt,
  (SELECT count(*) FROM shared_takes t LEFT JOIN shared_resets r ON r.id=t.song
    WHERE t.epoch=coalesce(r.version,0)) AS take,
  (SELECT count(*) FROM shared_checkpoints c JOIN shared_songs s ON c.song=s.id AND c.digest=s.digest
    LEFT JOIN shared_resets r ON r.id=c.song WHERE c.epoch=coalesce(r.version,0)) AS checkpoint`
