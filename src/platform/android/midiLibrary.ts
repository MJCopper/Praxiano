import { convertScore, type ScorePlayback } from '../../utils/scoreConversion'
import { musicXmlPath, saveScoreSql, nativeMidiPath, playbackLookup, sourceIndexJoin, writtenScoreWrites, midiIndexWrites } from '../../practice/midiLibrarySql'
import { checkReplacement, asCandidate, importInventory, lessonWrites, fileArrangement, retireRevision, type Match, type Lesson } from '../../practice/songImport'
import { base64ToBytes, bytesToBase64 } from '../../utils/base64'
import { statement, insertIndexedSong, moveIndexedSong, type SqlStatement, type SqlRow } from '../../practice/historySql'
import { fileInfo, insertBlob, lyricsMetadata, libraryEntry, listMidi, midiStats, moveFile, pruneBlob, putFile, supportedSong } from '../../practice/midiLibrarySql'
import { songKey } from '../../utils/songIdentity'
import { basename, extname } from './path'

type Command = SqlStatement & { blobIndex?: number }
type Query = (command: SqlStatement) => Promise<SqlRow[]>
type Batch = (commands: Command[]) => Promise<void>

// Capacitor transports binary data in base64. Bind it as a real SQLite BLOB.
// Each read fits an Android CursorWindow and ends on a base64 triplet boundary.
const chunkSize = 384 * 1024
export function mobileMidiLibrary(query: Query, batch: Batch) {
  const info = async (path: string) => (await query(fileInfo(path)))[0]
  function playbackWrites(digest: string, score: ScorePlayback): Command[] {
    return [
      { ...statement(saveScoreSql, digest, bytesToBase64(score.midi)), blobIndex: 1 },
      ...(score.written ? writtenScoreWrites(digest, score.written, songKey(Uint8Array.from(score.midi).buffer)) : []),
      lyricsMetadata(digest, score.midi, score.written?.events.some(e => !!e.lyrics)).command,
    ]
  }
  async function scorePlayback(path: string, digest: string) {
    if (!musicXmlPath.test(path) || (await info(path))?.digest !== digest) return null
    const [row] = await query(statement(
      `SELECT p.digest,length(p.content) AS size,substr(p.content,1,?) AS bytes ${playbackLookup}`,
      chunkSize, digest))
    if (row) return chunks(row, 'score_playback')
    const source = await read(path)
    if (!source || (await info(path))?.digest !== digest) return null
    const score = await convertScore(base64ToBytes(source), 'musicxml')
    if ((await info(path))?.digest === digest) await batch(playbackWrites(digest, score))
    return bytesToBase64(score.midi)
  }
  async function read(path: string) {
    // Most files fit in one bridge response. Pin subsequent chunks to
    // the same digest so a concurrent rename cannot splice two revisions.
    const [row] = await query(statement(
      `SELECT f.digest,f.size,f.fingerprint,d.id AS indexed_id,substr(b.content,1,?) AS bytes
        FROM midi_files f JOIN midi_blobs b USING(digest) ${sourceIndexJoin} WHERE path_key=?`,
      chunkSize, path))
    if (!row) return null
    const source = await chunks(row, 'midi_blobs')
    if (row.indexed_id == null && nativeMidiPath.test(path)) {
      const writes = midiIndexWrites(String(row.digest), base64ToBytes(source), String(row.fingerprint))
      if (writes.length && (await info(path))?.digest === row.digest) await batch(writes)
    }
    return source
  }
  async function chunks(row: SqlRow, table: 'midi_blobs' | 'score_playback') {
    if (typeof row.bytes !== 'string' || !row.bytes) throw Error('Incomplete MIDI data')
    if (Number(row.size) <= chunkSize) return row.bytes
    const parts = [row.bytes]
    for (let offset = chunkSize; offset < Number(row.size); offset += chunkSize) {
      const [chunk] = await query(statement(
        `SELECT substr(content, ?, ?) AS bytes FROM ${table} WHERE digest=?${table === 'score_playback' ? " AND format='midi'" : ''}`,
        offset + 1, chunkSize, row.digest))
      if (typeof chunk?.bytes !== 'string' || !chunk.bytes) throw Error('Incomplete MIDI data')
      parts.push(chunk.bytes)
    }
    return parts.join('')
  }
  async function save(path: string, data: string, mtime = Date.now(), update?: { previous?: Match; lesson?: Lesson; digest?: string }, extra?: Lesson) {
    if (!supportedSong.test(path) || !data) throw Error('Invalid library file')
    const bytes = base64ToBytes(data)
    const fingerprint = songKey(bytes.buffer)
    const hash = await crypto.subtle.digest('SHA-256', bytes)
    const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
    const ext = extname(path), stem = path.slice(0, -ext.length)
    const lesson = update?.lesson ?? extra
    if (lesson && lesson.digest !== digest) throw Error("Import checksum changed")
    const previous = update?.previous
    if ((await info(previous?.from ?? path))?.removed) throw Error("Restore this song from the Recycle Bin first.")
    const commands: Command[] = []
    if (update) {
      if ((update.digest && digest !== update.digest) || (update.lesson && digest !== update.lesson.digest))
        throw Error('Import checksum changed')
      if (previous?.from !== path && await info(path)) throw Error('Destination already exists')
      if (previous) {
        if (digest !== previous.digest) checkReplacement(path, bytes)
        const old = await info(previous.from)
        if (!old || old.digest !== previous.digest) throw Error('Song changed during import')
        if (previous.from !== path) commands.push(moveFile(previous.from, path, path),
          ...moveIndexedSong(previous.from, path, previous.from, path))
        mtime = Math.max(mtime, Number(old.mtime) + 1)
        if (old.digest !== digest) commands.push(...retireRevision(path, previous.digest, fingerprint))
      }
    }
    for (let n = 2; !update; n++) {
      const existing = await info(path)
      if (!existing) break
      if (existing.digest === digest) return { path, existing: true }
      path = stem + ' (' + n + ')' + ext
    }
    const score = musicXmlPath.test(path) ? await convertScore(bytes, 'musicxml') : undefined
    await batch([
      ...commands,
      { ...statement(insertBlob, digest, data), blobIndex: 1 },
      ...(score ? playbackWrites(digest, score) : []),
      ...(nativeMidiPath.test(path) ? [lyricsMetadata(digest, bytes).command, ...midiIndexWrites(digest, bytes, fingerprint)] : []),
      putFile(path, path, digest, bytes.length, mtime, fingerprint),
      insertIndexedSong(path, path),
      ...(previous && previous.digest !== digest ? [pruneBlob(previous.digest)] : []),
      ...(lesson ? lessonWrites(path, lesson) :
        previous?.digest === digest ? [] : fileArrangement(path,path,digest,score?.written?.title,score?.written?.composer)),
    ])
    return { path, existing: previous?.digest === digest && previous.from === path }
  }
  return {
    info, read, save, scorePlayback,
    async checkLyrics(path: string) {
      const row = await info(path)
      if (!row) return
      const data = await read(path)
      if (!data || (await info(path))?.digest !== row.digest) return
      const { lyrics, command } = lyricsMetadata(String(row.digest), base64ToBytes(data))
      await batch([command])
      return { path, size: Number(row.size), mtime: Number(row.mtime), lyrics }
    },
    inventory: async () => (await query(importInventory)).map(asCandidate),
    stats: (paths: string[]) => midiStats(paths, path => path, query),
    async files() {
      return (await query(listMidi())).map(row => libraryEntry(row, basename))
    },
    async move(from: string, to: string) {
      if (!await info(from)) throw Error('Song not found')
      await batch([moveFile(from, to, to), ...moveIndexedSong(from, to, from, to)])
    },
    async remove(path: string) {
      const row = await info(path)
      if (!row) throw Error('Song not found')
      await batch([statement('DELETE FROM midi_files WHERE path_key=?', path), pruneBlob(String(row.digest))])
    },
  }
}
