import {hydrateSync} from '../src/practice/records'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { practiceDatabase } from './practiceDatabase'
import { practiceStore } from './practiceHistory'
import { sheetWrites, readSheet, checkpointWrites, readCheckpoints, unpackCheckpoints, dashboardQueries, dashboardRows, trainingWrite, indexSongs, moveIndexedSong, readSongHistory, saveSongHistory, planSongHistory, unpackHistory, historySchema, type SqlStatement, type SqlRow } from '../src/practice/historySql'

import { libraryPrefsFrom, startupPrefsFrom, migrateLibrary, librarySchema, putLibraryPrefs, putHandCache, readHandCache, unpackHandCache, fileEventWrites, readFileEvents, unpackFileEvents } from '../src/practice/librarySql'

const history = {
  v: 1,
  sessions: [{ id: 1, notes: 2, takes: [{
    at: 10, hand: 'R', way: 'practise', wait: true, counts: { hit: 2, missed: 0, extra: 1 },
    passage: { kind: 'loop', fromBar: 1, toBar: 2, from: 0, to: 4 },
    coverage: { complete: false, expected: 6, unreachable: 1 },
    keyboard: { low: 48, high: 72 }, played: [[0, 60, 84, 0, 0]],
  }] }],
}

export function runPracticeDatabaseTest(): number {
  const root = mkdtempSync(join(tmpdir(), 'praxiano-history-sqlite-'))
  const dir = join(root, 'practice')
  const before = join(root, 'Song.mid')
  const after = join(root, 'Renamed.mid')
  const copy = join(root, 'Variant.mid')
  writeFileSync(before, 'MThd original song')
  writeFileSync(copy, 'MThd new arrangement')
  const legacy = practiceStore(dir)
  legacy.save(before, history)

  let store: ReturnType<typeof practiceDatabase> | undefined
  try {
    const event = { type: 'rename', timestamp: 12, summary: 'Original event' }
    const nextEvent = { type: 'move', timestamp: 20, summary: 'Destination event' }
    const prefs = { queuePaths: [before], libraryFavourites: [before], language: 'en' }
    const signatures = { [before]: { size: 16, mtime: 112, key: 'abc' } }
    const handCache = { readings: [['song', 'LR']] as [string, string][], done: ['song'] }
    store = practiceDatabase(dir, {
      legacyLibrary: () => ({ prefs, logs: [[before, [event]]], signatures, handCache }),
      legacyPrefs: () => ({ language: 'en', appZoom: 90, libraryFolder: root }),
      legacyTranslations: () => ({ 'seen-ready.json': ['de'] }),
    })
    assert.equal(store.pref('appZoom'), 90)
    assert.deepEqual(store.prefs(['appZoom', 'language']), { appZoom: 90, language: 'en' })
    assert.deepEqual(store.prefs([]), {})
    assert.equal(store.hasPrefs(), true)
    assert.equal(store.pref('libraryFolder'), root)
    assert.deepEqual(store.translations.read('seen-ready.json'), ['de'])
    store.translations.write({ 'seen-ready.json': ['fr'] })
    store.importClientPrefs({ language: 'fr', devToolsUnlocked: '1' })
    assert.equal(store.pref('language'), 'en', 'the migrated desktop setting takes precedence')
    assert.equal(store.pref('devToolsUnlocked'), '1')
    assert.deepEqual(libraryPrefsFrom(store.prefs()), libraryPrefsFrom(prefs))
    assert.deepEqual(startupPrefsFrom(prefs), { language: 'en' })
    assert.deepEqual(store.fileLog(before), [event])
    assert.deepEqual(store.fileSignatures(), signatures)
    assert.deepEqual(store.handCache(), handCache)
    assert.deepEqual(store.load(before), history)
    assert.deepEqual(legacy.load(before), history, 'migration leaves the original JSON backup')
    const inspect = new DatabaseSync(join(dir, 'history.sqlite'), { readOnly: true })
    try {
      const id = inspect.prepare('SELECT id FROM songs').get()?.id
      assert.deepEqual({ ...inspect.prepare('SELECT w.hand,w.way AS mode,t.ended_at FROM takes t JOIN working_takes w ON w.id=t.data').get() }, { hand: 'R', mode: 'practise', ended_at: 10 })
      renameSync(before, after)
      store.index([{ path: after, name: 'Renamed.mid' }])
      store.appendFileLog(after, nextEvent)
      assert.deepEqual(store.load(after), history, 'an outside rename reconnects the indexed placeholder')
      assert.equal(inspect.prepare('SELECT id FROM songs').get()?.id, id, 'the rename preserves the song ID')

      assert.deepEqual(store.fileLog(after), [event, nextEvent])
      assert.deepEqual(store.fileLog(before), [])
      store.updateFileSignatures(signatures, { [after]: signatures[before] })
      assert.deepEqual(store.fileSignatures(), { [after]: signatures[before] })

      store.carry(after, copy)
      assert.deepEqual(store.load(copy), history)
      const updated = { ...history, sessions: [...history.sessions, { id: 2, notes: 1, takes: [] }] }
      store.save(copy, updated)
      const additionalTake = { ...history.sessions[0].takes[0], at: 25 }
      updated.sessions[0] = { ...updated.sessions[0], takes: [...updated.sessions[0].takes, additionalTake] }
      const snapshot = readSongHistory(copy)
      const previous = hydrateSync(inspect.prepare(snapshot.sql).all(...snapshot.args) as SqlRow[],
        q=>inspect.prepare(q.sql).all(...q.args) as SqlRow[])
      assert.equal(inspect.prepare('SELECT hand FROM working_takes LIMIT 1').get()?.hand,'R')
      assert.deepEqual(saveSongHistory(copy, unpackHistory(previous), { previous }), [], 'identical saves do not write')
      assert.equal(saveSongHistory(copy, updated, { previous }).filter(command => command.sql.startsWith('INSERT OR REPLACE INTO takes')).length, 1)
      store.save(copy, updated)
      assert.deepEqual(store.load(copy), updated)
      assert.equal(inspect.prepare('SELECT data FROM sessions WHERE position = 1').all().length, 1)
      store.save(copy, { sessions: ['legacy opaque session'] })
      assert.deepEqual(store.load(copy), { sessions: ['legacy opaque session'] })
      store.save(copy, updated)
      assert.deepEqual(store.load(copy), updated)
      updated.sessions[0] = history.sessions[0]
      store.save(copy, updated)
      assert.deepEqual(store.load(after), history, 'variants keep separate histories')
      store.forget(after)
      assert.equal(store.load(after), null)
      assert.equal(inspect.prepare('SELECT COUNT(*) AS n FROM takes').get()?.n, 1)
    } finally {
      inspect.close()
    }
    const writer = new DatabaseSync(join(dir, 'history.sqlite'))
    try {
      writer.exec(`CREATE TRIGGER fail_song_move BEFORE UPDATE OF path_key ON songs
        BEGIN SELECT RAISE(ABORT, 'move blocked'); END`)
      const renamedAgain = join(root, 'Again.mid')
      assert.throws(() => store!.updateFileSignatures({ [after]: signatures[before] }, { [renamedAgain]: signatures[before] },
        [{ oldPath: after, newPath: renamedAgain }]), /move blocked/)
      assert.deepEqual(store.fileSignatures(), { [after]: signatures[before] }, 'a failed move keeps the previous fingerprint')
      assert.deepEqual(store.fileLog(after), [event, nextEvent])
    } finally {
      writer.exec('DROP TRIGGER fail_song_move')
      writer.close()
    }
    store.clearLibrary(['playlist', 'folder'])
    assert.deepEqual(libraryPrefsFrom(store.prefs()), { libraryFavourites: [before] })
    assert.equal(store.pref('libraryFolder'), undefined)
    store.replacePrefs({}, ['libraryFavourites'])
    assert.deepEqual(store.prefs(), { libraryFavourites: [before] })
    assert.equal(store.pref('language'), undefined)
    assert.deepEqual(store.fileSignatures(), {})
    assert.deepEqual(store.handCache(), { readings: [], done: [] })
    assert.equal(store.fileLog(after).length, 2)
    store.close()
    const rerunMigration = () => { throw new Error('Migration ran twice') }
    store = practiceDatabase(dir, {
      legacyLibrary: rerunMigration,
      legacyPrefs: rerunMigration,
      legacyTranslations: rerunMigration,
    })
    store.importClientPrefs({ language: 'fr' })
    assert.equal(store.pref('language'), undefined, 'reset preferences stay reset after reopening')
    assert.deepEqual(store.translations.read('seen-ready.json'), ['fr'])
    assert.equal(store.load(before), null, 'forgotten history is never imported again')
    assert.deepEqual((store.load(copy) as typeof history).sessions[0], history.sessions[0],
      'hand, passage, partial coverage and controller range survive reopening the database')
    assert.ok(existsSync(join(dir, 'index.json')))
  } finally {
    store?.close()
    rmSync(root, { recursive: true, force: true })
  }

  // Android sends these same parameterized statements through its native bridge.
  const db = new DatabaseSync(':memory:')
  try {
    const run = (commands: SqlStatement[]) => {
      for (const { sql, args } of commands) db.prepare(sql).run(...args)
    }
    const read = (path: string) => {
      const { sql, args } = readSongHistory(path, path)
      return unpackHistory(db.prepare(sql).all(...args) as SqlRow[])
    }
    run([...historySchema, ...librarySchema])
    run(sheetWrites('source.mid','source.mid',{page:4}))
    run(moveIndexedSong('source.mid','new.mid'))
    run(sheetWrites('copy.mid','copy.mid',{page:2}))
    run(moveIndexedSong('new.mid','copy.mid'))
    for (const [key,page] of [['new.mid',4],['copy.mid',2]] as const) {
      const q=readSheet(key)
      assert.equal(db.prepare(q.sql).get(...q.args)?.data,JSON.stringify({page}))
    }
    const checkpoints = (keys?: string[]) => {
      const query = readCheckpoints(keys)
      return unpackCheckpoints(db.prepare(query.sql).all(...query.args) as SqlRow[])
    }
    run(checkpointWrites('one',{cue:1},'one',10))
    run(checkpointWrites('two',{cue:2},'two',20))
    run(checkpointWrites('two',{cue:0},'two',5))
    run(moveIndexedSong('one','two'))
    assert.deepEqual(checkpoints(),[{path:'two',progress:{cue:2}},{path:'one',progress:{cue:1}}])
    db.exec('BEGIN')
    run(moveIndexedSong('one','three'))
    db.exec('ROLLBACK')
    assert.equal(checkpoints()[1].path,'one')
    run(moveIndexedSong('one','three'))
    run(historySchema)
    assert.equal(checkpoints()[1].path,'three')
    db.exec('SAVEPOINT catalogue')
    for (let i = 0; i < 30; i++) run(checkpointWrites('later'+i,{cue:i},'later'+i,100+i))
    assert.equal(checkpoints().length,20)
    assert.deepEqual(checkpoints(['three','missing']),[{path:'three',progress:{cue:1}}])
    assert.deepEqual(checkpoints([]),[])
    assert.throws(() => readCheckpoints(Array(401).fill('x')),RangeError)
    db.exec('ROLLBACK TO catalogue; RELEASE catalogue')
    const attempt=trainingWrite({id:'1',at:1,exercise:'interval',reference:60,seed:2,low:48,high:72,length:2,bpm:80,seconds:0,clean:true})
    run([attempt,attempt])
    const first = '/Library/Case.mid', second = '/Library/case.mid', moved = '/Library/Renamed.mid'
    const different = { v: 1, sessions: [{ id: 3, notes: 8, takes: [] }] }
    run(saveSongHistory(first, history, { key: first }))
    run(saveSongHistory(second, different, { key: second }))
    const [takes,attempts]=dashboardQueries().map(q=>db.prepare(q.sql).all(...q.args) as SqlRow[])
    const dashboard=dashboardRows(takes,attempts)
    assert.equal(dashboard.attempts.length,1)
    assert.equal(dashboard.attempts[0].reference,60)
    assert.equal(dashboard.takes.length,1)
    assert.equal(dashboard.takes[0].take.played,undefined)
    const readSnapshot = (path: string) => {
      const query = readSongHistory(path, path)
      return db.prepare(query.sql).all(...query.args).map(row => ({ ...row })) as SqlRow[]
    }
    const extended = { ...history, sessions: history.sessions.map(session => ({
      ...session, takes: [...session.takes, { ...session.takes[0], at: 12, played: [[2, 62, 80, 0, 0]] }],
    })) }
    const plan = planSongHistory(first, extended, { key: first, previous: readSnapshot(first), keepSnapshot: true })
    run(plan.commands)
    assert.deepEqual(plan.next, readSnapshot(first), 'the Android save cache matches committed rows')
    const shorten = planSongHistory(first, history, { key: first, previous: plan.next, keepSnapshot: true })
    run(shorten.commands)
    assert.deepEqual(shorten.next, readSnapshot(first), 'the cache drops removed take payloads')

    const readings: [string, string][] = Array.from({ length: 4002 }, (_, i) => [String(i), 'LR'])
    const handCommands = putHandCache({ readings: [...readings, ['0', 'RL']], done: ['one', 'two', 'one'] })
    assert.ok(handCommands.every(command => command.args.length <= 999))
    run(handCommands)
    const handQuery = readHandCache()
    const hands = unpackHandCache(db.prepare(handQuery.sql).all(...handQuery.args) as SqlRow[])
    assert.equal(hands.readings.length, 4000)
    assert.deepEqual(hands.readings.at(-1), ['0', 'RL'], 'updated readings retain recency across batches')
    assert.deepEqual(hands.done, ['two', 'one'])

    const event = { type: 'test', timestamp: 5, summary: 'Android path' }
    run(migrateLibrary({ logs: [[first, [event]]] }, true))
    run(moveIndexedSong(first, moved, first, moved))
    const log = readFileEvents(moved)
    assert.deepEqual(unpackFileEvents(db.prepare(log.sql).all(...log.args) as SqlRow[]), [event])
    assert.deepEqual(read(moved), history)
    assert.deepEqual(read(second), different, 'Android paths differing only by case keep distinct histories')
    assert.deepEqual(read(first), null)
    const scanned = Array.from({ length: 501 }, (_, i) => ({ path: `/Library/${i}.mid`, name: `${i}.mid` }))
    const index = indexSongs(scanned, true)
    assert.equal(index.length, 3)
    assert.ok(index.every(command => command.args.length <= 999))
    run(index)
    run(indexSongs([{ path: second, name: 'case.mid' }], true))
    assert.deepEqual(read(second), different)

    run(putLibraryPrefs({ queuePaths: [first] }))
    run(putLibraryPrefs({ queuePaths: [first] }))
    assert.equal(db.prepare('SELECT changes() AS count').get()?.count, 0)
    run(putLibraryPrefs({ queuePaths: [second] }))
    assert.equal(db.prepare('SELECT data FROM library_values WHERE key = ?').get('queuePaths')?.data, JSON.stringify([second]))

    for (let i = 0; i < 4; i++) run(fileEventWrites(moved, [{ ...event, timestamp: i + 10 }], { key: moved, limit: 2 }))
    assert.deepEqual(unpackFileEvents(db.prepare(log.sql).all(...log.args) as SqlRow[]).map(entry => entry.timestamp), [12, 13])

  } finally {
    db.close()
  }
  return 0
}
