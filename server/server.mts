import {
  sharedVersion,
  songMembers,
  sharedSchema,
  sharedWrites,
  sharedCounts,
  readShared,
  recordQueries,
  pruneShared,
} from './shared.ts'
import { scoreDocument, scoreRoot } from './musicXml.mjs'
import { createServer, type IncomingMessage } from 'node:http'
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { DatabaseSync, backup } from 'node:sqlite'
import { readFileSync, existsSync, renameSync, rmSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const serverVersion = '2.2.0'
const routes = new Set([
  '/revisions',
  '/health',
  '/info',
  '/diagnostics',
  '/snapshot',
  '/changes',
  '/operations',
  '/ack',
  '/blobs/missing',
  '/blobs/verify',
])
function log(event: string, fields: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ time: new Date().toISOString(), event, ...fields }))
}
const apiPrefix = '/api/v2'
const maxMidi = 16 * 1024 ** 2,
  maxJson = 1024 ** 2
const sha = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')
const id = /^[a-zA-Z0-9_-]{1,128}$/
const digest = /^[a-f0-9]{64}$/
const kinds = new Set([
  'purge',
  'folder',
  'retention',
  'song',
  'take',
  'checkpoint',
  'attempt',
  'marks',
  'lesson',
  'tempo',
  'reset',
])
class Fault extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
function check(ok: unknown, message = 'Invalid request', status = 422): asserts ok {
  if (!ok) throw new Fault(status, message)
}
function validId(x: unknown) {
  return typeof x === 'string' && id.test(x)
}
function number(x: unknown) {
  return Number.isSafeInteger(x) && Number(x) >= 0
}
function validateHands(hands: any) {
  check(['Original', 'Smart', 'Reanalyse'].includes(hands.mode))
  check(number(hands.count) && hands.count > 0 && hands.count <= 1000000)
  check(typeof hands.version === 'string' && hands.version.length < 100)
  for (const map of [hands.auto, hands.manual]) {
    check(map && typeof map === 'object' && !Array.isArray(map))
    check(
      Object.entries(map).every(
        ([i, h]) => /^(0|[1-9]\d*)$/.test(i) && +i < hands.count && (h === 'L' || h === 'R'),
      ),
    )
  }
  check(hands.mode !== 'Original' || !Object.keys(hands.auto).length)
}
function validateMidi(b: Buffer) {
  check(
    b.length >= 22 &&
      b.toString('latin1', 0, 4) === 'MThd' &&
      b.readUInt32BE(4) === 6 &&
      b.readUInt16BE(8) <= 2 &&
      b.readUInt16BE(12) > 0,
    'Invalid MIDI header',
  )
  const tracks = b.readUInt16BE(10)
  check(tracks && (b.readUInt16BE(8) !== 0 || tracks === 1), 'Invalid MIDI tracks')
  let pos = 14
  for (let n = 0; n < tracks; n++) {
    check(pos + 8 <= b.length && b.toString('latin1', pos, pos + 4) === 'MTrk', 'Missing track')
    const length = b.readUInt32BE(pos + 4)
    pos += 8 + length
    check(length >= 4 && pos <= b.length, 'Invalid track length')
  }
  check(pos === b.length, 'Unexpected MIDI data')
}
const formats = ['mid', 'midi', 'kar', 'xml', 'musicxml', 'mxl']
function sourceFormat(bytes: Buffer) {
  if (bytes.toString('latin1', 0, 4) === 'MThd') {
    validateMidi(bytes)
    return 'midi'
  }
  try {
    const xml = scoreDocument(bytes)
    scoreRoot(xml)
    return xml === bytes ? 'musicxml' : 'mxl'
  } catch {
    throw new Fault(422, 'Invalid MusicXML or MIDI source')
  }
}
function pathKey(path: string) {
  check(
    typeof path === 'string' &&
      path.length <= 1024 &&
      formats.includes(path.match(/\.([a-z]+)$/i)?.[1].toLowerCase() ?? ''),
    'Invalid filename',
  )
  for (const part of path.split('/'))
    check(
      part &&
        part.length <= 255 &&
        !/[. ]$|[\\:*?"<>|\x00-\x1f]|^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part),
      'Unsafe path',
    )
  return path.normalize('NFC').toLowerCase()
}
async function body(req: IncomingMessage, limit: number) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    check(size <= limit, 'Request too large', 413)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
async function json(req: IncomingMessage) {
  const raw = await body(req, maxJson)
  try {
    const obj = JSON.parse(raw.toString())
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj
  } catch {}
  throw new Fault(400, 'Expected JSON object')
}
function sharedWriter(db: DatabaseSync) {
  const prepared = new Map<string, ReturnType<DatabaseSync['prepare']>>()
  return (event: Parameters<typeof sharedWrites>[0]) => {
    for (const { sql, args } of sharedWrites(event)) {
      let stmt = prepared.get(sql)
      if (!stmt) {
        stmt = db.prepare(sql)
        prepared.set(sql, stmt)
      }
      stmt.run(...args)
    }
  }
}

function database(file: string) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL')
  const version = db.prepare('PRAGMA user_version').get()!.user_version
  check(
    Number.isSafeInteger(version) && Number(version) >= 0 && Number(version) <= sharedVersion,
    'Unsupported database version',
  )
  if (version && version !== sharedVersion) {
    // Preserve a standalone recovery point before upgrading the revision index.
    const dest = file + '.before-v' + sharedVersion + '-' + randomUUID() + '.sqlite'
    try {
      db.prepare('VACUUM INTO ?').run(dest)
      log('migration_backup', { file: dest })
    } catch (error) {
      db.close()
      rmSync(dest, { force: true })
      throw error
    }
  }
  db.exec(`BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS state(instance TEXT PRIMARY KEY, generation TEXT);
    CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY,label TEXT,cursor INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS device_details(id TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
      platform TEXT,version TEXT,synced INTEGER,review INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS midi_blobs(digest TEXT PRIMARY KEY,content BLOB NOT NULL,created INTEGER);
    CREATE TABLE IF NOT EXISTS score_formats(
      digest TEXT PRIMARY KEY REFERENCES midi_blobs(digest) ON DELETE CASCADE, format TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT,id TEXT,version INTEGER,deleted INTEGER,data TEXT,device TEXT,at INTEGER,UNIQUE(kind,id,version));
    CREATE TABLE IF NOT EXISTS heads(kind TEXT,id TEXT,seq INTEGER REFERENCES events(seq),path TEXT UNIQUE,PRIMARY KEY(kind,id));
    CREATE TABLE IF NOT EXISTS receipts(op TEXT PRIMARY KEY,hash TEXT,result TEXT);

    `)
  try {
    for (const sql of sharedSchema) db.exec(sql)
    if (version !== sharedVersion) {
      const write = sharedWriter(db)
      for (const row of db
        .prepare("SELECT * FROM events WHERE kind='song' OR seq IN (SELECT seq FROM heads) ORDER BY seq")
        .iterate()) {
        write({
          kind: String(row.kind),
          id: String(row.id),
          version: Number(row.version),
          seq: Number(row.seq),
          at: Number(row.at),
          device: String(row.device),
          deleted: Number(row.deleted),
          data: JSON.parse(String(row.data)),
        })
      }
    }
    if (version !== sharedVersion) {
      const update = db.prepare("UPDATE heads SET path=? WHERE kind='folder' AND id=?")
      for (const row of db.prepare('SELECT id,path FROM shared_folders WHERE deleted=0').all())
        update.run('folder:' + pathKey(String(row.path) + '/folder.mid'), row.id)
    }
    for (const q of pruneShared) db.exec(q.sql)
    db.exec('DROP TABLE IF EXISTS revisions; PRAGMA user_version=' + sharedVersion + '; COMMIT')
    if (version && version !== sharedVersion) log('migration_complete', { schema: sharedVersion })
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    db.close()
    throw error
  }
  db.prepare('INSERT INTO state SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM state)').run(
    randomUUID(),
    randomUUID(),
  )
  return db
}
export function service(file: string, token: string, report?: typeof log) {
  check(/^[!-~]{32,512}$/.test(token), 'Set a random API token of at least 32 characters')
  const db = database(file)
  const writeShared = sharedWriter(db)
  // Reclaim uploads abandoned before a song mutation. Never purge referenced revisions.
  db.prepare(
    'DELETE FROM midi_blobs WHERE created<? AND NOT EXISTS(SELECT 1 FROM shared_revisions WHERE shared_revisions.digest=midi_blobs.digest)',
  ).run(Date.now() - 7 * 86400000)
  const state = db.prepare('SELECT * FROM state').get()!
  const latest = db.prepare('SELECT coalesce(max(seq),0) AS n FROM events')
  const last = () => Number(latest.get()!.n)
  const changes = db.prepare('SELECT * FROM events WHERE seq>? AND seq<=? ORDER BY seq LIMIT ?')
  const snapshot = db.prepare(`SELECT * FROM events e WHERE seq>? AND seq<=?
    AND NOT EXISTS(SELECT 1 FROM events n WHERE n.kind=e.kind AND n.id=e.id AND n.seq>e.seq AND n.seq<=?)
    ORDER BY seq LIMIT ?`)
  const reads = new Map<string, ReturnType<DatabaseSync['prepare']>>()
  function current(kind: string, id: string) {
    const rows: Record<string, Record<string, unknown>[]> = {}
    for (const { table, sql, args } of recordQueries(kind, id)) {
      let stmt = reads.get(sql)
      if (!stmt) reads.set(sql, (stmt = db.prepare(sql)))
      rows[table] = stmt.all(...args)
      if (!rows[table].length && Object.keys(rows).length === 1) return
    }
    return readShared(rows)[0]
  }
  // Databases from MIDI-only servers have no score_formats rows.
  const blob = db.prepare(`SELECT length(content) AS size,coalesce(format,'midi') AS format
    FROM midi_blobs LEFT JOIN score_formats USING(digest) WHERE digest=?`)
  const auth = Buffer.from(sha('Bearer ' + token))
  const receiptById = db.prepare('SELECT hash,result FROM receipts WHERE op=?')
  const collisionByPath = db.prepare('SELECT id FROM heads WHERE path=? AND id<>?')
  const insertEvent = db.prepare(
    'INSERT INTO events(kind,id,version,deleted,data,device,at) VALUES(?,?,?,?,?,?,?)',
  )
  const updateHead = db.prepare(
    'INSERT INTO heads VALUES(?,?,?,?) ON CONFLICT(kind,id) DO UPDATE SET seq=excluded.seq,path=excluded.path',
  )
  const addReceipt = db.prepare('INSERT INTO receipts VALUES(?,?,?)')
  // Delete the journal and referenced payloads atomically, leaving only
  // a versioned marker so an offline device cannot resurrect the old identity.
  function erase(id: string) {
    const digests = db.prepare('SELECT DISTINCT digest FROM shared_revisions WHERE song_id=?').all(id)
    for (const { kind, ids } of songMembers(id)) {
      for (const table of ['heads', 'events'])
        db.prepare('DELETE FROM ' + table + ' WHERE kind=? AND id IN (' + ids + ')').run(kind, id)
    }
    db.prepare("DELETE FROM heads WHERE kind='song' AND id=?").run(id)
    db.prepare("DELETE FROM events WHERE kind='song' AND id=?").run(id)
    db.prepare('DELETE FROM shared_revisions WHERE song_id=?').run(id)
    const remove = db.prepare(
      'DELETE FROM midi_blobs WHERE digest=? AND NOT EXISTS(SELECT 1 FROM shared_revisions WHERE digest=?)',
    )
    for (const row of digests) remove.run(row.digest, row.digest)
  }
  function operation(op: any, device: string) {
    check(op && validId(op.op) && validId(op.id) && kinds.has(op.kind) && number(op.base))
    const { kind, id, data, base } = op,
      deleted = op.deleted === true
    const hash = sha(JSON.stringify([device, op]))
    const receipt = receiptById.get(op.op)
    if (receipt) {
      check(receipt.hash === hash, 'Operation ID reused', 409)
      return { ...JSON.parse(String(receipt.result)), status: 'duplicate' }
    }
    const old = current(kind, id)
    if ((old?.version ?? 0) !== base || (old?.deleted && !op.restore))
      return { status: 'conflict', version: old?.version ?? 0 }
    check(!deleted || (['song', 'folder'].includes(kind) && old && !old.deleted), 'Invalid deletion')
    check(!old || !['take', 'attempt'].includes(kind), 'Immutable record', 409)
    const value = deleted ? old!.data : data
    check(value && typeof value === 'object' && !Array.isArray(value))
    let encoded = JSON.stringify(value)
    check(encoded.length < 200000)
    let path = null
    if (kind === 'purge') {
      const song = current('song', id)
      check(
        !old && song?.deleted && value.confirm === true && value.deletedVersion === song.version,
        'Deletion changed',
        409,
      )
      // A device may have kept practising offline after the deletion.
      value.deletedAt = song!.at
      encoded = JSON.stringify(value)
      erase(id)
    } else if (kind === 'folder') {
      check(typeof value.path === 'string', 'Invalid folder')
      if (!deleted) {
        path = 'folder:' + pathKey(value.path + '/folder.mid')
        const collision = collisionByPath.get(path, id)
        if (collision) return { status: 'conflict', other: collision.id }
      }
    } else if (kind === 'retention') {
      check(id === 'library' && [0, 7, 30, 60, 90].includes(value.days), 'Invalid retention')
    } else if (kind === 'song') {
      check(!current('purge', id), 'Permanently deleted', 409)
      const source = typeof value.digest === 'string' && digest.test(value.digest) && blob.get(value.digest)
      check(source, 'Missing source')
      if (!deleted && value.lesson != null) {
        const lesson = value.lesson
        check(
          lesson.digest === value.digest &&
            typeof lesson.id === 'string' &&
            lesson.id.length > 0 &&
            typeof lesson.artist === 'string' &&
            typeof lesson.title === 'string' &&
            number(lesson.revision) &&
            lesson.revision > 0,
          'Invalid song metadata',
        )
      }
      if (!deleted) {
        path = pathKey(value.path)
        const expected = path.endsWith('.mxl') ? 'mxl' : /\.(musicxml|xml)$/.test(path) ? 'musicxml' : 'midi'
        check(source.format === expected, 'Source does not match filename')
        const collision = collisionByPath.get(path, id)
        if (collision) return { status: 'conflict', other: collision.id }
      }
    } else if (kind === 'attempt') {
      check(number(value.at) && typeof value.exercise === 'string' && value.id === id)
    } else {
      const song = validId(value.song) && current('song', value.song)
      check(song && !song.deleted && song.data.digest === value.digest, 'Unknown song revision', 409)
      if (kind === 'take') {
        check(
          number(value.session) &&
            number(value.notes) &&
            number(value.take?.at) &&
            !('played' in value.take) &&
            !value.take.trial,
        )
        check((current('reset', value.song)?.version ?? 0) === (value.epoch ?? 0), 'History reset', 409)
      }
      if (kind === 'reset') check(id === value.song && value.confirm === true)
      if (kind === 'checkpoint')
        check(number(value.at) && value.progress && typeof value.progress === 'object')
      if (kind === 'marks' && value.hands != null) validateHands(value.hands)
      if (kind === 'marks' && value.pair != null) pathKey(value.pair)
      if (kind === 'marks')
        check(
          (value.grade == null || (number(value.grade) && value.grade <= 3)) &&
            value.tags?.length <= 256 &&
            typeof value.favourite === 'boolean' &&
            Array.isArray(value.tags) &&
            value.tags.every((t: any) => typeof t === 'string' && t.length <= 128),
        )
      if (kind === 'tempo') check(Number.isFinite(value.bpm) && value.bpm > 0)
      if (kind === 'lesson') check(number(value.grade) && value.grade <= 4)
    }
    const version = base + 1
    const at = Date.now()
    const seq = Number(insertEvent.run(kind, id, version, +deleted, encoded, device, at).lastInsertRowid)
    writeShared({ kind, id, seq, version, at, device, deleted: +deleted, data: value })
    updateHead.run(kind, id, seq, path)
    const result = { status: 'accepted', version, seq }
    addReceipt.run(op.op, hash, JSON.stringify(result))
    return result
  }
  function expire() {
    const days = current('retention', 'library')?.data.days ?? 30
    if (!days) return
    const expired = db
      .prepare('SELECT id,version FROM shared_songs WHERE deleted=1 AND changed_at<? LIMIT 100')
      .all(Date.now() - days * 86400000)
    if (!expired.length) return
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const row of expired)
        operation(
          {
            kind: 'purge',
            id: row.id,
            base: 0,
            op: randomUUID(),
            data: { confirm: true, deletedVersion: row.version },
          },
          'retention',
        )
      for (const q of pruneShared) db.exec(q.sql)
      db.exec('COMMIT')
      report?.('retention', { removed: expired.length })
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw error
    }
  }
  expire()
  const timer = setInterval(() => {
    try {
      expire()
    } catch {
      report?.('retention_failed')
    }
  }, 60000)
  timer.unref()
  let uploads = 0,
    failures = 0,
    reset = 0
  const server = createServer({ requestTimeout: 60000, headersTimeout: 10000 }, async (req, res) => {
    const started = performance.now()
    let route = 'unknown'
    const details: Record<string, string | number | boolean> = {}
    if (report)
      res.once('close', () => {
        const status = res.writableFinished ? res.statusCode : 'aborted'
        if (status === 200 && (route === '/health' || req.method === 'OPTIONS')) return
        report('request', {
          method: req.method,
          route,
          status,
          ms: Math.round(performance.now() - started),
          ...details,
        })
      })
    const send = (data: unknown, status = 200) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(JSON.stringify(data))
    }
    try {
      const url = new URL(req.url!, 'http://localhost'),
        m = req.method
      const legacy = url.pathname.startsWith('/api/v1/')
      if (!legacy && !url.pathname.startsWith(apiPrefix + '/')) throw new Fault(404, 'Unknown endpoint')
      const p = url.pathname.slice(apiPrefix.length)
      // Only log fixed route templates. Never include raw URLs, headers or payloads.
      route = routes.has(p)
        ? p
        : p.startsWith('/devices/')
          ? '/devices/:id'
          : p.startsWith('/blobs/')
            ? '/blobs/:hash'
            : 'unknown'
      const origin = req.headers.origin
      if (origin && ['https://localhost', 'capacitor://localhost', 'null'].includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin)
        res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type,Range')
        res.setHeader('Access-Control-Allow-Methods', 'GET,PUT,POST,OPTIONS')
        res.setHeader('Vary', 'Origin')
      }
      if (m === 'OPTIONS') return send({})
      if (p === '/health' && m === 'GET') {
        try {
          db.prepare('SELECT instance FROM state').get()
          return send({ ready: true })
        } catch {
          return send({ ready: false }, 503)
        }
      }
      if (!timingSafeEqual(Buffer.from(sha(req.headers.authorization ?? '')), auth)) {
        if (Date.now() > reset) {
          reset = Date.now() + 60000
          failures = 0
        }
        throw new Fault(++failures > 30 ? 429 : 401, 'Authentication required')
      }
      if (p === '/info' && m === 'GET')
        return send({
          ...state,
          protocol: legacy ? 1 : 2,
          schema: sharedVersion,
          maxMidi,
          maxJson,
          limit: 100,
          version: serverVersion,
          diagnostics: true,
          formats,
        })
      if (p === '/diagnostics' && m === 'GET') {
        const devices = db
          .prepare(
            `SELECT d.id,d.label,d.cursor,x.platform,x.version,x.synced,x.review
          FROM devices d LEFT JOIN device_details x USING(id) ORDER BY x.synced DESC,d.label`,
          )
          .all()
        const bytes = db
          .prepare(
            `SELECT coalesce(sum(length(b.content)),0) AS bytes FROM shared_songs s
          JOIN midi_blobs b USING(digest) WHERE s.deleted=0`,
          )
          .get()!.bytes
        const database = db
          .prepare('SELECT page_count*page_size AS bytes FROM pragma_page_count,pragma_page_size')
          .get()!.bytes
        return send({
          ...state,
          through: last(),
          devices,
          bytes,
          database,
          counts: db.prepare(sharedCounts).get(),
        })
      }
      if (p === '/blobs/verify' && m === 'POST') {
        const { hashes } = await json(req)
        check(
          Array.isArray(hashes) &&
            hashes.length <= 32 &&
            hashes.every((key) => typeof key === 'string' && digest.test(key)),
        )
        const read = db.prepare('SELECT content FROM midi_blobs WHERE digest=?')
        const invalid: string[] = []
        for (const key of new Set<string>(hashes)) {
          const bytes = read.get(key)?.content
          if (
            !(bytes instanceof Uint8Array) ||
            sha(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length)) !== key
          )
            invalid.push(key)
          if ((req.destroyed && !req.complete) || res.destroyed) return
          await new Promise<void>((resolve) => setImmediate(resolve))
        }
        details.checked = hashes.length
        details.invalid = invalid.length
        return send({ invalid })
      }
      if (p.startsWith('/devices/') && m === 'PUT') {
        const device = p.slice('/devices/'.length),
          { label, platform = '', version = '' } = await json(req)
        check(validId(device) && typeof label === 'string' && label.length <= 100)
        check(
          typeof platform === 'string' &&
            platform.length <= 64 &&
            typeof version === 'string' &&
            version.length <= 64,
        )
        db.prepare(
          'INSERT INTO devices(id,label) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET label=excluded.label',
        ).run(device, label)
        db.prepare(
          `INSERT INTO device_details(id,platform,version) VALUES(?,?,?)
          ON CONFLICT(id) DO UPDATE SET platform=excluded.platform,version=excluded.version`,
        ).run(device, platform, version)
        return send({ device })
      }
      if (!legacy && m === 'GET' && p === '/revisions') {
        const after = Number(url.searchParams.get('after') ?? 0),
          through = Number(url.searchParams.get('through') ?? last())
        check(number(after) && number(through) && after <= through && through <= last())
        const revisions = db
          .prepare('SELECT * FROM shared_revisions WHERE seq>? AND seq<=? ORDER BY seq LIMIT 100')
          .all(after, through)
        return send({
          ...state,
          through,
          revisions,
          next: revisions.length < 100 ? through : revisions.at(-1)!.seq,
        })
      }
      if (m === 'GET' && (p === '/snapshot' || p === '/changes')) {
        const q = url.searchParams,
          latestSeq = last(),
          after = Number(q.get('after') ?? 0),
          through = Number(q.get('through') ?? latestSeq),
          limit = Number(q.get('limit') ?? 100)
        check(number(after) && number(through) && number(limit) && limit > 0 && limit <= 100)
        check(after <= through && through <= latestSeq, 'Resnapshot required', 410)
        // Stop fetching rows at the byte boundary. Resume after the last emitted event.
        const rows =
          p === '/snapshot'
            ? snapshot.iterate(after, through, through, limit)
            : changes.iterate(after, through, limit)
        const events = []
        let size = 0,
          truncated = false
        for (const row of rows) {
          size += Buffer.byteLength(String(row.data))
          if (events.length && size > maxJson) {
            truncated = true
            break
          }
          const record = current(String(row.kind), String(row.id))
          // Pinned reads can cross a concurrent write. Only historical versions need the journal.
          events.push(
            record?.seq === row.seq
              ? record
              : { ...row, seq: Number(row.seq), data: JSON.parse(String(row.data)) },
          )
        }
        details.events = events.length
        return send({
          generation: state.generation,
          through,
          events,
          next: events.length < limit && !truncated ? through : (events.at(-1)?.seq ?? through),
        })
      }
      if (m === 'POST' && p === '/blobs/missing') {
        const { hashes } = await json(req)
        check(
          Array.isArray(hashes) &&
            hashes.length <= 100 &&
            hashes.every((h) => typeof h === 'string' && digest.test(h)),
        )
        const missing = hashes.filter((h) => !blob.get(h))
        details.checked = hashes.length
        details.missing = missing.length
        return send({ missing })
      }
      if (p.startsWith('/blobs/')) {
        const key = p.slice('/blobs/'.length)
        check(digest.test(key))
        if (m === 'PUT') {
          check(uploads < 2, 'Retry upload', 429)
          uploads++
          try {
            const bytes = await body(req, maxMidi)
            check(sha(bytes) === key, 'Digest mismatch')
            const format = sourceFormat(bytes)
            db.exec('BEGIN IMMEDIATE')
            try {
              const result = db
                .prepare('INSERT OR IGNORE INTO midi_blobs VALUES(?,?,?)')
                .run(key, bytes, Date.now())
              if (format !== 'midi')
                db.prepare('INSERT OR IGNORE INTO score_formats VALUES(?,?)').run(key, format)
              db.exec('COMMIT')
              details.stored = !!result.changes
            } catch (error) {
              if (db.isTransaction) db.exec('ROLLBACK')
              throw error
            }
            details.bytes = bytes.length
            details.format = format
            return send({ stored: details.stored })
          } finally {
            uploads--
          }
        }
        if (m === 'GET') {
          const source = blob.get(key)
          const size = Number(source?.size)
          check(size, 'Missing source', 404)
          const range = req.headers.range,
            match = range?.match(/^bytes=(\d+)-(\d*)$/)
          const start = Number(match?.[1] || 0),
            end = Math.min(Number(match?.[2] || size - 1), size - 1)
          check(!range || (match && start <= end), 'Invalid range', 416)
          details.bytes = end - start + 1
          if (range) res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
          res.writeHead(range ? 206 : 200, {
            'Content-Type':
              source?.format === 'mxl'
                ? 'application/vnd.recordare.musicxml'
                : source?.format === 'musicxml'
                  ? 'application/vnd.recordare.musicxml+xml'
                  : 'audio/midi',
            'X-Content-Type-Options': 'nosniff',
            'Content-Disposition': 'attachment',
            'Content-Length': end - start + 1,
            'Accept-Ranges': 'bytes',
          })
          const chunk = db.prepare('SELECT substr(content,?,?) AS bytes FROM midi_blobs WHERE digest=?')
          for (let i = start; i <= end; i += 262144) {
            const data = chunk.get(i + 1, Math.min(262144, end - i + 1), key)!.bytes as Uint8Array
            if (!res.write(data))
              await new Promise<void>((resolve) => {
                res.once('drain', done)
                res.once('close', done)
                function done() {
                  res.off('close', done)
                  res.off('drain', done)
                  resolve()
                }
              })
            if (res.destroyed) return
          }
          return res.end()
        }
      }
      if (m === 'POST' && (p === '/operations' || p === '/ack')) {
        const { device, generation, operations, cursor, review } = await json(req)
        check(generation === state.generation, 'Resnapshot required', 410)
        check(validId(device) && db.prepare('SELECT 1 FROM devices WHERE id=?').get(device), 'Unknown device')
        if (p.endsWith('/ack')) {
          check(number(cursor) && cursor <= last())
          db.prepare('UPDATE devices SET cursor=max(cursor,?) WHERE id=?').run(cursor, device)
          db.prepare('UPDATE device_details SET synced=?,review=? WHERE id=?').run(
            Date.now(),
            Number(!!review),
            device,
          )
          details.cursor = cursor
          details.review = !!review
          return send({ cursor })
        }
        check(Array.isArray(operations) && operations.length <= 100)
        db.exec('BEGIN IMMEDIATE')
        try {
          const results = operations.map((op) => {
            try {
              return operation(op, device)
            } catch (e) {
              if (e instanceof Fault)
                return { status: e.status === 409 ? 'conflict' : 'rejected', error: e.message }
              throw e
            }
          })
          if (operations.some((op) => op?.kind === 'song' || op?.kind === 'purge'))
            for (const q of pruneShared) db.exec(q.sql)
          db.exec('COMMIT')
          for (const { status } of results) details[status] = Number(details[status] ?? 0) + 1
          return send({ results })
        } catch (e) {
          if (db.isTransaction) db.exec('ROLLBACK')
          throw e
        }
      }
      throw new Fault(404, 'Unknown endpoint')
    } catch (e) {
      if (res.headersSent) return res.destroy()
      if (e instanceof Fault) return send({ error: e.message }, e.status)
      send({ error: 'Storage or request failure' }, (e as any).errcode === 13 ? 507 : 500)
    }
  })
  server.on('close', () => {
    clearInterval(timer)
    db.close()
  })
  return server
}
function verify(db: DatabaseSync) {
  check(
    db.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok' &&
      !db.prepare('PRAGMA foreign_key_check').get(),
    'Damaged database',
  )
  check(
    [1, 2, 3, 4, sharedVersion].includes(Number(db.prepare('PRAGMA user_version').get()?.user_version)) &&
      db.prepare('SELECT generation FROM state').get(),
    'Unknown database',
  )
  for (const row of db.prepare('SELECT * FROM midi_blobs').iterate())
    check(sha(Buffer.from(row.content as Uint8Array)) === row.digest, 'Damaged source')
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd = 'start', target] = process.argv.slice(2)
  const file = process.env.PRAXIANO_DB || '/data/praxiano.sqlite'
  if (cmd === 'start') {
    log('starting', { service: 'praxiano-server', version: serverVersion, protocol: 2 })
    const secret = process.env.PRAXIANO_API_TOKEN_FILE
    const token = secret ? readFileSync(secret, 'utf8').trim() : process.env.PRAXIANO_API_TOKEN || ''
    const server = service(file, token, log)
    server.once('close', () => log('stopped'))
    process.once('SIGTERM', () => server.close())
    process.once('SIGINT', () => server.close())
    server.listen(8725, '0.0.0.0', () => log('ready', { version: serverVersion, port: 8725 }))
  } else if (cmd === 'backup' || cmd === 'restore') {
    const src = cmd === 'backup' ? file : target,
      dest = cmd === 'backup' ? target : file
    check(
      src && dest && !existsSync(dest) && !existsSync(dest + '-wal') && !existsSync(dest + '-shm'),
      'Choose an empty destination',
    )
    const db = new DatabaseSync(src, { readOnly: true }),
      tmp = dest + '.' + randomUUID()
    try {
      await backup(db, tmp)
      const copy = new DatabaseSync(tmp)
      try {
        verify(copy)
        if (cmd === 'restore')
          copy.exec('UPDATE state SET generation=lower(hex(randomblob(16))); UPDATE devices SET cursor=0')
        copy.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE')
      } finally {
        copy.close()
      }
      renameSync(tmp, dest)
    } finally {
      db.close()
      for (const suffix of ['', '-shm', '-wal']) rmSync(tmp + suffix, { force: true })
    }
  } else throw Error('Unknown command')
}
