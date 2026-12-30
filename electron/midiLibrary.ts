import type { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { basename, dirname, extname, join, relative, resolve, isAbsolute, sep } from 'node:path'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { scanMidiFolder } from './libraryScan'
import { songKey } from '../src/utils/songIdentity'
import { insertIndexedSong, moveIndexedSong, songPathKey, statement, type SqlStatement, type SqlRow } from '../src/practice/historySql'
import { addFolder, fileInfo, insertBlob, listMidi, midiStats, midiLibrarySchema, moveFile, pruneBlob, putFile, supportedSong } from '../src/practice/midiLibrarySql'

export function midiLibrary(db: DatabaseSync) {
  const cache = new Map<string, ReturnType<DatabaseSync['prepare']>>()
  function sql(text: string) {
    let s = cache.get(text)
    if (!s) { s = db.prepare(text); cache.set(text, s) }
    return s
  }
  function run(q: SqlStatement) { sql(q.sql).run(...q.args) }
  function atomic<T>(fn: () => T) {
    db.exec('BEGIN IMMEDIATE')
    try { const value = fn(); db.exec('COMMIT'); return value }
    catch (error) { db.exec('ROLLBACK'); throw error }
  }
  atomic(() => midiLibrarySchema.forEach(run))
  const key = (p: string) => songPathKey(resolve(p))
  function info(path: string) {
    const q = fileInfo(key(path))
    return sql(q.sql).get(...q.args) as { path: string; digest: string; size: number; mtime: number; fingerprint: string } | undefined
  }
  function read(path: string) {
    const row = sql('SELECT content FROM midi_blobs JOIN midi_files USING(digest) WHERE path_key=?').get(key(path))
    if (!row) throw Error('Song is not in the library')
    return Buffer.from(row.content as Uint8Array)
  }
  const state = () => sql('SELECT root,imported FROM midi_library_state WHERE id=1').get()
  function initialize(root: string, legacy: boolean) {
    sql('INSERT OR IGNORE INTO midi_library_state VALUES(1,?,?)').run(resolve(root), legacy ? 0 : 1)
    return String(state()!.root)
  }
  function root() {
    const row = state()
    if (!row) throw Error('Library is not initialized')
    return String(row.root)
  }
  function inside(path: string, parent = root()) {
    const rel = relative(parent, path)
    return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
  }
  function files(parent = root()) {
    return sql(listMidi().sql).all().map(row => String(row.path)).filter(p => inside(p, parent))
      .map(path => ({ path, name: basename(path) })).sort((a,b) => a.name.localeCompare(b.name))
  }
  function directories() {
    return sql('SELECT path FROM midi_folders').all().map(row => String(row.path))
  }
  function folderExists(path: string) {
    return !!sql('SELECT 1 FROM midi_folders WHERE path_key=?').get(key(path))
  }
  function folder(path: string) {
    const base = root()
    if (!inside(path, base)) throw Error('Outside library')
    for (let p = resolve(path); key(p) !== key(base); p = dirname(p)) {
      if (folderExists(p)) break
      if (info(p)) throw Error('A song already uses that name')
      run(addFolder(key(p), p))
    }
  }
  function store(path: string, bytes: Uint8Array, replace = false, modified = Date.now()) {
    path = resolve(path)
    if (!supportedSong.test(path) || !bytes.length || !inside(path)) throw Error('Invalid library file')
    const digest = createHash('sha256').update(bytes).digest('hex')
    const ext = extname(path), stem = path.slice(0, -ext.length)
    let prev = info(path)
    for (let n = 2; !replace && (prev || folderExists(path)); n++) {
      if (prev?.digest === digest) return prev.path
      path = stem + ' (' + n + ')' + ext
      prev = info(path)
    }
    if (folderExists(path)) throw Error('Folder already exists')
    folder(dirname(path))
    sql(insertBlob).run(digest, bytes)
    const fingerprint = songKey(Uint8Array.from(bytes).buffer)
    run(putFile(key(path), path, digest, bytes.length, Math.max(Math.round(modified), (prev?.mtime ?? 0) + 1), fingerprint))
    run(insertIndexedSong(path, key(path)))
    if (prev && prev.digest !== digest) run(pruneBlob(prev.digest))
    return path
  }
  async function importFolder(source: string, legacy = false) {
    if (!(await stat(source)).isDirectory()) throw Error('Cannot open folder')
    let inaccessible = 0
    const songs = await scanMidiFolder(source, () => inaccessible++)
    const base = inside(source) ? source : join(root(), basename(source))
    let failed = 0
    // Bound both memory and the time spent holding a write transaction.
    let pending: Array<{ path: string; bytes: Buffer; mtime: number }> = []
    let size = 0
    function flush() {
      if (pending.length) atomic(() => {
        for (const f of pending) store(f.path, f.bytes, false, f.mtime)
      })
      pending = []; size = 0
    }
    for (const song of songs) {
      const path = join(base, relative(source, song.path))
      try {
        const bytes = await readFile(song.path)
        if (!bytes.length) { failed++; continue }
        pending.push({ path, bytes, mtime: (await stat(song.path)).mtimeMs })
        size += bytes.length
      } catch { failed++; continue }
      if (pending.length >= 64 || size >= 4 * 1024 * 1024) flush()
    }
    flush()
    if (legacy && !failed && !inaccessible) sql('UPDATE midi_library_state SET imported=1 WHERE id=1').run()
    return { total: songs.length, failed, inaccessible }
  }
  function move(pairs: {oldPath: string; newPath: string}[], fromDir?: string, toDir?: string) {
    atomic(() => {
      if (fromDir && toDir) {
        if (!inside(toDir) || !folderExists(fromDir) || folderExists(toDir)) throw Error('Invalid destination')
        for (const path of directories().filter(p => inside(p, fromDir))) {
          const target = join(toDir, relative(fromDir, path))
          run(statement('UPDATE midi_folders SET path_key=?,path=? WHERE path_key=?', key(target), target, key(path)))
        }
      }
      for (const {oldPath, newPath} of pairs) {
        if (!info(oldPath) || !inside(newPath) || folderExists(newPath)) throw Error('Invalid song move')
        folder(dirname(newPath))
        run(moveFile(key(oldPath), key(newPath), newPath))
        moveIndexedSong(oldPath, newPath, key(oldPath), key(newPath)).forEach(run)
      }
    })
  }
  async function exportFolder(parent: string, dest: string) {
    if (!inside(parent)) throw Error('Invalid folder')
    // Always create a fresh directory. Never follow an existing destination tree.
    await mkdir(dest)
    for (const {path} of files(parent)) {
      const target = join(dest, relative(parent, path))
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, read(path), { flag: 'wx' })
    }
  }
  return {
    stats: (paths: string[]) => midiStats(paths, key, q => sql(q.sql).all(...q.args) as SqlRow[]),
    initialize, root, inside, info, read, files, folder, folderExists, directories, move, exportFolder, importFolder,
    names(dir: string) {
      const prefix = key(dir).replace(/\/$/, '') + '/'
      return sql('SELECT path FROM midi_files WHERE path_key>=? AND path_key<?')
        .all(prefix, prefix.slice(0, -1) + '0').map(row => String(row.path))
        .filter(path => key(dirname(path)) === key(dir)).map(path => basename(path))
    },
    needsImport: () => state()?.imported === 0,
    write: (path: string, bytes: Uint8Array, replace = false) => atomic(() => store(path, bytes, replace)),
    async importFile(source: string) {
      const path = inside(source) ? source : join(root(), basename(source))
      const bytes = await readFile(source)
      return atomic(() => store(path, bytes))
    },
    removeFolder(path: string) {
      if (!folderExists(path) || directories().some(p => key(p) !== key(path) && inside(p,path)) || files(path).length) return false
      return !!sql('DELETE FROM midi_folders WHERE path_key=?').run(key(path)).changes
    },
    remove(path: string) {
      atomic(() => {
        const prev = info(path)
        if (!prev) throw Error('Missing library entry')
        run(statement('DELETE FROM midi_files WHERE path_key=?', key(path)))
        run(pruneBlob(prev.digest))
      })
    },
  }
}
