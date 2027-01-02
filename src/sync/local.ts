import { agreementSchema, saveAgreement, readAgreements, decodeAgreement } from './agreement'
import {
  sharedSchema,
  sharedWrites,
  clearShared,
  sharedCounts,
  readShared,
  sharedTables,
  pruneShared,
} from '../../server/shared'
import { syncSourceSql } from './formats'
import { checkRelative, manageLibrary } from '../practice/libraryManager'
import { lessonWrites, type Lesson } from '../practice/songImport'
import {
  statement,
  songPathKey,
  type SqlRow,
  type SqlStatement,
  readSongHistory,
  unpackHistory,
  saveSongHistory,
  checkpointWrites,
  trainingWrite,
} from '../practice/historySql'
import type { SongHistory, SessionRecord } from '../practice/history'

export interface LocalSong {
  uid?: string
  artist?: string
  title?: string
  workTitle?: string
  arrangement?: string
  workKey?: string
  listedDifficulty?: string
  scoreTitle?: string
  composer?: string
  absolute: string
  path: string
  digest: string
  size: number
  fingerprint: string
  local: number
  history: number
  progress?: string
  saved?: number
  practicedAt?: number
  grade?: number
  lesson?: Lesson
  resetAt?: string
  removed?: number
  takes?: number
}
export interface Change {
  at?: number
  kind: string
  id: string
  version: number
  deleted?: number
  data: any
  seq: number
}
export type SyncCall = (action: string, input?: any) => Promise<any>
type Query = (q: SqlStatement) => SqlRow[] | Promise<SqlRow[]>
type Batch = (q: SqlStatement[]) => unknown
export const syncSchema = [
  ...sharedSchema,
  'CREATE TABLE IF NOT EXISTS pending_purges (id TEXT PRIMARY KEY,version INTEGER NOT NULL,path TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS sync_meta (key TEXT PRIMARY KEY,data TEXT NOT NULL)',
  agreementSchema,
].map((sql) => statement(sql))

// The renderer can request these operations, never supply SQL.
export function localSync(query: Query, batch: Batch, root = () => '/Library', exact = false): SyncCall {
  // Mobile permits deletion of old rows but does not expose schema drops.
  async function clearLegacy(disconnect = false) {
    const tables = await query(
      statement(
        "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('sync_remote','sync_base','sync_song_base')",
      ),
    )
    return tables
      .filter((t) => disconnect || t.name === 'sync_remote')
      .map((t) => statement('DELETE FROM ' + t.name))
  }
  return async (action, p = {}) => {
    switch (action) {
      case 'manage':
        return manageLibrary(query, batch, root(), exact, p)
      case 'clearReset':
        return batch([statement('DELETE FROM sync_meta WHERE key=? AND data=?', 'reset:' + p.local, p.at)])
      case 'unpin':
        return batch([
          statement(
            "INSERT OR REPLACE INTO sync_meta SELECT 'unpinned:'||id,'1' FROM songs WHERE path=?",
            p.path,
          ),
        ])
      case 'unpinned':
        return (
          await query(
            statement(
              "SELECT i.uid FROM sync_agreement b JOIN song_identity i USING(uid) JOIN sync_meta m ON m.key='unpinned:'||i.song_id WHERE b.kind='song'",
            ),
          )
        ).map((r) => r.uid)
      case 'repin':
        return batch([statement("DELETE FROM sync_meta WHERE key LIKE 'unpinned:%'")])
      case 'disconnect':
        return batch([
          statement('DELETE FROM sync_meta'),
          ...(await clearLegacy(true)),
          ...clearShared,
          statement('DELETE FROM sync_agreement'),
          statement('DELETE FROM pending_purges'),
        ])
      case 'details': {
        const stats = (
          await query(
            statement(`SELECT
          (SELECT coalesce(sum(size),0) FROM midi_files WHERE path_key NOT IN (SELECT path_key FROM midi_bin) AND (${syncSourceSql})) AS bytes,
          (SELECT count(DISTINCT song_id) FROM takes) AS practised`),
          )
        )[0]
        // SQLite extensions vary across mobile OS versions. An unavailable
        // optional statistic must not hide the other counts.
        try {
          stats.database = (
            await query(
              statement('SELECT page_count*page_size AS bytes FROM pragma_page_count,pragma_page_size'),
            )
          )[0].bytes
        } catch {}
        try {
          stats.seconds = (
            await query(
              statement(
                'SELECT coalesce(sum(w.realSec),0) AS seconds FROM takes t JOIN working_takes w ON w.id=substr(t.data,1,39)',
              ),
            )
          )[0].seconds
        } catch {
          const rows = await query(statement('SELECT data FROM takes'))
          stats.seconds = rows.reduce(
            (total, row) => total + (Number(JSON.parse(String(row.data))?.realSec) || 0),
            0,
          )
        }
        return stats
      }
      case 'sharedCounts':
        return (await query(statement(sharedCounts)))[0]
      case 'counts':
        return (
          await query(
            statement(`SELECT
          (SELECT count(*) FROM midi_files WHERE path_key NOT IN (SELECT path_key FROM midi_bin) AND (${syncSourceSql})) AS song,
          (SELECT count(*) FROM takes) AS take,
          (SELECT count(*) FROM lesson_checkpoints) AS checkpoint,
          (SELECT count(*) FROM training_attempts) AS attempt`),
          )
        )[0]
      case 'inventory':
        return (
          await query(
            statement(`SELECT f.path,f.digest,f.size,i.uid,coalesce(x.playback_key,f.fingerprint) AS fingerprint,x.title AS scoreTitle,x.composer,n.artist,n.title,w.title AS workTitle,a.arrangement,a.work_key AS workKey,a.difficulty AS listedDifficulty,s.id AS local,m.data AS metadata,b.removed,r.data AS resetAt,
        (SELECT count(*) FROM takes WHERE song_id=s.id) AS takes,
        s.history IS NOT NULL AS history,s.updated_at AS practicedAt,v.data AS curriculum,c.data AS progress,c.saved_at AS saved
        FROM midi_files f JOIN songs s USING(path_key) LEFT JOIN song_identity i ON i.song_id=s.id LEFT JOIN song_metadata n ON n.song_id=s.id LEFT JOIN song_arrangements a ON a.song_id=s.id LEFT JOIN curriculum_pieces w ON w.group_key=a.work_key LEFT JOIN score_documents x ON x.digest=f.digest LEFT JOIN lesson_checkpoints c ON s.id=c.song_id
        LEFT JOIN sync_meta r ON r.key='reset:'||s.id LEFT JOIN midi_bin b USING(path_key) LEFT JOIN midi_lessons m ON s.id=m.song_id LEFT JOIN curriculum_versions v ON s.id=v.song_id`),
          )
        ).map(({ curriculum, metadata, ...row }) => ({
          lesson: metadata ? JSON.parse(String(metadata)) : undefined,
          ...row,
          grade: curriculum ? JSON.parse(String(curriculum)).edit?.level : undefined,
        }))
      case 'attempts':
        return (await query(statement('SELECT data FROM training_attempts'))).map((r) =>
          JSON.parse(String(r.data)),
        )
      case 'saveAttempts':
        return batch(p.map(trainingWrite))
      case 'meta':
        return (await query(statement('SELECT data FROM sync_meta WHERE key=?', p.key)))[0]?.data
      case 'set':
        return batch([statement('INSERT OR REPLACE INTO sync_meta VALUES(?,?)', p.key, p.value)])
      case 'bases':
        return (await query(readAgreements)).map(decodeAgreement)
      case 'base':
        return batch(p.flatMap(saveAgreement))
      case 'remote': {
        const rows: Record<string, SqlRow[]> = {}
        for (const table of sharedTables)
          rows[table] = await query(statement('SELECT * FROM shared_' + table))
        return readShared(rows)
      }
      case 'revisions':
        return batch(
          p.map((r: any) =>
            statement(
              'INSERT OR REPLACE INTO shared_revisions VALUES(?,?,?,?,?,?,?)',
              r.song_id,
              r.version,
              r.seq,
              r.digest,
              r.path,
              r.deleted,
              r.changed_at,
            ),
          ),
        )
      case 'purges':
        return query(statement('SELECT * FROM pending_purges'))
      case 'policy': {
        const prefix = root() + (root().includes('\\') ? '\\' : '/')
        const entries = await query(
          statement('SELECT path,uid FROM midi_folders LEFT JOIN folder_identity USING(path_key)'),
        )
        const ids = Object.fromEntries(
          entries
            .filter((r) => r.uid && String(r.path).startsWith(prefix))
            .map((r) => [String(r.path).slice(prefix.length).split('\\').join('/'), r.uid]),
        )
        const folders = entries
          .map((r) => String(r.path))
          .filter((path) => path.startsWith(prefix))
          .map((path) => path.slice(prefix.length).split('\\').join('/'))
        const days = (await query(statement("SELECT data FROM library_values WHERE key='bin.days'")))[0]?.data
        return { folders, ids, days: days == null ? undefined : Number(days) }
      }
      case 'folder': {
        const sep = root().includes('\\') ? '\\' : '/'
        const path = root() + sep + checkRelative(p.path).split('/').join(sep)
        const key = exact ? path : songPathKey(path)
        const before =
          root() +
          sep +
          checkRelative(p.previous || p.path)
            .split('/')
            .join(sep)
        const old = exact ? before : songPathKey(before)
        const commands = [statement('INSERT OR REPLACE INTO folder_identity VALUES(?,?)', key, p.id)]
        if (old !== key) commands.push(statement('DELETE FROM midi_folders WHERE path_key=?', old))
        if (p.deleted)
          commands.push(
            statement('INSERT OR REPLACE INTO midi_bin_folders VALUES(?,?,?)', key, path, p.at),
            statement('DELETE FROM midi_folders WHERE path_key=?', key),
          )
        else
          commands.push(
            statement('DELETE FROM midi_bin_folders WHERE path_key=?', key),
            statement('INSERT OR REPLACE INTO midi_folders(path_key,path) VALUES(?,?)', key, path),
          )
        return batch(commands)
      }
      case 'page': {
        const commands: SqlStatement[] = []
        if (p.clear) commands.push(...(await clearLegacy()), ...clearShared)
        for (const r of p.events as Change[]) {
          for (const command of sharedWrites(r)) commands.push(command)
          if (r.kind === 'purge') commands.push(statement('DELETE FROM pending_purges WHERE id=?', r.id))
          if (r.kind === 'song' && r.deleted && r.at)
            commands.push(
              statement(
                `UPDATE midi_bin SET removed=? WHERE path_key IN
              (SELECT s.path_key FROM songs s JOIN song_identity i ON s.id=i.song_id WHERE i.uid=?)`,
                r.at,
                r.id,
              ),
            )
        }
        if (p.events.some((r: Change) => r.kind === 'song' || r.kind === 'purge'))
          commands.push(...pruneShared)
        commands.push(
          statement("INSERT OR REPLACE INTO sync_meta VALUES('cursor',?)", JSON.stringify(p.cursor)),
        )
        return batch(commands)
      }
      case 'lesson':
        if (p.lesson?.digest !== p.digest) throw Error('Invalid lesson digest')
        return batch(lessonWrites(exact ? p.path : songPathKey(p.path), p.lesson))
      case 'history':
      case 'apply': {
        const row = (
          await query(statement('SELECT path,path_key,digest FROM midi_files WHERE path=?', p.path))
        )[0]
        if (!row || row.digest !== p.digest) throw Error('Song changed during sync. Retry.')
        const key = String(row.path_key)
        const commands: SqlStatement[] = []
        if (action === 'history' || p.sessions?.length) {
          // Replays stay local. Only read them for a merge that rewrites history.
          const rows = await query(readSongHistory(p.path, key, action === 'apply' || p.backup === true))
          const h = (unpackHistory(rows) ?? { v: 1, sessions: [] }) as SongHistory
          if (action === 'history') return h
          const sessions = new Map(h.sessions.map((s) => [s.id, s]))
          for (const session of p.sessions as SessionRecord[]) {
            const local = sessions.get(session.id)
            if (!local) sessions.set(session.id, session)
            else {
              const existing = new Set(local.takes.map((t) => (t as any).syncId))
              for (const t of session.takes) if (!existing.has((t as any).syncId)) local.takes.push(t)
            }
          }
          h.sessions = [...sessions.values()].sort((a, b) => a.id - b.id)
          commands.push(
            ...saveSongHistory(p.path, h, {
              key,
              previous: rows,
              fingerprint: rows[0]?.fingerprint as string | null,
            }),
          )
        }
        if (p.checkpoint)
          commands.push(...checkpointWrites(p.path, p.checkpoint.progress, key, p.checkpoint.at))
        if (commands.length) await batch(commands)
        return
      }
      default:
        throw Error('Unsupported sync request')
    }
  }
}
