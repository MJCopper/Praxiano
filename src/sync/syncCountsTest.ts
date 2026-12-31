import { folders, newReport, verifyFiles } from './diagnostics'
import type { LocalSong } from './local'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { historySchema, type SqlRow } from '../practice/historySql'
import { midiLibrarySchema } from '../practice/midiLibrarySql'
import { localSync, syncSchema } from './local'

export async function runSyncCountsTest() {
  assert.equal(folders(['a/b.mid','a/c/b.mid','a/c/d.mid','z.mid']),2)
  const report = newReport()
  const songs = ['A.mid','B.mid','C.mid'].map((path,i) => ({path,digest:i ? 'aa' : 'bb'} as LocalSong))
  await verifyFiles(report,songs,[],async song => {
    if (song.path === 'A.mid') throw Error('Missing')
    return song.path === 'B.mid' ? 'damaged' : song.digest
  },async () => [])
  assert.equal(report.items.duplicate?.length,1)
  assert.equal(report.items.integrity?.length,2)
  const abort = new AbortController()
  abort.abort()
  await assert.rejects(verifyFiles(newReport(),songs,[],async () => '',async () => [],abort.signal))
  const db = new DatabaseSync(':memory:')
  try {
    for (const { sql } of [...historySchema, ...midiLibrarySchema, ...syncSchema]) db.exec(sql)
    db.exec("INSERT INTO training_attempts VALUES ('a', 1, 'scale', '{}')")
    const sync = localSync(({ sql, args }) => {
      // PraxianoPracticeDbPlugin.query checks this prefix before calling SQLite.
      assert.ok(sql.trim().startsWith('SELECT '), 'Android rejected the query prefix')
      return db.prepare(sql).all(...args) as SqlRow[]
    }, commands => {
      for (const { sql, args } of commands) db.prepare(sql).run(...args)
    })
    const details = await sync('details')
    assert.ok(details.database > 0)
    assert.equal(details.seconds, 0)
    assert.equal(details.practised, 0)
    const snapshot = { at: 123, counts: { song: 5, take: 4, checkpoint: 2, attempt: 3 } }
    await sync('set', { key: 'cursor', value: JSON.stringify({ snapshot }) })
    const [device, cursor] = await Promise.all([sync('counts'), sync('meta', { key: 'cursor' })])
    assert.deepEqual({ ...device }, { song: 0, take: 0, checkpoint: 0, attempt: 1 })
    assert.deepEqual(JSON.parse(cursor).snapshot, snapshot)
  } finally {
    db.close()
  }
  return 0
}
