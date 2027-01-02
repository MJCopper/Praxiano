import { fingerprint, migrateAgreements } from './agreement'
import { hydrateMobile, recordSchema, migrateRecords, typedWrites } from '../practice/records'
import type { SqlStatement } from '../practice/historySql'
import { folders, newReport, verifyFiles } from './diagnostics'
import type { LocalSong } from './local'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { historySchema, type SqlRow } from '../practice/historySql'
import { midiLibrarySchema } from '../practice/midiLibrarySql'
import { localSync, syncSchema } from './local'

export async function runSyncCountsTest() {
  assert.equal(folders(['a/b.mid', 'a/c/b.mid', 'a/c/d.mid', 'z.mid']), 2)
  const report = newReport()
  const songs = ['A.mid', 'B.mid', 'C.mid'].map((path, i) => ({ path, digest: i ? 'aa' : 'bb' }) as LocalSong)
  await verifyFiles(
    report,
    songs,
    [],
    async (song) => {
      if (song.path === 'A.mid') throw Error('Missing')
      return song.path === 'B.mid' ? 'damaged' : song.digest
    },
    async () => [],
  )
  assert.equal(report.items.duplicate?.length, 1)
  assert.equal(report.items.integrity?.length, 2)
  const abort = new AbortController()
  abort.abort()
  await assert.rejects(
    verifyFiles(
      newReport(),
      songs,
      [],
      async () => '',
      async () => [],
      abort.signal,
    ),
  )
  const db = new DatabaseSync(':memory:')
  try {
    for (const { sql } of [...historySchema, ...midiLibrarySchema, ...syncSchema]) db.exec(sql)
    db.exec("INSERT INTO training_attempts VALUES ('a', 1, 'scale', '{}')")
    const sync = localSync(
      ({ sql, args }) => {
        // PraxianoPracticeDbPlugin.query checks this prefix before calling SQLite.
        assert.ok(sql.trim().startsWith('SELECT '), 'Android rejected the query prefix')
        return db.prepare(sql).all(...args) as SqlRow[]
      },
      (commands) => {
        for (const { sql, args } of commands) db.prepare(sql).run(...args)
      },
    )
    db.exec(
      "CREATE TABLE sync_remote(kind TEXT,id TEXT,data TEXT); INSERT INTO sync_remote VALUES('song','old','{}')",
    )
    db.exec("INSERT INTO songs(id,path,path_key,name) VALUES(21,'Old.mid','old.mid','Old')")
    db.exec('CREATE TABLE sync_base(key TEXT PRIMARY KEY,data TEXT)')
    const legacy = db.prepare('INSERT INTO sync_base VALUES(?,?)')
    for(let i=0;i<100;i++) legacy.run('unknown:'+i,'{}')
    legacy.run('marks:damaged','{')
    db.prepare("INSERT INTO sync_base VALUES('song:21',?)").run(
      JSON.stringify({
        id: 'stable',
        version: 9,
        path: 'Old.mid',
        digest: 'old',
        lesson: { title: 'Before' },
      }),
    )
    db.exec(
      'CREATE TABLE sync_song_base(song_id INTEGER PRIMARY KEY,version INTEGER,path TEXT,digest TEXT,deleted INTEGER,prior_metadata TEXT)',
    )
    db.exec("INSERT INTO songs(id,path,path_key,name) VALUES(22,'Second.mid','second.mid','Second')")
    db.exec("INSERT INTO song_identity VALUES(22,'second')")
    db.prepare("INSERT INTO sync_song_base VALUES(22,5,'Second.mid','digest',0,?)").run(
      JSON.stringify({ artist: 'Artist', title: 'Second' }),
    )
    const marks = {
      song: 'stable',
      digest: 'old',
      favourite: true,
      tags: ['Saved'],
      hands: { manual: { 0: 'L' } },
    }
    db.prepare("INSERT INTO sync_base VALUES('marks:stable',?)").run(JSON.stringify(marks))
    for (let pass = 0; pass < 2; pass++) {
      const migration = migrateAgreements()
      let step = migration.next()
      while (!step.done) {
        if (Array.isArray(step.value)) {
          for (const { sql, args } of step.value) db.prepare(sql).run(...args)
          step = migration.next([])
        } else step = migration.next(db.prepare(step.value.sql).all(...step.value.args) as SqlRow[])
      }
    }
    const links = Object.fromEntries((await sync('bases')).map((r: any) => [r.key, r.data]))
    assert.equal(links['song:22'].signature, fingerprint({ title: 'Second', artist: 'Artist' }))
    assert.equal(links['marks:stable'].signature, fingerprint(marks))
    assert.equal(links['marks:stable'].hadHands, true)
    assert(!JSON.stringify(links).includes('Saved'))
    assert.equal(db.prepare('SELECT count(*) n FROM sync_song_base').get()?.n, 0)
    const old = links['song:21']
    assert.equal(old.id, 'stable')
    assert.equal(old.signature, fingerprint({ title: 'Before' }))
    assert.equal(
      db.prepare("SELECT version FROM sync_agreement WHERE kind='song' AND uid='stable'").get()?.version,
      9,
    )
    assert.equal(db.prepare('SELECT count(*) AS n FROM sync_base').get()?.n, 101)
    // Simulate a pre-upgrade phone without JSON extensions. The bridge
    // accepts only plain SELECT and bounded batches of DDL/DML.
    const exec = (commands: SqlStatement[]) => {
      for (const { sql, args } of commands.flatMap(typedWrites)) {
        assert.match(sql, /^(INSERT |UPDATE |DELETE |CREATE (TABLE|INDEX) IF NOT EXISTS )/)
        assert(args.length <= 999)
        db.prepare(sql).run(...args)
      }
    }
    const raw = ({ sql, args }: SqlStatement) => {
      assert(sql.startsWith('SELECT '))
      return db.prepare(sql).all(...args) as SqlRow[]
    }
    // Emulate an older index with redundant score columns.
    for (const col of ['hand', 'mode', 'wait', 'speed', 'from_bar', 'to_bar', 'hits', 'misses', 'extras'])
      db.exec('ALTER TABLE takes ADD COLUMN ' + col + ' INTEGER')
    exec(recordSchema)
    const take = {
      at: 12,
      hand: 'L',
      speed: 90,
      realSec: 4.5,
      counts: { hit: 3 },
      bars: [[2, 3, 0, 0, 0, 0]],
      syncId: 'abc',
    }
    const progress = { cue: 8, ready: false, marks: { bar: 'completed' }, tempoRule: { start: 20 } }
    db.prepare('INSERT INTO sessions VALUES(21,0,?,1)').run(JSON.stringify({ id: 5, notes: 3 }))
    db.prepare('INSERT INTO takes(song_id,session_position,position,data) VALUES(21,0,0,?)').run(
      JSON.stringify(take),
    )
    db.prepare('INSERT INTO lesson_checkpoints VALUES(21,42,?)').run(JSON.stringify(progress))
    db.prepare('UPDATE training_attempts SET data=?').run(
      JSON.stringify({
        id: 'a',
        exercise: 'scale',
        clean: true,
        source: { path: 'Old.mid', bar: 1 },
        timing: { errors: [3, 2] },
      }),
    )
    db.exec('UPDATE takes SET hits=9')
    for (let pass = 0; pass < 2; pass++) {
      const migration = migrateRecords()
      let step = migration.next()
      while (!step.done) {
        if (Array.isArray(step.value)) {
          exec(step.value)
          step = migration.next([])
        } else step = migration.next(raw(step.value))
      }
    }
    for (const [table, expected] of [
      ['takes', take],
      ['lesson_checkpoints', progress],
    ] as const) {
      const rows = raw({ sql: 'SELECT data FROM ' + table, args: [] })
      assert.match(String(rows[0].data), /^@r:/)
      assert.deepEqual(JSON.parse(String((await hydrateMobile(rows, raw))[0].data)), expected)
    }
    assert.equal(db.prepare('SELECT path FROM working_attempt_sources').get()?.path, 'Old.mid')
    assert.equal(db.prepare('SELECT count(*) n FROM working_takes').get()?.n, 1)
    assert.equal(db.prepare('SELECT hits FROM takes').get()?.hits, null)
    assert.equal(db.prepare('SELECT hit FROM working_takes').get()?.hit, 3)
    db.exec('DELETE FROM takes; DELETE FROM lesson_checkpoints')
    const details = await sync('details')
    assert.ok(details.database > 0)
    assert.equal(details.seconds, 0)
    assert.equal(details.practised, 0)
    const snapshot = { at: 123, counts: { song: 5, take: 4, checkpoint: 2, attempt: 3 } }
    await sync('set', { key: 'cursor', value: JSON.stringify({ snapshot }) })
    const [device, cursor] = await Promise.all([sync('counts'), sync('meta', { key: 'cursor' })])
    assert.deepEqual({ ...device }, { song: 0, take: 0, checkpoint: 0, attempt: 1 })
    assert.deepEqual(JSON.parse(cursor).snapshot, snapshot)
    const events = [
      {
        kind: 'song',
        id: 'a',
        seq: 1,
        version: 1,
        data: { path: 'Pop/Study.mid', digest: 'a', lesson: { artist: 'Artist', title: 'Study' } },
      },
      {
        kind: 'marks',
        id: 'a',
        seq: 2,
        version: 1,
        data: { song: 'a', tags: ['blues'], hands: { manual: { 1: 'R' } } },
      },
      {
        kind: 'take',
        id: 't',
        seq: 3,
        version: 1,
        data: {
          song: 'a',
          session: 42,
          take: {
            hand: 'R',
            counts: { hit: 5 },
            bars: Array.from({ length: 101 }, (_, i) => [i, 1, 0, 0, 0, 0]),
          },
        },
      },
    ]
    await sync('page', { clear: true, events, cursor: { after: 3 } })
    assert.equal(db.prepare('SELECT count(*) AS n FROM sync_remote').get()?.n, 0)
    assert.deepEqual(
      (await sync('remote'))
        .map((r: any) => r.data)
        .sort((a: any, b: any) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
      events.map((r) => r.data).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    )
    db.exec('UPDATE shared_takes SET hit=8; UPDATE shared_bars SET hit=7 WHERE position=0')
    const read = (await sync('remote')).find((r: any) => r.kind === 'take')
    assert.equal(read.data.take.counts.hit, 8)
    assert.equal(read.data.take.bars[0][1], 7)
    db.exec('UPDATE shared_takes SET hit=5')
    assert.equal(db.prepare('SELECT title FROM shared_songs').get()?.title, 'Study')
    assert.equal(db.prepare('SELECT hit FROM shared_takes').get()?.hit, 5)
    assert.equal(db.prepare('SELECT count(*) AS n FROM shared_bars').get()?.n, 101)
    await sync('page', {
      events: [
        { kind: 'marks', id: 'a', seq: 4, version: 2, data: { song: 'a', tags: [] } },
        { kind: 'reset', id: 'a', seq: 5, version: 1, data: { song: 'a', confirm: true } },
      ],
      cursor: { after: 5 },
    })
    assert.equal(db.prepare('SELECT count(*) AS n FROM shared_hands').get()?.n, 0)
    assert.equal(db.prepare('SELECT count(*) AS n FROM shared_tags').get()?.n, 0)
    assert.equal((await sync('sharedCounts')).take, 0)
    await sync('disconnect')
    assert.equal(db.prepare('SELECT count(*) AS n FROM sync_base').get()?.n, 0)
    assert.equal(db.prepare('SELECT count(*) AS n FROM shared_bars').get()?.n, 0)
    assert.equal((await sync('counts')).attempt, 1)
  } finally {
    db.close()
  }
  return 0
}
