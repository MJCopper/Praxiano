import type { QueueState } from './practiceQueue'

// ── One playlist, two views (6. 12. 2026, the user: "one playlist, adapted to
// the mode"). The playlist is one list of songs; a filter at its top decides
// which of them you see, and the arrows, the end of a song and the Pick a song
// card follow what you see:
//   playback mode: Songs (default) | Lessons
//   practice mode: Lessons (default) | To prepare
// A lesson is a song ready to practise. To prepare: a song that can become a
// lesson but isn't one yet (a song Praxiano hasn't read yet counts here too, so
// it never goes missing). A song with no piano part, or notes no lesson can
// be made of, shows only under Songs. Songs holds what isn't a lesson yet (19.
// 12., the user: "we don't need to show the ready made lessons in the all tab"),
// so each song is in one tab. 'all' is the playlist without tabs, as in 1.8. ───────────────────────────────────────

export type QueueView = 'all' | 'songs' | 'lessons' | 'prepare'
export type SongKind = 'lesson' | 'prepare' | 'cant'
export interface QueueViews { playback: 'songs' | 'lessons'; practice: 'lessons' | 'prepare' }
export const DEFAULT_QUEUE_VIEWS: QueueViews = { playback: 'songs', practice: 'lessons' }

export function inView(view: QueueView, kind: SongKind | undefined): boolean {
  if (view === 'all') return true
  if (view === 'songs') return kind !== 'lesson'
  if (view === 'lessons') return kind === 'lesson'
  return kind !== 'lesson' && kind !== 'cant'
}

/** The places in the playlist of the songs this view shows, in playlist order */
export function viewIndexes(paths: string[], view: QueueView, kindOf: (path: string) => SongKind | undefined): number[] {
  const out: number[] = []
  paths.forEach((p, i) => { if (view === 'all' || inView(view, kindOf(p))) out.push(i) })
  return out
}

// viewIndexes produces ascending playlist positions.
function insertionIndex(shown: readonly number[], index: number): number {
  let low = 0, high = shown.length
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2)
    if (shown[mid] < index) low = mid + 1
    else high = mid
  }
  return low
}

/** Next (+1) or previous (-1) song this view shows, wrapping at the ends. */
export function stepInView(q: QueueState, shown: readonly number[], dir: 1 | -1): number | null {
  if (!shown.length || (shown.length === 1 && shown[0] === q.index)) return null
  return nextInView(q, shown, dir) ?? (dir === 1 ? shown[0] : shown[shown.length - 1])
}

/** The next or previous song this view shows, with no wrapping. */
export function nextInView(q: QueueState, shown: readonly number[], dir: 1 | -1): number | null {
  const at = insertionIndex(shown, q.index)
  if (dir === -1) return shown[at - 1] ?? null
  return shown[at + Number(shown[at] === q.index)] ?? null
}

/** Saved views, checked */
export function restoreQueueViews(saved: unknown): QueueViews {
  const v = (saved && typeof saved === 'object' ? saved : {}) as Partial<Record<keyof QueueViews, unknown>>
  return {
    playback: v.playback === 'lessons' ? 'lessons' : 'songs',
    practice: v.practice === 'prepare' ? 'prepare' : 'lessons',
  }
}
