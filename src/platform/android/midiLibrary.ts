import { checkReplacement, asCandidate, importInventory, lessonWrite, retireRevision, type Match, type Lesson } from '../../practice/songImport'
import { base64ToBytes } from '../../utils/base64'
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
  async function read(path: string) {
    // Most files fit in one bridge response. Pin subsequent chunks to
    // the same digest so a concurrent rename cannot splice two revisions.
    const [row] = await query(statement(
      'SELECT digest,size,substr(content,1,?) AS bytes FROM midi_files JOIN midi_blobs USING(digest) WHERE path_key=?',
      chunkSize, path))
    if (!row) return null
    if (typeof row.bytes !== 'string' || !row.bytes) throw Error('Incomplete MIDI data')
    if (Number(row.size) <= chunkSize) return row.bytes
    const parts = [row.bytes]
    for (let offset = chunkSize; offset < Number(row.size); offset += chunkSize) {
      const [chunk] = await query(statement(
        'SELECT substr(content, ?, ?) AS bytes FROM midi_blobs WHERE digest=?',
        offset + 1, chunkSize, row.digest))
      if (typeof chunk?.bytes !== 'string' || !chunk.bytes) throw Error('Incomplete MIDI data')
      parts.push(chunk.bytes)
    }
    return parts.join('')
  }
  async function save(path: string, data: string, mtime = Date.now(), update?: { previous?: Match; lesson?: Lesson; digest?: string }) {
    if (!supportedSong.test(path) || !data) throw Error('Invalid library file')
    const bytes = base64ToBytes(data)
    const hash = await crypto.subtle.digest('SHA-256', bytes)
    const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
    const ext = extname(path), stem = path.slice(0, -ext.length)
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
        if (old.digest !== digest) commands.push(...retireRevision(path, previous.digest, songKey(bytes.buffer)))
      }
    }
    for (let n = 2; !update; n++) {
      const existing = await info(path)
      if (!existing) break
      if (existing.digest === digest) return { path, existing: true }
      path = stem + ' (' + n + ')' + ext
    }
    await batch([
      ...commands,
      { ...statement(insertBlob, digest, data), blobIndex: 1 },
      ...(/\.(mid|midi|kar)$/i.test(path) ? [lyricsMetadata(digest, bytes).command] : []),
      putFile(path, path, digest, bytes.length, mtime, songKey(bytes.buffer)),
      insertIndexedSong(path, path),
      ...(previous && previous.digest !== digest ? [pruneBlob(previous.digest)] : []),
      ...(update?.lesson ? [lessonWrite(path, update.lesson)] : []),
    ])
    return { path, existing: previous?.digest === digest && previous.from === path }
  }
  return {
    info, read, save,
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
