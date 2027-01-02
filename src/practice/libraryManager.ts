import {
  statement as q,
  type SqlRow,
  type SqlStatement,
  moveIndexedSong,
  insertIndexedSong,
  forgetSongHistory,
  songPathKey,
  saveSongHistory,
  checkpointWrites,
} from './historySql'
import { folderId, addFolder, moveFile, pruneBlob, supportedSong } from './midiLibrarySql'
import { lessonWrites, type Lesson } from './songImport'

export const leaf = (path: string) => path.split(/[\\/]/).pop()!
export const parent = (path: string) => path.slice(0, Math.max(0, path.length - leaf(path).length - 1))
export function checkRelative(path: string) {
  if (
    !path ||
    path
      .split('/')
      .some(
        (p) =>
          !p || /[\\:*?"<>|\x00-\x1f]|[. ]$/.test(p) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(p),
      )
  )
    throw Error('Invalid library name: ' + path)
  return path
}
export type Item = { path: string; digest: string; removedAt?: number; to?: string; lesson?: Lesson }
type Request = {
  op: string
  items: Item[]
  drop?: string
  moveTo?: string
  create?: string[]
  days?: number
  received?: boolean
  binFolder?: string
  history?: any
  checkpoint?: any
}
export async function manageLibrary(
  query: (s: SqlStatement) => SqlRow[] | Promise<SqlRow[]>,
  batch: (cmd: SqlStatement[]) => unknown,
  root: string,
  exact: boolean,
  p: Request,
) {
  const sep = root.includes('\\') ? '\\' : '/'
  const key = (s: string) => (exact ? s : songPathKey(s))
  const absolute = (rel: string) => root + sep + checkRelative(rel).split('/').join(sep)
  const commands: SqlStatement[] = []
  const now = Date.now()
  const { op, items = [] } = p
  if (op === 'expire') {
    const days = Number(
      (await query(q("SELECT data FROM library_values WHERE key='bin.days'")))[0]?.data ?? 30,
    )
    if (![7, 30, 60, 90].includes(days)) return
    await batch([q('DELETE FROM midi_bin_folders WHERE removed<?', now - days * 86400000)])
    const expired = await query(
      q(
        `SELECT f.path,f.digest,l.deleted AS acknowledged FROM midi_bin b JOIN midi_files f USING(path_key)
      JOIN songs s USING(path_key) LEFT JOIN song_identity si ON si.song_id=s.id LEFT JOIN sync_agreement l ON l.kind='song' AND l.uid=si.uid WHERE b.removed<?`,
        now - days * 86400000,
      ),
    )
    const purge = expired.filter((r) => r.acknowledged == null || !!r.acknowledged)
    if (purge.length)
      await manageLibrary(query, batch, root, exact, {
        op: 'purge',
        received: true,
        items: purge.map((r) => ({ path: String(r.path), digest: String(r.digest) })),
      })
    return
  }
  if (op === 'binFolders') return (await query(q('SELECT path FROM midi_bin_folders'))).map((r) => r.path)
  if (op === 'folders') return (await query(q('SELECT path FROM midi_folders'))).map((r) => r.path)
  if (op === 'revisions')
    return query(
      q(
        `SELECT digest,retired,metadata FROM midi_revisions
      JOIN songs ON songs.id=song_id WHERE songs.path=? ORDER BY retired DESC`,
        items[0].path,
      ),
    )
  if (op === 'retention') {
    if (p.days === undefined)
      return Number((await query(q("SELECT data FROM library_values WHERE key='bin.days'")))[0]?.data ?? 30)
    if (![0, 7, 30, 60, 90].includes(p.days)) throw Error('Invalid retention')
    return batch([q("INSERT OR REPLACE INTO library_values VALUES('bin.days',?)", String(p.days))])
  }
  const single = items.length === 1 && !p.drop && !['move', 'copy', 'restore'].includes(op)
  const rows = await query(
    q(
      `SELECT f.*,s.id,s.history IS NOT NULL AS history,b.removed,m.data AS metadata,l.version,l.deleted,l.path AS linked_path,l.digest AS linked_digest
    FROM midi_files f JOIN songs s USING(path_key) LEFT JOIN midi_bin b USING(path_key)
    LEFT JOIN midi_lessons m ON m.song_id=s.id LEFT JOIN song_identity si ON si.song_id=s.id LEFT JOIN sync_agreement l ON l.kind='song' AND l.uid=si.uid
    ${single ? 'WHERE f.path=?' : ''}`,
      ...(single ? [items[0].path] : []),
    ),
  )
  const library = new Map(rows.map((r) => [String(r.path), r]))
  const occupied = new Set(rows.map((r) => String(r.path_key)))
  if (op === 'move' || op === 'copy') {
    // A locally removed download can still own an identity and practice history.
    const detached = await query(
      q(
        'SELECT path_key FROM songs WHERE path_key NOT IN (SELECT path_key FROM midi_files) AND (history IS NOT NULL OR id IN (SELECT song_id FROM lesson_checkpoints) OR id IN (SELECT song_id FROM sheet_settings))',
      ),
    )
    for (const r of detached) occupied.add(String(r.path_key))
  }
  const dirs = new Set(
    (p.drop || op === 'move' || op === 'copy' ? await query(q('SELECT path FROM midi_folders')) : []).map(
      (r) => String(r.path),
    ),
  )
  const folders = new Set([...dirs].map(key))
  const ensured = new Set<string>()
  function ensure(dir: string) {
    while (dir && dir !== root && !ensured.has(key(dir))) {
      if (!dir.startsWith(root + sep) || occupied.has(key(dir))) throw Error('Invalid destination folder')
      ensured.add(key(dir))
      folders.add(key(dir))
      commands.push(addFolder(key(dir), dir), folderId(key(dir)))
      dir = parent(dir)
    }
  }
  const selected = new Set(items.map((i) => i.path))
  if (selected.size !== items.length) throw Error('Duplicate selection')
  if (p.drop) {
    const old = absolute(p.drop)
    if (rows.some((r) => !r.removed && String(r.path).startsWith(old + sep) && !selected.has(String(r.path))))
      throw Error('Folder contents changed. Refresh and try again.')
    for (const dir of dirs)
      if (dir === old || dir.startsWith(old + sep)) {
        const target = p.moveTo ?? p.create?.[0]
        if (op === 'move' && target)
          commands.push(
            q(
              'UPDATE OR REPLACE folder_identity SET path_key=? WHERE path_key=?',
              key(absolute(target) + dir.slice(old.length)),
              key(dir),
            ),
          )
        if (op === 'trash')
          commands.push(q('INSERT OR REPLACE INTO midi_bin_folders VALUES(?,?,?)', key(dir), dir, now))
        commands.push(q('DELETE FROM midi_folders WHERE path_key=?', key(dir)))
      }
  }
  if (p.binFolder !== undefined && (op === 'restore' || op === 'purge')) {
    const old = p.binFolder ? absolute(p.binFolder) : root
    for (const row of await query(q('SELECT path FROM midi_bin_folders'))) {
      const dir = String(row.path)
      if (dir !== old && !dir.startsWith(old + sep)) continue
      if (op === 'restore') ensure(dir)
      commands.push(q('DELETE FROM midi_bin_folders WHERE path_key=?', key(dir)))
    }
  }
  for (const name of p.create ?? []) ensure(absolute(name))
  for (const item of items) {
    const row = library.get(item.path)
    if (!row || row.digest !== item.digest || !!row.removed !== ['restore', 'purge'].includes(op))
      throw Error('Library changed. Refresh and try again.')
    const path = item.path,
      k = String(row.path_key),
      id = Number(row.id),
      base =
        row.version != null
          ? { version: row.version, deleted: row.deleted, path: row.linked_path, digest: row.linked_digest }
          : undefined
    switch (op) {
      case 'trash':
        commands.push(q('INSERT INTO midi_bin(path_key,removed) VALUES(?,?)', k, item.removedAt ?? now))
        break
      case 'restore':
        ensure(parent(path))
        for (let d = parent(path); d && d !== root; d = parent(d))
          commands.push(q('DELETE FROM midi_bin_folders WHERE path_key=?', key(d)))
        commands.push(q('DELETE FROM midi_bin WHERE path_key=?', k))
        break
      case 'purge':
      case 'unpin':
        if (op === 'purge' && base?.version && !base.deleted && !p.received)
          throw Error('Sync the deletion before emptying the bin.')
        if (op === 'purge' && !p.received && base?.deleted)
          commands.push(
            q(
              `INSERT OR REPLACE INTO pending_purges SELECT i.uid,b.version,b.path FROM song_identity i JOIN sync_agreement b USING(uid) WHERE i.song_id=? AND b.kind='song' AND b.deleted=1`,
              id,
            ),
          )
        if (op === 'unpin') {
          if (
            !base?.version ||
            base.digest !== row.digest ||
            base.deleted ||
            base.path !== path.slice(root.length + 1).replaceAll('\\', '/')
          )
            throw Error('Sync these songs before removing downloads.')
          commands.push(q("INSERT OR REPLACE INTO sync_meta VALUES(?,'1')", 'unpinned:' + id))
        } else
          commands.push(
            q('DELETE FROM midi_bin WHERE path_key=?', k),
            q(
              "DELETE FROM sync_agreement WHERE kind IN ('song','marks','checkpoint','reset') AND uid=(SELECT uid FROM song_identity WHERE song_id=?)",
              id,
            ),
            q('DELETE FROM sync_meta WHERE key IN (?,?)', 'reset:' + id, 'unpinned:' + id),
            q('DELETE FROM songs WHERE id=?', id),
          )
        commands.push(q('DELETE FROM midi_files WHERE path_key=?', k), pruneBlob(item.digest))
        break
      case 'reset':
      case 'receiveReset':
        commands.push(...forgetSongHistory(path, k))
        if (op === 'reset' && base?.version)
          commands.push(q('INSERT OR REPLACE INTO sync_meta VALUES(?,?)', 'reset:' + id, String(now)))
        break
      case 'analyse':
        commands.push(
          q('UPDATE curriculum_versions SET stamp=? WHERE song_id=?', '', id),
          q('DELETE FROM file_signatures WHERE path_key=?', k),
        )
        break
      case 'details':
        if (item.lesson) {
          if (item.lesson.digest !== row.digest || !item.lesson.id) throw Error('Invalid metadata')
          commands.push(...lessonWrites(k, item.lesson))
        }
        if ((p.history || p.checkpoint) && items.length === 1) {
          if (row.history) throw Error('History already exists')
          if (p.history)
            commands.push(
              ...saveSongHistory(path, p.history, { key: k, fingerprint: String(row.fingerprint) }),
            )
          if (p.checkpoint) commands.push(...checkpointWrites(path, p.checkpoint, k, now))
        }
        break
      case 'copy':
      case 'move': {
        const to = absolute(item.to!),
          dest = key(to)
        if (
          !supportedSong.test(to) ||
          to.slice(to.lastIndexOf('.')).toLowerCase() !== path.slice(path.lastIndexOf('.')).toLowerCase()
        )
          throw Error('Keep the original file extension.')
        if (occupied.has(dest) || folders.has(dest)) throw Error('Name already in use: ' + item.to)
        occupied.add(dest)
        ensure(parent(to))
        if (op === 'move') commands.push(moveFile(k, dest, to), ...moveIndexedSong(path, to, k, dest))
        else {
          commands.push(
            q(
              'INSERT INTO midi_files VALUES(?,?,?,?,?,?)',
              dest,
              to,
              item.digest,
              row.size,
              now,
              row.fingerprint,
            ),
            insertIndexedSong(to, dest),
          )
          commands.push(
            q(
              `INSERT INTO song_arrangements(song_id,work_key,difficulty,arrangement)
            SELECT s.id,a.work_key,a.difficulty,a.arrangement FROM song_arrangements a
            JOIN songs s ON s.path_key=? WHERE a.song_id=?`,
              dest,
              id,
            ),
          )
          commands.push(
            q(
              'INSERT OR IGNORE INTO song_identity SELECT id,lower(hex(randomblob(16))) FROM songs WHERE path_key=?',
              dest,
            ),
          )
          if (!row.metadata)
            commands.push(
              q(
                `INSERT INTO song_metadata(song_id,artist,title)
              SELECT s.id,n.artist,n.title FROM song_metadata n
              JOIN songs s ON s.path_key=? WHERE n.song_id=?`,
                dest,
                id,
              ),
            )
          if (row.metadata)
            commands.push(
              ...lessonWrites(dest, {
                ...JSON.parse(String(row.metadata)),
                id: crypto.randomUUID(),
                pairedId: undefined,
              }),
            )
        }
        break
      }
      default:
        throw Error('Unknown library operation')
    }
  }
  await batch(commands)
}
