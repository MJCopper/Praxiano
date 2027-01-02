import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm } from 'node:fs/promises'
import { practiceDatabase } from './practiceDatabase'
import { archive, readBackup } from '../src/practice/libraryArchive'
import { describe } from '../src/practice/songImport'
import type { LocalSong } from '../src/sync/local'

export async function runLibraryManagementTest() {
  await mobileChecks()
  const tmp = await mkdtemp(join(tmpdir(), 'manager-'))
  const db = practiceDatabase(tmp)
  const root = join(tmp, 'Library')
  const lib = db.library
  lib.initialize(root, false)
  const run = (op: string, items: unknown[] = [], extra = {}) => db.sync('manage', { op, items, ...extra })
  const midi = Buffer.from('4d546864000000060000000101e04d54726b0000000400ff2f00', 'hex')
  const row = (path: string) => ({ path, digest: lib.info(path)!.digest })
  try {
    const first = lib.write(join(root, 'One.mid'), midi)
    const second = lib.write(join(root, 'Two.mid'), midi)
    const history = {
      v: 1,
      sessions: [{ id: 1, notes: 4, takes: [{ at: 3, hand: 'R', played: [[1, 60]] }] }],
    }
    db.save(first, history)
    const next = join(root, 'Pop', 'One.mid')
    await assert.rejects(run('move', [{ ...row(first), to: '../bad.mid' }]))
    await assert.rejects(
      run('move', [
        { ...row(first), to: 'Pop/One.mid' },
        { ...row(second), to: 'Pop/One.mid' },
      ]),
    )
    assert.equal(lib.info(next), undefined)
    await run('move', [{ ...row(first), to: 'Pop/One.mid' }])
    assert.deepEqual(db.load(next), history)
    await run('copy', [{ ...row(next), to: 'Copies/One.mid' }])
    assert.equal(lib.files().length, 3)
    await run('move', [], { create: ['New/Nested'] })
    assert.ok(lib.folderExists(join(root, 'New', 'Nested')))
    await run('trash', [], { drop: 'New' })
    assert.ok(!lib.folderExists(join(root, 'New')))
    assert.ok((await run('binFolders')).includes(join(root, 'New', 'Nested')))
    await run('restore', [], { binFolder: 'New' })
    assert.ok(lib.folderExists(join(root, 'New', 'Nested')))
    await assert.rejects(run('trash', [], { drop: 'Pop' }))
    await run('trash', [row(next)], { drop: 'Pop' })
    assert.equal(lib.files().length, 2)
    assert.equal(await run('retention'), 30)
    await run('retention', [], { days: 7 })
    assert.equal(await run('retention'), 7)
    await run('expire')
    await run('trash', [], { drop: 'New' })
    await run('trash', [row(second)])
    const deleted = (await db.sync('inventory') as LocalSong[]).filter(song => song.removed)
    assert.equal(deleted.length, 2)
    await run('restore', deleted, { binFolder: '' })
    assert.deepEqual(await run('binFolders'), [])
    assert.ok(lib.folderExists(join(root, 'New', 'Nested')))
    assert.ok(lib.files().some(file => file.path === second))
    assert.ok(lib.folderExists(join(root, 'Pop')))
    assert.deepEqual(db.load(next), history)
    const lesson = { ...describe(next, row(next).digest, 'one'), title: 'New title', custom: true }
    await run('details', [{ ...row(next), lesson }])
    const [item] = await db.catalogue({ write: [{ path: next, stamp: '1' }], paths: [next] })
    assert.equal(item.title, 'New title')
    const song = (await db.sync('inventory')).find((s: LocalSong) => s.path === next)
    const data = await archive(
      [{ ...song, path: 'Pop/One.mid', absolute: next }],
      async (action, p) => {
        if (action === 'archive') return p
        if (action === 'read') return lib.read(p.path).toString('base64')
        return db.sync(action, p)
      },
      () => ({ tags: ['study'], favourite: true }),
    )
    const backup = await readBackup(data)
    const saved = backup.songs[0]
    assert.deepEqual(saved.history, history)
    assert.equal(saved.lesson?.title, 'New title')
    await run('trash', [row(next)])
    await run('purge', [row(next)])
    assert.equal(lib.info(next), undefined)
    assert.deepEqual(lib.read(second), midi)
    lib.replaceSong(next, Buffer.from(backup.bytes(saved.path), 'base64'), undefined, saved.lesson)
    await run('details', [row(next)], { history: saved.history })
    assert.deepEqual(db.load(next), history)
    await run('analyse', [row(next)])
    await assert.rejects(run('unpin', [row(next)]))
    await run('reset', [row(next)])
    assert.equal(db.load(next), null)
  } finally {
    db.close()
    await rm(tmp, { recursive: true, force: true })
  }
  return 0
}

async function mobileChecks() {
  const { DatabaseSync } = await import('node:sqlite')
  const { mobileMidiLibrary } = await import('../src/platform/android/midiLibrary')
  const { historySchema } = await import('../src/practice/historySql')
  const { midiLibrarySchema } = await import('../src/practice/midiLibrarySql')
  const { librarySchema } = await import('../src/practice/librarySql')
  const { catalogSchema } = await import('../src/practice/catalogSql')
  const { localSync, syncSchema } = await import('../src/sync/local')
  const db = new DatabaseSync(':memory:')
  try {
    for (const command of [
      ...historySchema,
      ...librarySchema,
      ...catalogSchema,
      ...midiLibrarySchema,
      ...syncSchema,
    ])
      db.exec(command.sql)
    async function query(q: import('../src/practice/historySql').SqlStatement) {
      assert.ok(q.sql.startsWith('SELECT '))
      return db.prepare(q.sql).all(...q.args) as import('../src/practice/historySql').SqlRow[]
    }
    async function batch(
      commands: (import('../src/practice/historySql').SqlStatement & { blobIndex?: number })[],
    ) {
      db.exec('BEGIN')
      try {
        for (const q of commands) {
          assert.match(q.sql, /^(INSERT|DELETE|UPDATE) /)
          db.prepare(q.sql).run(
            ...q.args.map((a, i) => (q.blobIndex === i ? Buffer.from(String(a), 'base64') : a)),
          )
        }
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    }
    const mobile = mobileMidiLibrary(query, batch)
    const local = localSync(query, batch, () => '/Library', true)
    const path = '/Library/Pop/One.mid'
    await mobile.save(path, 'TVRoZA==')
    const [one] = await local('inventory')
    await local('manage', { op: 'move', items: [{ ...one, to: 'Pop/Study/One.mid' }] })
    const [moved] = await local('inventory')
    assert.equal(moved.local, one.local)
    assert.equal(moved.path, '/Library/Pop/Study/One.mid')
    await local('manage', { op: 'trash', drop: 'Pop', items: [moved] })
    assert.equal((await mobile.files()).length, 0)
    await local('manage', { op: 'restore', items: [moved], binFolder: 'Pop' })
    assert.equal((await mobile.files())[0].path, moved.path)
    await local('manage', { op: 'trash', items: [moved] })
    db.exec('UPDATE midi_bin SET removed=1')
    await local('manage', { op: 'retention', days: 0 })
    await local('manage', { op: 'expire' })
    assert.equal((await local('inventory')).length, 1)
    await local('manage', { op: 'retention', days: 30 })
    await local('manage', { op: 'expire' })
    assert.equal((await local('inventory')).length, 0)
  } finally {
    db.close()
  }
}
