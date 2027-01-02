import { eventCursor } from './eventCursor'

type Timed = { time: number }
type Cursor<T> = { notes: readonly T[]; index: number; order: number }

// The editor can move notes out of order. Never reorder its live data.
export function inTimeOrder<T extends Timed>(notes: readonly T[]): readonly T[] {
  return notes.every((n, i) => !i || notes[i - 1].time <= n.time)
    ? notes : notes.slice().sort((a, b) => a.time - b.time)
}

// Merge time-ordered tracks as they play. Only the next event on each track is queued,
// with one timer for the entire song. Track order breaks simultaneous ties.
export function scheduleNoteTimeline<T extends Timed>(
  tracks: readonly (readonly T[])[], start: number, ratio: number, anchor: number,
  latency: () => number, dispatch: (note: T, track: number) => void, afterTick?: () => void,
) {
  const queue: Cursor<T>[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let cancelled = false
  const time = (c: Cursor<T>) => c.notes[c.index].time

  // Descending order makes the next event a constant-time pop. The
  // common single-track case never has to move another cursor.
  function insert(cursor: Cursor<T>) {
    const at = time(cursor)
    let i = queue.length
    while (i > 0) {
      const prior = queue[i - 1]
      const other = time(prior)
      if (other > at || (other === at && prior.order > cursor.order)) break
      queue[i] = prior
      i--
    }
    queue[i] = cursor
  }

  tracks.forEach((notes, order) => {
    const index = eventCursor(notes, start)
    if (index < notes.length) insert({ notes, index, order })
  })

  function schedule() {
    if (cancelled || !queue.length) return
    const origin = anchor + latency() * 1000
    const deadline = origin + (time(queue[queue.length - 1]) - start) * 1000 / ratio
    timer = setTimeout(tick, Math.max(0, Math.ceil(deadline - performance.now())))
  }

  function tick() {
    timer = undefined
    const elapsed = performance.now() - anchor - latency() * 1000
    while (!cancelled && queue.length) {
      const cursor = queue[queue.length - 1]
      if ((time(cursor) - start) * 1000 / ratio > elapsed) break
      queue.pop()
      const note = cursor.notes[cursor.index++]
      dispatch(note, cursor.order)
      if (cursor.index < cursor.notes.length) insert(cursor)
    }
    afterTick?.()
    schedule()
  }
  schedule()
  return () => {
    cancelled = true
    clearTimeout(timer)
  }
}
