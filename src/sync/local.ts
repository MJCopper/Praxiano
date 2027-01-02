import { syncSourceSql } from './formats'
import { manageLibrary } from '../practice/libraryManager'
import { lessonWrites, type Lesson } from '../practice/songImport'
import {
  statement, songPathKey,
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
  grade?: number
  lesson?: Lesson
  resetAt?: string
  removed?: number
  takes?: number
}
export interface Change {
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
  'CREATE TABLE IF NOT EXISTS sync_meta (key TEXT PRIMARY KEY,data TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS sync_remote (kind TEXT,id TEXT,data TEXT,PRIMARY KEY(kind,id))',
  'CREATE TABLE IF NOT EXISTS sync_base (key TEXT PRIMARY KEY,data TEXT)',
].map((sql) => statement(sql))

// The renderer can request these operations, never supply SQL.
export function localSync(query: Query, batch: Batch, root = () => '/Library', exact = false): SyncCall {
  return async (action, p = {}) => {
    switch (action) {
      case 'manage': return manageLibrary(query,batch,root(),exact,p)
      case 'clearReset': return batch([statement('DELETE FROM sync_meta WHERE key=? AND data=?','reset:'+p.local,p.at)])
      case 'unpin':
        return batch([
          statement("INSERT OR REPLACE INTO sync_meta SELECT 'unpinned:'||id,'1' FROM songs WHERE path=?", p.path),
        ])
      case 'unpinned':
        return (
          await query(
            statement(
              "SELECT b.data FROM sync_base b JOIN sync_meta m ON m.key='unpinned:'||substr(b.key,6) WHERE b.key LIKE 'song:%'",
            ),
          )
        ).map((r) => JSON.parse(String(r.data)).id)
      case 'repin':
        return batch([statement("DELETE FROM sync_meta WHERE key LIKE 'unpinned:%'")])
      case 'disconnect':
        return batch([
          statement('DELETE FROM sync_meta'),
          statement('DELETE FROM sync_remote'),
          statement('DELETE FROM sync_base'),
        ])
      case 'details': {
        const stats = (await query(statement(`SELECT
          (SELECT coalesce(sum(size),0) FROM midi_files WHERE path_key NOT IN (SELECT path_key FROM midi_bin) AND (${syncSourceSql})) AS bytes,
          (SELECT count(DISTINCT song_id) FROM takes) AS practised`)))[0]
        // SQLite extensions vary across mobile OS versions. An unavailable
        // optional statistic must not hide the other counts.
        try {
          stats.database = (await query(statement('SELECT page_count*page_size AS bytes FROM pragma_page_count,pragma_page_size')))[0].bytes
        } catch {}
        try {
          stats.seconds = (await query(statement("SELECT coalesce(sum(json_extract(data,'$.realSec')),0) AS seconds FROM takes")))[0].seconds
        } catch {
          const rows = await query(statement('SELECT data FROM takes'))
          stats.seconds = rows.reduce((total, row) => total + (Number(JSON.parse(String(row.data))?.realSec) || 0), 0)
        }
        return stats
      }
      case 'counts':
        return (await query(statement(`SELECT
          (SELECT count(*) FROM midi_files WHERE path_key NOT IN (SELECT path_key FROM midi_bin) AND (${syncSourceSql})) AS song,
          (SELECT count(*) FROM takes) AS take,
          (SELECT count(*) FROM lesson_checkpoints) AS checkpoint,
          (SELECT count(*) FROM training_attempts) AS attempt`)))[0]
      case 'inventory':
        return (
          await query(
            statement(`SELECT f.path,f.digest,f.size,coalesce(x.playback_key,f.fingerprint) AS fingerprint,x.title AS scoreTitle,x.composer,a.work_key AS workKey,a.difficulty AS listedDifficulty,s.id AS local,m.data AS metadata,b.removed,r.data AS resetAt,
        (SELECT count(*) FROM takes WHERE song_id=s.id) AS takes,
        s.history IS NOT NULL AS history,v.data AS curriculum,c.data AS progress,c.saved_at AS saved
        FROM midi_files f JOIN songs s USING(path_key) LEFT JOIN song_arrangements a ON a.song_id=s.id LEFT JOIN score_documents x ON x.digest=f.digest LEFT JOIN lesson_checkpoints c ON s.id=c.song_id
        LEFT JOIN sync_meta r ON r.key='reset:'||s.id LEFT JOIN midi_bin b USING(path_key) LEFT JOIN midi_lessons m ON s.id=m.song_id LEFT JOIN curriculum_versions v ON s.id=v.song_id`),
          )
        ).map(({ curriculum, metadata, ...row }) => ({
          lesson: metadata ? JSON.parse(String(metadata)) : undefined,
          ...row,
          grade: curriculum ? JSON.parse(String(curriculum)).edit?.level : undefined,
        }))
      case 'attempts':
        return (await query(statement('SELECT data FROM training_attempts'))).map((r) => JSON.parse(String(r.data)))
      case 'saveAttempts':
        return batch(p.map(trainingWrite))
      case 'meta':
        return (await query(statement('SELECT data FROM sync_meta WHERE key=?', p.key)))[0]?.data
      case 'set':
        return batch([statement('INSERT OR REPLACE INTO sync_meta VALUES(?,?)', p.key, p.value)])
      case 'bases':
        return query(statement('SELECT key,data FROM sync_base'))
      case 'base':
        return batch(
          p.map((r: any) =>
            statement('INSERT OR REPLACE INTO sync_base VALUES(?,?)', r.key, JSON.stringify(r.data)),
          ),
        )
      case 'remote':
        return (await query(statement('SELECT data FROM sync_remote'))).map((r) => JSON.parse(String(r.data)))
      case 'page': {
        const commands = p.events.map((r: Change) =>
          statement('INSERT OR REPLACE INTO sync_remote VALUES(?,?,?)', r.kind, r.id, JSON.stringify(r)),
        )
        if (p.clear) commands.unshift(statement('DELETE FROM sync_remote'))
        commands.push(statement("INSERT OR REPLACE INTO sync_meta VALUES('cursor',?)", JSON.stringify(p.cursor)))
        return batch(commands)
      }
      case 'lesson':
        if (p.lesson?.digest !== p.digest) throw Error('Invalid lesson digest')
        return batch(lessonWrites(exact ? p.path : songPathKey(p.path), p.lesson))
      case 'history':
      case 'apply': {
        const row = (await query(statement('SELECT path,path_key,digest FROM midi_files WHERE path=?', p.path)))[0]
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
        if (p.checkpoint) commands.push(...checkpointWrites(p.path, p.checkpoint.progress, key, p.checkpoint.at))
        if (commands.length) await batch(commands)
        return
      }
      default:
        throw Error('Unsupported sync request')
    }
  }
}
