import {hydrateMobile,recordWriter,typedWrites,recordSchema,migrateRecords} from '../../practice/records'
import { backfillArrangements, missingArrangements } from '../../practice/arrangements'
import { describe as describeSong } from '../../practice/songImport'
import {localSync,syncSchema} from '../../sync/local'
import { mobileMidiLibrary } from './midiLibrary'
import { midiLibrarySchema } from '../../practice/midiLibrarySql'
import {migrateCatalogue,catalogSchema,courseYear,catalogue,type Request as CatalogRequest} from '../../practice/catalogSql'
import { registerPlugin } from '@capacitor/core'
import {
  sheetWrites, readSheet, trainingWrite, dashboardQueries, dashboardRows, type TrainingAttempt, type TimedCheckpoint, checkpointWrites, readCheckpoints, unpackCheckpoints, historySchema, statement, indexSongs, saveSongHistory, planSongHistory,
  readSongHistory, unpackHistory, forgetSongHistory, type SqlStatement, type SqlRow,
} from '../../practice/historySql'

import {
  librarySchema, migrateLibrary, readLibraryPrefs, unpackLibraryPrefs, putPrefs,
  readFileEvents, unpackFileEvents, fileEventWrites, readHandCache, unpackHandCache,
  putHandCache, clearHandCache, type LegacyLibrary, type LibraryPrefs, type FileEvent, type HandCache,
} from '../../practice/librarySql'

const sqlite = registerPlugin<{
  batch(input: { statements: SqlStatement[] }): Promise<void>
  query(input: SqlStatement): Promise<{ rows: SqlRow[] }>
}>('PraxianoPracticeDb')

export function androidPracticeDatabase(legacy: () => { path: string; data: unknown }[], legacyLibrary: () => LegacyLibrary, legacyPrefs: () => LibraryPrefs) {
  let ready: Promise<void> | undefined
  let writing: Promise<unknown> = Promise.resolve()
  let recentHistory: { path: string; rows: SqlRow[] } | undefined
  function mutate<T>(action: () => Promise<T>) {
    const result = writing.then(action)
    writing = result.catch(() => {})
    return result
  }
  function initialize() {
    return ready ??= (async () => {
      await sqlite.batch({ statements: [...recordSchema,...syncSchema,...historySchema, ...librarySchema, ...catalogSchema, ...midiLibrarySchema] })
      const migration=migrateRecords()
      let step=migration.next()
      while(!step.done){
        if(Array.isArray(step.value)){
          await sqlite.batch({statements:step.value.flatMap(typedWrites)})
          step=migration.next([])
        }else step=migration.next((await sqlite.query(step.value)).rows)
      }
      for (;;) {
        const missing = await hydrateMobile((await sqlite.query(missingArrangements)).rows,raw)
        if (!missing.length) break
        await sqlite.batch({ statements: backfillArrangements(missing, describeSong) })
      }
      const applied = new Set((await sqlite.query(statement('SELECT name FROM migrations'))).rows.map(row => row.name))
      async function migrate(marker: string, commands: () => SqlStatement[]) {
        if (applied.has(marker)) return
        await sqlite.batch({ statements: [...commands().flatMap(typedWrites), statement('INSERT INTO migrations VALUES (?)', marker)] })
      }
      await migrate('android-local-storage-v1', () =>
        legacy().flatMap(entry => saveSongHistory(entry.path, entry.data, { key: entry.path, time: 0 })))
      await migrate('android-library-v1', () => migrateLibrary(legacyLibrary(), true))
      await migrate('android-prefs-v1', () => putPrefs(legacyPrefs(), true))
      if(!applied.has('catalogue-v1')){
        const prefs=unpackLibraryPrefs((await sqlite.query(readLibraryPrefs(['lessons.links','lessons.reach.v1']))).rows)
        await migrate('catalogue-v1',()=>migrateCatalogue(prefs,true))
      }
    })().catch(error => { ready = undefined; throw error })
  }

  const expand=recordWriter()
  async function batch(commands: SqlStatement[]) {
    await initialize()
    if (commands.length) await sqlite.batch({ statements: expand(commands) })
  }

  async function raw(q:SqlStatement){return (await sqlite.query(q)).rows}
  async function query(command: SqlStatement) {
    await initialize()
    return hydrateMobile(await raw(command),raw)
  }

  function rememberHistory(path: string, rows: SqlRow[]) {
    // Cap the one-song cache to avoid keeping a second large copy in the WebView.
    const bytes = rows.reduce((size, row) => size + 128
      + 2 * (String(row.data).length + (typeof row.played === 'string' ? row.played.length : 0)), 0)
    recentHistory = bytes <= 4 * 1024 * 1024 ? { path, rows } : undefined
  }

  async function historyRows(path: string) {
    return recentHistory?.path === path ? recentHistory.rows : query(readSongHistory(path, path))
  }

  const library = mobileMidiLibrary(query, batch)
  const sync=localSync(query,batch,()=>'/Library',true)
  return {
    initialize,
    sync: (action:string,input:unknown)=>mutate(async()=>{
      if(action==='apply'||action==='manage') recentHistory=undefined
      return sync(action,input)
    }),
    legacySongsImported: async () => (await query(statement("SELECT name FROM migrations WHERE name='ios-midi-v1'"))).length > 0,
    markLegacySongsImported: () => batch([statement("INSERT OR IGNORE INTO migrations VALUES ('ios-midi-v1')")]),
    songs: library.files,
    songInfo: library.info,
    songStats: library.stats,
    checkLyrics: library.checkLyrics,
    scorePlayback: library.scorePlayback,
    readSong: library.read,
    importInventory: library.inventory,
    importSong: (...args: Parameters<typeof library.save>) => mutate(() => {
      recentHistory = undefined
      return library.save(...args)
    }),
    deleteSong: (path: string) => mutate(async () => {
      recentHistory = undefined
      await sync('unpin',{path})
      await library.remove(path)
    }),
    async index(songs: readonly { path: string; name: string }[]) {
      // Each statement remains within SQLite's bind limit. Group several per
      // bridge call and transaction when scanning large libraries.
      for (let i = 0; i < songs.length; i += 1000) await batch(indexSongs(songs.slice(i, i + 1000), true))
    },
    async prefs(keys?: readonly string[]) { return unpackLibraryPrefs(await query(readLibraryPrefs(keys))) },
    savePrefs(prefs: LibraryPrefs) { return mutate(() => batch(putPrefs(prefs))) },
    async fileLog(path: string) { return unpackFileEvents(await query(readFileEvents(path))) },
    appendFileLog(path: string, event: FileEvent) {
      return mutate(() => batch(fileEventWrites(path, [event], { key: path, limit: 100 })))
    },
    async handCache() { return unpackHandCache(await query(readHandCache())) },
    saveHandCache(cache: HandCache) { return mutate(() => batch(putHandCache(cache))) },
    clearHandCache() { return mutate(() => batch(clearHandCache())) },
    courseYear(year:number,rules:Parameters<typeof courseYear>[2]){return mutate(()=>courseYear(year,query,rules))},
    catalogue(req:CatalogRequest){return mutate(()=>catalogue(req,true,query,batch))},
    dashboard(page = 0) {
      return mutate(async () => {
        const [takes, attempts] = dashboardQueries(page)
        return dashboardRows(await query(takes), await query(attempts))
      })
    },
    training(attempt: TrainingAttempt) { return mutate(() => batch([trainingWrite(attempt)])) },
    sheet(path:string) { return mutate(async()=> (await query(readSheet(path)))[0]?.data as string|undefined) },
    saveSheet(path:string,data:unknown) { return mutate(()=>batch(sheetWrites(path,path,data))) },
    checkpoints(path?: string | string[]) {
      return mutate(async () => unpackCheckpoints(await query(readCheckpoints(path))))
    },
    checkpoint(path: string, data: unknown) { return mutate(() => batch(checkpointWrites(path, data, path))) },
    load(path: string) {
      return mutate(async () => {
        const rows = await historyRows(path)
        const data = unpackHistory(rows)
        rememberHistory(path, rows)
        return data
      })
    },
    save(path: string, data: unknown, checkpoint?: TimedCheckpoint) {
      return mutate(async () => {
        const previous = await historyRows(path)
        const { commands, next } = planSongHistory(path, data, { key: path, previous, keepSnapshot: true })
        if (checkpoint) commands.push(...checkpointWrites(path, checkpoint.progress, path, checkpoint.at))
        recentHistory = undefined
        await batch(commands)
        if (next) rememberHistory(path, next)
      })
    },
    forget(path: string) {
      return mutate(() => {
        if (recentHistory?.path === path) recentHistory = undefined
        return batch(forgetSongHistory(path, path))
      })
    },
    move(from: string, to: string) {
      return mutate(() => {
        if (recentHistory?.path === from || recentHistory?.path === to) recentHistory = undefined
        return library.move(from, to)
      })
    },
  }
}
