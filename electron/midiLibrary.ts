import {hydrateSync,typedWrites,recordSchema} from '../src/practice/records'
import { convertScore, type ScorePlayback } from '../src/utils/scoreConversion'
import { musicXmlPath, saveScoreSql, nativeMidiPath, playbackLookup, sourceIndexJoin, writtenScoreWrites, midiIndexWrites } from '../src/practice/midiLibrarySql'
import { alternative, readManifest, manifestEntry, sidecarLesson, checkReplacement, asCandidate, importInventory, lessonWrites, fileArrangement, planImports, retireRevision, revision, type ChooseImport, type Lesson, type Planned } from '../src/practice/songImport'
import type { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { basename, dirname, extname, join, relative, resolve, isAbsolute, sep } from 'node:path'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { scanMidiFolder } from './libraryScan'
import { songKey } from '../src/utils/songIdentity'
import { insertIndexedSong, moveIndexedSong, songPathKey, statement, type SqlStatement, type SqlRow } from '../src/practice/historySql'
import { folderId, addFolder, fileInfo, insertBlob, lyricsMetadata, libraryEntry, listMidi, midiStats, midiLibrarySchema, moveFile, pruneBlob, putFile, supportedSong } from '../src/practice/midiLibrarySql'

export function midiLibrary(db: DatabaseSync) {
  const cache = new Map<string, ReturnType<DatabaseSync['prepare']>>()
  function sql(text: string) {
    let s = cache.get(text)
    if (!s) { s = db.prepare(text); cache.set(text, s) }
    return s
  }
  function run(q: SqlStatement) { for(const c of typedWrites(q)) sql(c.sql).run(...c.args) }
  function readRows(q:SqlStatement) {
    const raw=(c:SqlStatement)=>sql(c.sql).all(...c.args) as import('../src/practice/historySql').SqlRow[]
    return hydrateSync(raw(q),raw)
  }
  function atomic<T>(fn: () => T) {
    db.exec('BEGIN IMMEDIATE')
    try { const value = fn(); db.exec('COMMIT'); return value }
    catch (error) { db.exec('ROLLBACK'); throw error }
  }
  atomic(() => [...recordSchema,...midiLibrarySchema].forEach(run))
  const key = (p: string) => songPathKey(resolve(p))
  function info(path: string) {
    const q = fileInfo(key(path))
    return sql(q.sql).get(...q.args) as { removed?: number; path: string; digest: string; size: number; mtime: number; fingerprint: string } | undefined
  }
  function read(path: string) {
    const row = sql(`SELECT b.content,f.digest,f.fingerprint,d.id AS indexed_id FROM midi_files f
      JOIN midi_blobs b USING(digest) ${sourceIndexJoin} WHERE path_key=?`).get(key(path))
    if (!row) throw Error('Song is not in the library')
    const bytes = Buffer.from(row.content as Uint8Array)
    if (row.indexed_id == null && nativeMidiPath.test(path)) {
      const writes = midiIndexWrites(String(row.digest), bytes, String(row.fingerprint))
      if (writes.length) atomic(() => writes.forEach(run))
    }
    return bytes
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
    const songs = []
    for (const row of readRows(listMidi())) {
      if (inside(String(row.path), parent)) songs.push(libraryEntry(row, basename))
    }
    return songs.sort((a,b) => a.name.localeCompare(b.name))
  }
  // Folder operations need paths only. In binary SQLite order the character
  // after '/' is '0', so these bounds include descendants but not siblings.
  function* descendantPaths(parent: string) {
    const prefix = key(parent).replace(/\/$/, '') + '/'
    const rows = sql('SELECT path FROM midi_files WHERE path_key>=? AND path_key<? AND path_key NOT IN (SELECT path_key FROM midi_bin)')
    for (const row of rows.iterate(prefix, prefix.slice(0, -1) + '0')) {
      const path = String(row.path)
      if (inside(path, parent)) yield path
    }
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
      run(folderId(key(p)))
    }
  }
  function saveScore(digest: string, score: ScorePlayback) {
    sql(saveScoreSql).run(digest, score.midi)
    if (score.written) writtenScoreWrites(digest, score.written, songKey(Uint8Array.from(score.midi).buffer)).forEach(run)
    run(lyricsMetadata(digest, score.midi, score.written?.events.some(e => !!e.lyrics)).command)
  }
  async function scorePlayback(path: string, digest: string) {
    if (!musicXmlPath.test(path) || info(path)?.digest !== digest) return null
    const cached = sql(`SELECT p.content ${playbackLookup}`).get(digest)
    if (cached) return Buffer.from(cached.content as Uint8Array).toString('base64')
    const score = await convertScore(read(path), 'musicxml')
    if (info(path)?.digest === digest) atomic(() => saveScore(digest, score))
    return Buffer.from(score.midi).toString('base64')
  }
  function store(path: string, bytes: Uint8Array, replace = false, modified = Date.now(), score?: ScorePlayback, metadata?: Lesson) {
    path = resolve(path)
    if (!supportedSong.test(path) || !bytes.length || !inside(path)) throw Error('Invalid library file')
    const digest = createHash('sha256').update(bytes).digest('hex')
    const ext = extname(path), stem = path.slice(0, -ext.length)
    let prev = info(path)
    if (musicXmlPath.test(path) && !score) throw Error('Import a MusicXML score instead of overwriting it with MIDI')
    if (prev?.removed) throw Error("Restore this song from the Recycle Bin first.")
    for (let n = 2; !replace && (prev || folderExists(path)); n++) {
      if (prev?.digest === digest) return prev.path
      path = stem + ' (' + n + ')' + ext
      prev = info(path)
    }
    if (folderExists(path)) throw Error('Folder already exists')
    folder(dirname(path))
    sql(insertBlob).run(digest, bytes)
    if (score) saveScore(digest, score)
    if (nativeMidiPath.test(path)) run(lyricsMetadata(digest, bytes).command)
    const fingerprint = songKey(Uint8Array.from(bytes).buffer)
    if (!score && nativeMidiPath.test(path))
      midiIndexWrites(digest, bytes, fingerprint).forEach(run)
    if (prev && prev.digest !== digest) retireRevision(key(path), prev.digest, fingerprint).forEach(run)
    run(putFile(key(path), path, digest, bytes.length, Math.max(Math.round(modified), (prev?.mtime ?? 0) + 1), fingerprint))
    run(insertIndexedSong(path, key(path)))
    if (metadata) lessonWrites(key(path), metadata).forEach(run)
    else if (!prev || prev.digest !== digest)
      fileArrangement(key(path),path,digest,score?.written?.title,score?.written?.composer).forEach(run)
    if (prev && prev.digest !== digest) run(pruneBlob(prev.digest))
    return path
  }
  function replaceSong(path: string, bytes: Uint8Array, previous?: { from: string; digest: string }, lesson?: Lesson, score?: ScorePlayback) {
    if (previous) checkReplacement(path, bytes)
    return atomic(() => {
      if (previous && info(previous.from)?.digest !== previous.digest) throw Error('The song changed while importing')
      if (!previous || key(previous.from) !== key(path)) {
        if (info(path)) throw Error('Destination already exists')
      }
      if (previous && previous.from !== path) {
        run(moveFile(key(previous.from), key(path), path))
        moveIndexedSong(previous.from, path, key(previous.from), key(path)).forEach(run)
      }
      const result = store(path, bytes, true, undefined, score)
      if (lesson) {
        if (info(path)?.digest !== lesson.digest) throw Error('Lesson checksum mismatch')
        lessonWrites(key(path), lesson).forEach(run)
      }
      return result
    })
  }
  const inventory = () => readRows(importInventory).map(asCandidate)
  async function sidecar(source: string, digest: string) {
    if (!/^file\.(midi?|kar|musicxml|xml|mxl)$/i.test(basename(source))) return
    const file = join(dirname(source), 'file.json')
    const info = await stat(file).catch(() => null)
    if (!info?.isFile() || info.size > 65536) return
    return sidecarLesson(await readFile(file, 'utf8').catch(() => undefined), source, digest)
  }
  async function importFolder(source: string, legacy = false, choose?: ChooseImport) {
    if (!(await stat(source)).isDirectory()) throw Error('Cannot open folder')
    let inaccessible = 0
    const songs = await scanMidiFolder(source, () => inaccessible++)
    let base = inside(source) ? source : join(root(), basename(source))
    let failed = 0
    const updated: string[] = []
    const moves: { oldPath: string; newPath: string }[] = []
    if (choose && songs.length) {
      const raw = await readFile(join(source, 'Lessons.json'), 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error
      })
      const manifest = readManifest(raw || undefined)
      // Catalogue paths are already relative to the library root.
      if (manifest.size && !inside(source)) base = root()
      const files: Planned[] = []
      for (const song of songs) {
        const rel = relative(source, song.path)
        const bytes = await readFile(song.path).catch(() => null)
        if (!bytes?.length) { failed++; continue }
        const digest = createHash('sha256').update(bytes).digest('hex')
        const lesson = manifestEntry(manifest.get(rel.split(sep).join('/').normalize('NFC')), digest) ?? await sidecar(song.path, digest)
        files.push({ path: join(base, rel), digest, lesson })
      }
      const { plans, summary } = planImports(files, inventory())
      const policy = await choose(summary)
      if (policy === 'cancel') return { total: 0, failed: 0, inaccessible: 0, moves, updated, cancelled: true }
      for (const file of plans) {
        const { match, path, digest } = file
        try {
          if (match && match.from === path && match.digest === digest) {
            if (file.lesson && JSON.stringify(match.lesson) !== JSON.stringify(file.lesson) &&
                info(path)?.digest === digest) atomic(() => lessonWrites(key(path), revision(file)!).forEach(run))
            continue
          }
          if (match && policy === 'skip') continue
          const bytes = await readFile(join(source, relative(base, file.source ?? path)))
          if (createHash('sha256').update(bytes).digest('hex') !== digest) throw Error('Source changed')
          const score = musicXmlPath.test(path) ? await convertScore(bytes, 'musicxml') : undefined
          if (match && policy === 'both') atomic(() => store(path, bytes, false, undefined, score, alternative(file)))
          else {
            replaceSong(path, bytes, match, revision(file), score)
            if (match && match.digest !== digest) updated.push(path)
            if (match && match.from !== path) moves.push({ oldPath: match.from, newPath: path })
          }
        } catch { failed++ }
      }
      return { total: songs.length, failed, inaccessible, moves, updated }
    }
    // Bound both memory and the time spent holding a write transaction.
    let pending: Array<{ path: string; bytes: Buffer; mtime: number; score?: ScorePlayback }> = []
    let size = 0
    function flush() {
      if (pending.length) atomic(() => {
        for (const f of pending) store(f.path, f.bytes, false, f.mtime, f.score)
      })
      pending = []; size = 0
    }
    for (const song of songs) {
      const path = join(base, relative(source, song.path))
      try {
        const bytes = await readFile(song.path)
        if (!bytes.length) { failed++; continue }
        const score = musicXmlPath.test(path) ? await convertScore(bytes, 'musicxml') : undefined
        pending.push({ path, bytes, score, mtime: (await stat(song.path)).mtimeMs })
        size += bytes.length + (score?.midi.length ?? 0)
      } catch { failed++; continue }
      if (pending.length >= 64 || size >= 4 * 1024 * 1024) flush()
    }
    flush()
    if (legacy && !failed && !inaccessible) sql('UPDATE midi_library_state SET imported=1 WHERE id=1').run()
    return { total: songs.length, failed, inaccessible, moves, updated }
  }
  function move(pairs: {oldPath: string; newPath: string}[], fromDir?: string, toDir?: string) {
    atomic(() => {
      if (fromDir && toDir) {
        if (!inside(toDir) || !folderExists(fromDir) || folderExists(toDir)) throw Error('Invalid destination')
        for (const path of directories().filter(p => inside(p, fromDir))) {
          const target = join(toDir, relative(fromDir, path))
          run(statement('UPDATE OR REPLACE folder_identity SET path_key=? WHERE path_key=?',key(target),key(path)))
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
    for (const path of Array.from(descendantPaths(parent))) {
      const target = join(dest, relative(parent, path))
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, read(path), { flag: 'wx' })
    }
  }
  return {
    checkLyrics(path: string) {
      const row = info(path)
      if (!row) return
      const { command, lyrics } = lyricsMetadata(row.digest, read(path))
      run(command)
      return { path, size: row.size, mtime: row.mtime, lyrics }
    },
    stats: (paths: string[]) => midiStats(paths, key, q => sql(q.sql).all(...q.args) as SqlRow[]),
    scorePlayback, initialize, root, inside, info, read, files, folder, folderExists, directories, move, exportFolder, importFolder,
    paths: (dir: string) => Array.from(descendantPaths(dir)),
    names(dir: string) {
      const parent = key(dir)
      const names = []
      for (const path of descendantPaths(dir)) if (key(dirname(path)) === parent) names.push(basename(path))
      return names
    },
    needsImport: () => state()?.imported === 0,
    write: (path: string, bytes: Uint8Array, replace = false) => atomic(() => store(path, bytes, replace)),
    replaceSong,
    async importBytes(path: string, bytes: Uint8Array, previous?: { from: string; digest: string }, lesson?: Lesson) {
      const score = musicXmlPath.test(path) ? await convertScore(bytes, 'musicxml') : undefined
      return replaceSong(path, bytes, previous, lesson, score)
    },
    async importFile(source: string, choose?: ChooseImport) {
      const path = inside(source) ? source : join(root(), basename(source))
      const bytes = await readFile(source)
      const score = musicXmlPath.test(path) ? await convertScore(bytes, 'musicxml') : undefined
      const existing = info(path)
      const digest = createHash('sha256').update(bytes).digest('hex')
      const lesson = await sidecar(source,digest)
      if (choose && existing && digest !== existing.digest) {
        const policy = await choose({ added: 0, changed: 1, unchanged: 0, renamed: 0 })
        if (policy === 'cancel') return ''
        if (policy === 'skip') return existing.path
        if (policy === 'update') {
          const metadata = readRows(statement('SELECT data FROM midi_lessons JOIN songs ON songs.id=song_id WHERE path_key=?',key(path)))[0]
          const match = { from: existing.path, digest: existing.digest, lesson: metadata ? JSON.parse(String(metadata.data)) : undefined }
          return replaceSong(path, bytes, match, revision({ path, digest, match, lesson }), score)
        }
      }
      const metadata = existing ? alternative({path,digest,lesson}) : lesson
      return atomic(() => store(path, bytes, false, undefined, score, metadata))
    },
    removeFolder(path: string) {
      if (!folderExists(path) || directories().some(p => key(p) !== key(path) && inside(p, path))) return false
      const [firstSong] = descendantPaths(path)
      if (firstSong !== undefined) return false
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
