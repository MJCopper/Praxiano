import assert from 'node:assert/strict'
import { inTimeOrder, scheduleNoteTimeline } from './noteTimeline'

export async function runNoteTimelineTest(): Promise<number> {
  const seen: number[] = []
  const edited = [{ time: 2, id: 2 }, { time: 1, id: 1 }, { time: 2, id: 3 }]
  await new Promise<void>(resolve => {
    scheduleNoteTimeline([inTimeOrder(edited), [], [{ time: 2, id: 4 }, { time: 3, id: 5 }]],
      1, 2, performance.now() - 1100, () => .01, event => {
        seen.push(event.id)
        if (event.id === 5) resolve()
      })
  })
  assert.deepEqual(seen, [1, 2, 3, 4, 5], 'stable ties across tracks and unsorted edits')
  assert.deepEqual(edited.map(n => n.id), [2, 1, 3], 'editor order is preserved')

  const future = Array.from({ length: 20000 }, (_, time) => ({ time }))
  assert.equal(inTimeOrder(future), future)
  let reads = 0
  const indexed = future.map(n => ({ get time() { reads++; return n.time } }))
  const cancel = scheduleNoteTimeline([future], 0, 1, performance.now(), () => 0, () => seen.push(-1))
  cancel()
  const anchor = performance.now()
  await new Promise<void>(resolve => {
    const stop = scheduleNoteTimeline([indexed, indexed], 19999, 1, anchor, () => .015, note => {
      seen.push(note.time)
      stop()
      resolve()
    })
  })
  assert.ok(reads < 50, 'late seek uses binary search on each prepared track')
  assert.ok(performance.now() - anchor >= 15, 'output latency applies to the first note after seeking')
  assert.deepEqual(seen, [1, 2, 3, 4, 5, 19999], 'cancel even during a chord')
  return 0
}
