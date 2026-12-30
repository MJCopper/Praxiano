import { statement, insertIndexedSong, moveIndexedSong, type SqlStatement, type SqlRow } from '../../practice/historySql'
import { fileInfo, insertBlob, listMidi, moveFile, pruneBlob, putFile, supportedSong } from '../../practice/midiLibrarySql'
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
    const row = await info(path)
    if (!row) return null
    const parts: string[] = []
    for (let offset = 0; offset < Number(row.size); offset += chunkSize) {
      const [chunk] = await query(statement(
        'SELECT substr(content, ?, ?) AS bytes FROM midi_blobs WHERE digest=?',
        offset + 1, chunkSize, row.digest))
      if (typeof chunk?.bytes !== 'string' || !chunk.bytes) throw Error('Incomplete MIDI data')
      parts.push(chunk.bytes)
    }
    return parts.join('')
  }
  async function save(path: string, data: string, mtime = Date.now()) {
    if (!supportedSong.test(path) || !data) throw Error('Invalid library file')
    const raw = atob(data)
    const bytes = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
    const hash = await crypto.subtle.digest('SHA-256', bytes)
    const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
    const ext = extname(path), stem = path.slice(0, -ext.length)
    for (let n = 2; ; n++) {
      const existing = await info(path)
      if (!existing) break
      if (existing.digest === digest) return { path, existing: true }
      path = stem + ' (' + n + ')' + ext
    }
    await batch([
      { ...statement(insertBlob, digest, data), blobIndex: 1 },
      putFile(path, path, digest, bytes.length, mtime, songKey(bytes.buffer)),
      insertIndexedSong(path, path),
    ])
    return { path, existing: false }
  }
  return {
    info, read, save,
    async files() {
      return (await query(listMidi())).map(row => {
        const path = String(row.path)
        return { path, name: basename(path) }
      })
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
