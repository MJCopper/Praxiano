import { describe, planImports } from '../src/practice/songImport'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { practiceDatabase } from './practiceDatabase'
import { historySchema, type SqlRow } from '../src/practice/historySql'
import { midiLibrarySchema } from '../src/practice/midiLibrarySql'
import { mobileMidiLibrary } from '../src/platform/android/midiLibrary'

export async function runMidiLibraryTest() {
  // Older clients indexed songs by their own folder layout, without a manifest.
  const prior = { path: 'C:\\Library\\Pop\\Artist - Song - Easy.mid', digest: 'old' }
  const incoming = { path: 'C:\\Library\\Lessons\\Pop\\Artist - Song - Medium.mid', digest: 'new' }
  assert.equal(planImports([incoming], [prior]).summary.added, 1, 'separate levels are not revisions')
  const identified = (f: typeof prior) => ({...f, lesson: describe(f.path,f.digest,'study')})
  const relocated = planImports([identified(incoming)], [identified(prior)])
  assert.equal(relocated.summary.renamed, 1)
  assert.equal(relocated.plans[0].source, incoming.path)
  assert.equal(relocated.plans[0].path, prior.path.replace('Easy', 'Medium'))
  assert.equal(planImports([{ ...incoming, path: incoming.path.replace('Medium','Simple') }], [prior]).summary.added, 1)
  assert.equal(planImports([incoming], [prior, { ...prior, path: prior.path.replace('Pop','Other') }]).plans[0].match, undefined)
  const root = await mkdtemp(join(tmpdir(), 'praxiano-midi-'))
  const source = join(root, 'songs'), data = join(root, 'data')
  const song = join(source, 'A.mid'), renamed = join(source, 'New', 'B.mid')
  const bytes = Buffer.from('4d546864000000060000000101e04d54726b0000000400ff2f00', 'hex')
  const sung = Buffer.from('4d546864000000060000000101e04d54726b0000002c' + '00ff050161'.repeat(8) + '00ff2f00', 'hex')
  const history = { v: 1, sessions: [{ id: 1, notes: 2, takes: [] }] }
  let store = practiceDatabase(data)
  try {
    await mkdir(source)
    await writeFile(song, bytes)
    const lib = store.library
    lib.initialize(source, true)
    store.save(song, history)
    const empty = join(source, 'Empty.mid')
    await writeFile(empty, '')
    assert.equal((await lib.importFolder(source, true)).failed, 1)
    assert.ok(lib.needsImport())
    await rm(empty)
    await lib.importFolder(source, true)
    assert.ok(!lib.needsImport())
    assert.equal(lib.files().length, 1)
    assert.deepEqual((await lib.stats([empty, song, song.toUpperCase()])).map(r => r.path), [song, song.toUpperCase()])
    assert.equal(lib.write(song, bytes), song)
    const other = Buffer.from(bytes)
    other[13] = 128
    assert.equal(lib.write(song, other), join(source, 'A (2).mid'))
    assert.throws(() => lib.write(join(root, 'outside.mid'), bytes))
    const external = join(root, 'outside.mid')
    await writeFile(external, bytes)
    const imported = await lib.importFile(external)
    assert.equal(imported, join(source, 'outside.mid'))
    await rm(external)
    assert.deepEqual(lib.read(imported), bytes)
    const lessons = join(root, 'Lessons')
    await mkdir(lessons)
    const first = 'Study - Easy.mid', second = 'Study - Hard.mid'
    await writeFile(join(lessons, first), bytes)
    await lib.importFolder(lessons, false, async summary => {
      assert.equal(summary.added, 1)
      return 'update'
    })
    const original = join(source,'Lessons',first), updated = join(source,'Lessons',second)
    store.save(original, history)
    await rm(join(lessons, first))
    await writeFile(join(lessons, second), other)
    const oldLesson = (await store.sync('inventory')).find((s: {path:string}) => s.path === original).lesson
    await writeFile(join(lessons,'Lessons.json'), JSON.stringify({ version: 1, lessons: [
      { ...oldLesson, path: second, difficulty: 'Hard' },
    ] }))
    await lib.importFolder(lessons, false, async summary => {
      assert.equal(summary.renamed, 1)
      return 'skip'
    })
    assert.deepEqual(lib.read(original), bytes)
    await lib.importFolder(lessons, false, async () => 'update')
    assert.equal(lib.info(original), undefined)
    assert.deepEqual(lib.read(updated), other)
    assert.deepEqual(store.load(updated), history)
    await writeFile(join(lessons, second), bytes)
    await lib.importFolder(lessons, false, async () => 'cancel')
    assert.deepEqual(lib.read(updated), other)
    await lib.importFolder(lessons, false, async () => 'update')
    assert.deepEqual(lib.read(updated), bytes)
    assert.deepEqual(store.load(updated), history)
    await writeFile(join(lessons, second), 'invalid MIDI')
    const invalid = await lib.importFolder(lessons, false, async () => 'update')
    assert.equal(invalid.failed, 1)
    assert.deepEqual(lib.read(updated), bytes)
    await writeFile(join(lessons, second), other)
    await lib.importFolder(lessons, false, async () => 'both')
    assert.deepEqual(lib.read(updated), bytes)
    const extra = join(source, 'Lessons', 'Study - Hard (2).mid')
    assert.deepEqual(lib.read(extra), other)
    lib.remove(extra)
    const alternate = join(root,'Revised lessons')
    await mkdir(alternate)
    await writeFile(join(alternate, second), other)
    await writeFile(join(alternate, 'Lessons.json'), await readFile(join(lessons, 'Lessons.json')))
    await lib.importFolder(alternate, false, async summary => {
      assert.equal(summary.changed, 1)
      assert.equal(summary.added, 0)
      return 'update'
    })
    assert.deepEqual(lib.read(updated), other)
    assert.deepEqual(store.load(updated), history)
    assert.equal(lib.info(join(source,'Revised lessons',second)), undefined)
    lib.remove(updated)
    const copy = lib.write(join(source, 'copy.mid'), bytes)
    const inspect = new DatabaseSync(join(data, 'history.sqlite'), { readOnly: true })
    try {
      assert.equal(inspect.prepare("SELECT count(*) AS n FROM midi_blobs WHERE typeof(content)='blob'").get()?.n, 2)
      lib.remove(copy)
      lib.move([{ oldPath: song, newPath: renamed }])
      assert.deepEqual(lib.names(join(source, 'New')), ['B.mid'])
      assert.deepEqual(lib.paths(join(source, 'New')), [renamed])
      assert.deepEqual(lib.paths(join(source, 'Ne')), [], 'a folder prefix is not a parent')
      assert.equal(lib.removeFolder(join(source, 'New')), false)
      assert.deepEqual(lib.paths(join(source, 'New')), [renamed])
      const moved = join(source, 'Moved', 'B.mid')
      lib.move([{ oldPath: renamed, newPath: moved }], join(source, 'New'), join(source, 'Moved'))
      assert.ok(!lib.folderExists(join(source, 'New')))
      assert.deepEqual(await readFile(song), bytes)
      await rename(source, join(root, 'offline'))
      store.close()
      store = practiceDatabase(data)
      assert.equal(store.library.initialize(root, false), source)
      assert.deepEqual(store.library.read(moved), bytes)
      assert.deepEqual(store.load(moved), history)
      const out = join(root, 'export')
      await store.library.exportFolder(source, out)
      assert.deepEqual(await readFile(join(out, 'Moved', 'B.mid')), bytes)
      await assert.rejects(store.library.exportFolder(source, out))
      const vocal = store.library.write(join(source, 'Voice.mid'), sung)
      assert.equal(store.library.files().find(f => f.path === vocal)?.lyrics, true)
      const renamedVocal = join(source, 'New Voice.mid')
      store.library.move([{ oldPath: vocal, newPath: renamedVocal }])
      assert.equal(store.library.files().find(f => f.path === renamedVocal)?.lyrics, true)
      store.library.write(renamedVocal, bytes, true)
      assert.equal(store.library.files().find(f => f.path === renamedVocal)?.lyrics, false)
      const pack = join(root, 'Catalogue')
      await mkdir(join(pack, 'Classical', 'Studies'), { recursive: true })
      const track = 'Classical/Studies/Exercise.mid'
      await writeFile(join(pack, track), bytes)
      await writeFile(join(pack, 'Lessons.json'), JSON.stringify({ version: 1, lessons: [
        { ...oldLesson, id: crypto.randomUUID(), path: track },
      ] }))
      const target = join(source, track)
      await store.library.importFolder(pack, false, async () => 'update')
      assert.deepEqual(store.library.read(target), bytes)
      assert.equal(store.library.info(join(source, 'Catalogue', track)), undefined)
      store.save(target, history)
      await store.library.importFolder(pack, false, async summary => {
        assert.equal(summary.unchanged, 1)
        return 'update'
      })
      assert.deepEqual(store.load(target), history)
      assert.equal(inspect.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok')
    } finally { inspect.close() }
  } finally {
    store.close()
    await rm(root, { recursive: true, force: true })
  }

  const db = new DatabaseSync(':memory:')
  try {
    for (const q of [...historySchema, ...midiLibrarySchema]) db.prepare(q.sql).run(...q.args)
    let queries = 0
    const mobile = mobileMidiLibrary(async q => {
      queries++
      return db.prepare(q.sql).all(...q.args).map(row =>
        Object.fromEntries(Object.entries(row).map(([key,v]) =>
          [key, v instanceof Uint8Array ? Buffer.from(v).toString('base64') : v])) as SqlRow)
    }, async commands => {
      db.exec('BEGIN')
      try {
        for (const q of commands) db.prepare(q.sql).run(...q.args.map((v,i) =>
          q.blobIndex === i ? Buffer.from(String(v), 'base64') : v))
        db.exec('COMMIT')
      } catch (error) { db.exec('ROLLBACK'); throw error }
    })
    const path = '/Library/A.mid', dest = '/Library/B.mid'
    const large = Buffer.concat([bytes, Buffer.alloc(2100001, 255)]).toString('base64')
    await mobile.save(path, large)
    assert.ok((await mobile.save(path, large)).existing)
    const alt = await mobile.save(path, bytes.toString('base64'))
    assert.equal(alt.path, '/Library/A (2).mid')
    queries = 0
    assert.equal(await mobile.read(alt.path), bytes.toString('base64'))
    assert.equal(queries, 1)
    queries = 0
    const requested = [alt.path, path.toLowerCase(), ...Array(128).fill(path)]
    const stats = await mobile.stats(requested)
    assert.equal(queries, 2)
    assert.deepEqual(stats.map(row => row.path), [alt.path, ...Array(128).fill(path)])
    assert.equal(stats[0].size, bytes.length)
    await mobile.move(path, dest)
    await mobile.remove(alt.path)
    assert.equal(await mobile.read(dest), large)
    assert.equal(await mobile.read(path), null)
    assert.equal(db.prepare('SELECT count(*) AS n FROM midi_blobs').get()?.n, 1)
    const previous = { from: dest, digest: String((await mobile.info(dest))!.digest) }
    await mobile.save(path, bytes.toString('base64'), 1, { previous })
    assert.equal(await mobile.read(dest), null)
    assert.equal(await mobile.read(path), bytes.toString('base64'))
    await assert.rejects(mobile.save(path, large, 1, { previous }), /exists/)
    assert.equal(db.prepare('SELECT count(*) AS n FROM midi_revisions').get()?.n, 1)
    const vocal = '/Library/Voice.kar'
    await mobile.save(vocal, sung.toString('base64'))
    assert.equal((await mobile.files()).find(f => f.path === vocal)?.lyrics, true)
    db.exec('UPDATE midi_lyrics SET version=-1')
    assert.equal((await mobile.files()).find(f => f.path === vocal)?.lyrics, undefined)
    db.exec('DELETE FROM midi_lyrics')
    assert.equal((await mobile.files()).find(f => f.path === vocal)?.lyrics, undefined)
    assert.equal((await mobile.checkLyrics(vocal))?.lyrics, true)
    assert.equal((await mobile.files()).find(f => f.path === vocal)?.lyrics, true)
  } finally { db.close() }
  return 0
}
