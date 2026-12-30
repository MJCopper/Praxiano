import { syncChanged } from '../sync/changes'
import type { TakeRecord } from './take'

// ── Practice history per song (practice stage 4) ────────────────────────────
// Every session's numbers, kept by the song's place in the Library (they
// follow renames and moves in Praxiano), in Praxiano's own data folder, never in
// the file. The notes you played are kept for the last few sessions only, for
// the review (stage 5); older sessions keep the numbers. Outside Electron
// (tests) it lives in memory.

export interface SessionRecord {
  id: number                 // when it started
  notes: number              // how many notes your part had then (to tell later if the song changed)
  takes: TakeRecord[]
}
export interface SongHistory { v: 1; sessions: SessionRecord[] }

/** How many recent sessions keep the notes you played (Q10, suggested 5) */
export const KEEP_PLAYED = 5

const empty = (): SongHistory => ({ v: 1, sessions: [] })

/** The history with `session` added or brought up to date; only the last
 *  KEEP_PLAYED sessions keep the notes you played */
export function withSession(h: SongHistory, session: SessionRecord, keepPlayed = KEEP_PLAYED): SongHistory {
  const sessions = h.sessions.filter(s => s.id !== session.id).concat(session).sort((a, b) => a.id - b.id)
  const cut = sessions.length - keepPlayed
  return {
    v: 1,
    sessions: sessions.map((s, i) => (i >= cut || !s.takes.some(k => k.played)
      ? s
      : { ...s, takes: s.takes.map(({ played: _p, ...k }) => k) })),
  }
}

export const allTakes = (h: SongHistory | null, except?: number): TakeRecord[] =>
  (h?.sessions ?? []).filter(s => s.id !== except).flatMap(s => s.takes)

// ── On disk, through the main process ───────────────────────────────────────
const api = () => (typeof window !== 'undefined' ? (window as any).electronAPI : undefined)
const memory = new Map<string, SongHistory>()
const checkpoints = new WeakMap<SessionRecord, import('./historySql').TimedCheckpoint>()
const unsaved = new Map<string, Map<number, SessionRecord>>()
const reading = new Map<string, Promise<SongHistory>>()
const key = (p: string) => typeof document !== 'undefined' && document.documentElement.classList.contains('praxiano-android')
  ? p : p.replace(/\\/g, '/').toLowerCase()

function readHistory(song: string): Promise<SongHistory> {
  const k = key(song)
  const saved = memory.get(k)
  if (saved) return Promise.resolve(saved)
  const pending = reading.get(k)
  if (pending) return pending
  const load = Promise.resolve().then(async () => {
    let h: SongHistory = empty()
    const got = await api()?.practiceLoad?.(song)
    if (got && Array.isArray(got.sessions)) h = got as SongHistory
    const latest = memory.get(k)
    if (latest) return latest
    if (reading.get(k) === load) memory.set(k, h)
    return h
  }).finally(() => { if (reading.get(k) === load) reading.delete(k) })
  reading.set(k, load)
  return load
}

export function loadHistory(song: string): Promise<SongHistory> {
  if (unsaved.has(key(song))) return enqueue(() => flushSessions(song))
  return readHistory(song).catch(() => cachedHistory(song) ?? empty())
}

/** The history as last read or written (null until loaded) */
export const cachedHistory = (song: string): SongHistory | null => memory.get(key(song)) ?? null

let writing: Promise<unknown> = Promise.resolve()
export const pendingHistoryWrites = () => writing
function enqueue<T>(action: () => Promise<T>): Promise<T> {
  const result = writing.then(action)
  writing = result.catch(() => {})
  return result
}

async function flushSessions(song: string): Promise<SongHistory> {
  const k = key(song)
  const pending = unsaved.get(k)
  let previous: SongHistory
  try {
    previous = await readHistory(song)
  } catch (error) {
    // Keep the new takes for another attempt without replacing unread rows.
    console.warn('[Praxiano] Could not load practice history before saving', error)
    return [...(pending?.values() ?? [])].reduce((history, session) => withSession(history, session), empty())
  }
  if (!pending || unsaved.get(k) !== pending) return previous

  const history = [...pending.values()].reduce((result, session) => withSession(result, session), previous)
  memory.set(k, history)
  try {
    let latest: import('./historySql').TimedCheckpoint | undefined
    for (const session of pending.values()) {
      const checkpoint = checkpoints.get(session)
      if (checkpoint && (!latest || checkpoint.at >= latest.at)) latest = checkpoint
    }
    const saved = await api()?.practiceSave?.(song, history, latest)
    if (saved === false) throw new Error('Practice history write failed')
    if (unsaved.get(k) === pending) unsaved.delete(k)
    syncChanged()
  } catch (error) {
    console.warn('[Praxiano] Practice history will be retried', error)
  }
  return history
}

const queuedSaves = new Set<{ song: string }>()

export function saveSession(song: string, session: SessionRecord, progress?: TakeRecord['lesson']): Promise<SongHistory> {
  if (progress) checkpoints.set(session, { at: Date.now(), progress })
  const entry = { song }
  queuedSaves.add(entry)
  return enqueue(() => {
    queuedSaves.delete(entry)
    const k = key(entry.song)
    const pending = unsaved.get(k) ?? new Map<number, SessionRecord>()
    pending.set(session.id, session)
    unsaved.set(k, pending)
    return flushSessions(entry.song)
  })
}

/** The platform has moved the persisted history. Reload it using the new path. */
export function remapHistoryPaths(paths: ReadonlyMap<string, string>) {
  for (const entry of queuedSaves) entry.song = paths.get(entry.song) ?? entry.song
  for (const [from, to] of paths) {
    const source = key(from), target = key(to)
    if (source === target) continue
    reading.delete(source)
    reading.delete(target)
    memory.delete(source)
    memory.delete(target)
    const pending = unsaved.get(source)
    if (!pending) continue
    unsaved.delete(source)
    unsaved.set(target, new Map([...pending, ...(unsaved.get(target) ?? [])]))
    void enqueue(() => flushSessions(to))
  }
}

export function forgetHistory(song: string): Promise<void> {
  return enqueue(async () => {
    await api()?.practiceForget?.(song)
    const k = key(song)
    unsaved.delete(k)
    memory.set(k, empty())
  })
}

export function invalidateSyncedHistory(song:string){
  const k=key(song)
  if(!unsaved.has(k)){memory.delete(k);reading.delete(k)}
}
