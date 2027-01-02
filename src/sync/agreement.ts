// Three-way sync needs equality against the last agreed state, even after the
// remote snapshot advances. Keep fingerprints, never a third copy of a score.
import { sha256 } from '@noble/hashes/sha2'
import { bytesToHex } from '@noble/hashes/utils'
import type { SqlRow, SqlStatement } from '../practice/historySql'

export const agreementSchema = `CREATE TABLE IF NOT EXISTS sync_agreement (
  kind TEXT NOT NULL, uid TEXT NOT NULL, version INTEGER, path TEXT, deleted INTEGER,
  digest TEXT, days INTEGER, signature TEXT, portable TEXT, had_hands INTEGER,
  PRIMARY KEY(kind,uid))`

export function fingerprint(value: unknown) {
  if (value === undefined) return null
  const text = JSON.stringify(value, (_, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(
          Object.keys(x)
            .sort()
            .map((k) => [k, x[k]]),
        )
      : x,
  )
  return bytesToHex(sha256(text))
}
export function portableMarks({ favourite, tags, grade, pair }: any) {
  return fingerprint({ favourite, tags, grade, pair })
}
export function agreement(key: string, d: any) {
  switch (key.split(':', 1)[0]) {
    case 'song':
      return {
        id: d.id,
        version: d.version,
        path: d.path,
        digest: d.digest,
        deleted: !!d.deleted,
        signature: d.signature ?? fingerprint(d.lesson),
      }
    case 'marks':
      return {
        digest: d.digest,
        signature: fingerprint(d),
        portable: portableMarks(d),
        hadHands: d.hands !== undefined,
      }
    case 'checkpoint':
      return { digest: d.digest, signature: fingerprint(d) }
    case 'folder':
      return { version: d.version, deleted: !!d.deleted, path: d.path }
    case 'retention':
      return { days: d.days, version: d.version }
    case 'reset':
      return { version: d.version }
    default:
      throw Error('Unknown sync agreement')
  }
}
const q = (sql: string, ...args: SqlStatement['args']): SqlStatement => ({ sql, args })
export function saveAgreement({ key, data: d }: { key: string; data: any }): SqlStatement[] {
  const [kind, id] = key.split(':')
  const song = kind === 'song'
  if (!id || (song && (!d.id || !/^\d+$/.test(id)))) throw Error('Invalid sync agreement')
  const commands: SqlStatement[] = []
  if (song)
    commands.push(
      q(
        'INSERT INTO song_identity SELECT id,? FROM songs WHERE id=? ON CONFLICT(song_id) DO UPDATE SET uid=excluded.uid',
        d.id,
        Number(id),
      ),
    )
  commands.push(
    q(
      `INSERT OR REPLACE INTO sync_agreement
    (kind,uid,version,path,deleted,digest,days,signature,portable,had_hands)
    VALUES(?,?,?,?,?,?,?,?,?,?)`,
      kind,
      song ? d.id : id,
      d.version ?? null,
      d.path ?? null,
      d.deleted == null ? null : +d.deleted,
      d.digest ?? null,
      d.days ?? null,
      d.signature ?? null,
      d.portable ?? null,
      d.hadHands == null ? null : +d.hadHands,
    ),
  )
  return commands
}
export const readAgreements = q(`SELECT a.*,i.song_id FROM sync_agreement a
 LEFT JOIN song_identity i ON a.kind='song' AND a.uid=i.uid WHERE a.kind!='song' OR i.song_id IS NOT NULL`)
export function decodeAgreement(r: SqlRow) {
  const key = r.kind + ':' + (r.kind === 'song' ? r.song_id : r.uid)
  const data =
    r.kind === 'marks'
      ? { digest: r.digest, signature: r.signature, portable: r.portable, hadHands: !!r.had_hands }
      : r.kind === 'checkpoint'
        ? { digest: r.digest, signature: r.signature }
        : agreement(key, { ...r, id: r.uid })
  return { key, data }
}
// Read old tables only during upgrade. Each page migrates and retires its
// original rows in one transaction. Older mobile bridges cannot drop tables.
export function* migrateAgreements(): Generator<SqlStatement | SqlStatement[], void, SqlRow[]> {
  const tables = yield q(
    "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('sync_base','sync_song_base')",
  )
  for (const { name } of tables) {
    const songs = name === 'sync_song_base'
    let cursor = 0
    for (;;) {
      const rows = yield q(
        songs
          ? 'SELECT b.rowid AS n,b.*,i.uid FROM sync_song_base b LEFT JOIN song_identity i USING(song_id) WHERE b.rowid>? ORDER BY b.rowid LIMIT 100'
          : 'SELECT rowid AS n,key,data FROM sync_base WHERE rowid>? ORDER BY rowid LIMIT 100',
        cursor,
      )
      if (!rows.length) break
      const page: SqlStatement[] = []
      for (const row of rows) {
        const key = songs ? 'song:' + row.song_id : String(row.key)
        cursor = Number(row.n)
        // An unknown old record must not block opening the whole library.
        // Leave it intact, and advance past it even if the full page is legacy.
        if (!/^(song|marks|checkpoint|reset|retention|folder):[^:]+$/.test(key)) continue
        let parsed
        try {
          parsed = JSON.parse(String(songs ? (row.prior_metadata ?? null) : row.data))
        } catch {
          continue
        }
        const old = songs
          ? {
              ...row,
              id: row.uid,
              lesson: parsed ?? undefined,
            }
          : parsed
        if (
          !old ||
          typeof old !== 'object' ||
          (key.startsWith('song:') && (!old.id || !/^song:[0-9]+$/.test(key)))
        )
          continue
        page.push(...saveAgreement({ key, data: agreement(key, old) }))
        page.push(
          songs
            ? q('DELETE FROM sync_song_base WHERE song_id=?', row.song_id)
            : q('DELETE FROM sync_base WHERE key=?', key),
        )
      }
      if (page.length) yield page
    }
  }
}
