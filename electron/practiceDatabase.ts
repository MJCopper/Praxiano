import {hydrateSync,recordWriter,recordSchema,migrateRecords} from '../src/practice/records'
import { backfillArrangements, missingArrangements } from '../src/practice/arrangements'
import { describe as describeSong } from '../src/practice/songImport'
import {localSync,syncSchema} from '../src/sync/local'
import { midiLibrary } from './midiLibrary'
import {migrateCatalogue,catalogSchema,courseYear,catalogue,type Request as CatalogRequest} from '../src/practice/catalogSql'
import { DatabaseSync, backup } from 'node:sqlite'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { songKey } from '../src/utils/songIdentity'
import {
  sheetWrites, readSheet, trainingWrite, dashboardQueries, dashboardRows, type TrainingAttempt, type TimedCheckpoint, checkpointWrites, readCheckpoints, unpackCheckpoints, historySchema, statement, songPathKey, indexSongs, saveSongHistory, readSongHistory, unpackHistory,
  forgetSongHistory, moveIndexedSong, copySongHistory, type SqlStatement, type SqlRow,
} from '../src/practice/historySql'
import { readLegacyPractice, type PracticeStoreOptions } from './practiceHistory'

import {
  librarySchema, migrateLibrary, readLibraryPrefs, unpackLibraryPrefs, putPrefs, deleteOtherPrefs,
  readFileEvents, unpackFileEvents, fileEventWrites, readHandCache, unpackHandCache,
  readHandReadings, readHandScans, unpackHandReadings, unpackHandScans, putHandCache, clearHandCache, readFileSignatures, unpackFileSignatures, updateFileSignatures,
  clearLibraryData, type LegacyLibrary, type LibraryPrefs, type FileEvent, type HandCache, type FileSignatures,
} from '../src/practice/librarySql'
import type { LibraryPart } from '../src/utils/resetPrefs'

type DatabaseOptions = PracticeStoreOptions & { legacyLibrary?: () => LegacyLibrary; legacyPrefs?: () => LibraryPrefs; legacyTranslations?: () => Record<string, unknown> }

function readFingerprint(path: string): string | null {
  try {
    const bytes = readFileSync(path)
    return songKey(Uint8Array.from(bytes).buffer)
  } catch { return null }
}

export function practiceDatabase(dir: string, options: DatabaseOptions = {}) {
  mkdirSync(dir, { recursive: true })
  const db = new DatabaseSync(join(dir, 'history.sqlite'))
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000')
  // Older app versions cannot resolve typed row references. Capture the
  // original database once, before changing any tables or converting rows.
  try {
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='migrations'").get() &&
       !db.prepare("SELECT 1 FROM migrations WHERE name='compact-take-index-v1'").get()){
      const snapshot=join(dir,'history.before-compact-index.sqlite')
      if(!existsSync(snapshot))db.prepare('VACUUM INTO ?').run(snapshot)
    }
  } catch(error){ db.close();throw error }
  const library = midiLibrary(db)
  const prepared = new Map<string, ReturnType<DatabaseSync['prepare']>>()
  function prepare(sql: string) {
    let query = prepared.get(sql)
    if (!query) {
      query = db.prepare(sql)
      prepared.set(sql, query)
    }
    return query
  }
  const raw = ({ sql, args }: SqlStatement) => prepare(sql).all(...args) as SqlRow[]
  const rows=(q:SqlStatement)=>hydrateSync(raw(q),raw)
  const expand=recordWriter()
  function batch(commands: SqlStatement[]) {
    if (!commands.length) return
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const { sql, args } of expand(commands)) prepare(sql).run(...args)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  // Most saves are new takes of the same open file. Re-read its content only
  // after an edit or when another path is checked.
  let lastFingerprint: { path: string; size: number; mtime: number; key: string | null } | undefined
  const fingerprintOf = options.keyOf ?? ((path: string) => {
    try {
      const stored = library.info(path)
      if (stored) return stored.fingerprint
      const { size, mtimeMs } = statSync(path)
      if (lastFingerprint?.path === path && lastFingerprint.size === size && lastFingerprint.mtime === mtimeMs) return lastFingerprint.key
      const key = readFingerprint(path)
      lastFingerprint = { path, size, mtime: mtimeMs, key }
      return key
    } catch { return null }
  })
  const isPresent = options.exists ?? ((path: string) => !!library.info(path) || existsSync(path))

  function saveTranslations(values: Record<string, unknown>) {
    return Object.entries(values).map(([key, value]) => value === undefined
      ? statement('DELETE FROM translation_values WHERE key = ?', key)
      : statement(`INSERT OR REPLACE INTO translation_values(key, data)
        SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM translation_values WHERE key = ?1 AND data = ?2)`,
        key, JSON.stringify(value)))
  }

  let clientPrefsImported = false
  try {
    batch([...recordSchema,...syncSchema,...historySchema, ...librarySchema,...catalogSchema, statement('CREATE TABLE IF NOT EXISTS translation_values (key TEXT PRIMARY KEY, data TEXT NOT NULL)')])
    const migration=migrateRecords()
    let step=migration.next()
    while(!step.done){
      if(Array.isArray(step.value)){batch(step.value);step=migration.next([])}
      else step=migration.next(raw(step.value))
    }
    for (;;) {
      const missing = rows(missingArrangements)
      if (!missing.length) break
      batch(backfillArrangements(missing, describeSong))
    }
    const applied = new Set(rows(statement('SELECT name FROM migrations')).map(row => row.name))
    clientPrefsImported = applied.has('desktop-renderer-prefs-v1')
    function migrate(marker: string, commands: () => SqlStatement[]) {
      if (!applied.has(marker)) batch([...commands(), statement('INSERT INTO migrations(name) VALUES (?)', marker)])
    }
    migrate('desktop-json-v1', () => readLegacyPractice(dir).flatMap(entry => {
      const fingerprint = entry.fingerprint ?? options.legacyKey?.(songPathKey(entry.path)) ?? null
      return saveSongHistory(entry.path, entry.data, { time: Math.round(entry.updated), fingerprint })
    }))
    migrate('desktop-library-v1', () => migrateLibrary(options.legacyLibrary?.() ?? {}))
    migrate('desktop-prefs-v1', () => putPrefs(options.legacyPrefs?.() ?? {}, true))
    migrate('catalogue-v1',()=>migrateCatalogue(unpackLibraryPrefs(rows(readLibraryPrefs(['lessons.links','lessons.reach.v1']))),false))
    migrate('desktop-translations-v1', () => saveTranslations(options.legacyTranslations?.() ?? {}))
  } catch (error) {
    db.close()
    throw error
  }

  const snapshot = (path: string) => rows(readSongHistory(path))
  function recoverMoved(path: string): SqlRow[] | null {
    if (!isPresent(path)) return null
    const fingerprint = fingerprintOf(path)
    if (!fingerprint) return null
    const candidates = rows(statement(
      'SELECT path FROM songs WHERE fingerprint = ? AND history IS NOT NULL ORDER BY updated_at DESC', fingerprint,
    ))
    const old = candidates.find(row => !isPresent(String(row.path)))
    if (!old) return null
    batch(moveIndexedSong(String(old.path), path))
    return snapshot(path)
  }
  return {
    library,
    sync:localSync(rows,batch,library.root),
    index(songs: readonly { path: string; name: string }[]) {
      batch(indexSongs(songs))
    },
    courseYear(year:number,rules:Parameters<typeof courseYear>[2]){return courseYear(year,rows,rules)},
    catalogue(req:CatalogRequest){return catalogue(req,false,rows,batch)},
    dashboard(page = 0) {
      const [takes, attempts] = dashboardQueries(page)
      return dashboardRows(rows(takes), rows(attempts))
    },
    training(attempt: TrainingAttempt) { batch([trainingWrite(attempt)]) },
    sheet(path:string) { return rows(readSheet(songPathKey(path)))[0]?.data as string|undefined },
    saveSheet(path:string,data:unknown) { batch(sheetWrites(path,songPathKey(path),data)) },
    checkpoints(path?: string | string[]) {
      return unpackCheckpoints(rows(readCheckpoints(Array.isArray(path) ? path.map(songPathKey) : path === undefined ? undefined : songPathKey(path))))
    },
    checkpoint(path: string, data: unknown) { batch(checkpointWrites(path, data)) },
    load(path: string) {
      const current = snapshot(path)
      return unpackHistory(current.length ? current : recoverMoved(path) ?? [])
    },
    save(path: string, data: unknown, checkpoint?: TimedCheckpoint) {
      const current = snapshot(path)
      const previous = current.length ? current : recoverMoved(path) ?? []
      const commands = saveSongHistory(path, data, { previous, fingerprint: fingerprintOf(path) })
      if (checkpoint) commands.push(...checkpointWrites(path, checkpoint.progress, songPathKey(path), checkpoint.at))
      batch(commands)
    },
    forget(path: string) { batch(forgetSongHistory(path)) },
    carry(from: string, to: string) {
      if (songPathKey(from) === songPathKey(to)) return
      const canCopy = rows(statement(`SELECT 1 FROM songs
        WHERE path_key = ? AND history IS NOT NULL AND history != 'null'
        AND NOT EXISTS (SELECT 1 FROM songs WHERE path_key = ? AND history IS NOT NULL)`,
        songPathKey(from), songPathKey(to))).length
      if (canCopy) batch(copySongHistory(from, to, fingerprintOf(to)))
    },
    remap(pairs: { oldPath: string; newPath: string }[]) {
      batch(pairs.flatMap(({ oldPath, newPath }) => moveIndexedSong(oldPath, newPath)))
    },
    prefs: (keys?: readonly string[]) => unpackLibraryPrefs(rows(readLibraryPrefs(keys))),
    pref(key: string): unknown {
      const row = rows(readLibraryPrefs([key]))[0]
      return row ? JSON.parse(String(row.data)) : undefined
    },
    hasPrefs: () => rows(statement('SELECT 1 FROM library_values LIMIT 1')).length !== 0,
    savePrefs: (prefs: LibraryPrefs) => batch(putPrefs(prefs)),
    replacePrefs(next: LibraryPrefs, preserve: readonly string[] = []) {
      batch([deleteOtherPrefs([...Object.keys(next), ...preserve]), ...putPrefs(next)])
    },
    importClientPrefs(prefs: LibraryPrefs) {
      if (clientPrefsImported) return
      batch([...putPrefs(prefs, true), statement('INSERT INTO migrations(name) VALUES (?)', 'desktop-renderer-prefs-v1')])
      clientPrefsImported = true
    },
    translations: {
      read(key: string): unknown {
        const row = rows(statement('SELECT data FROM translation_values WHERE key = ?', key))[0]
        return row ? JSON.parse(String(row.data)) : undefined
      },
      write: (values: Record<string, unknown>) => batch(saveTranslations(values)),
    },
    fileLog: (path: string) => unpackFileEvents(rows(readFileEvents(songPathKey(path)))),
    appendFileLog: (path: string, event: FileEvent) => batch(fileEventWrites(path, [event])),
    handCache: () => unpackHandCache(rows(readHandCache())),
    handReadings: () => unpackHandReadings(rows(readHandReadings())),
    handScans: () => unpackHandScans(rows(readHandScans())),
    saveHandCache: (cache: HandCache) => batch(putHandCache(cache)),
    clearHandCache: () => batch(clearHandCache()),
    fileSignatures: () => unpackFileSignatures(rows(readFileSignatures())),
    updateFileSignatures(before: FileSignatures, after: FileSignatures, moves: { oldPath: string; newPath: string }[] = []) {
      batch([
        ...updateFileSignatures(before, after),
        ...moves.flatMap(({ oldPath, newPath }) => moveIndexedSong(oldPath, newPath)),
      ])
    },
    clearLibrary: (parts: LibraryPart[]) => batch(clearLibraryData(parts)),
    backup: (path: string) => backup(db, path),
    close() { db.close() },
  }
}
