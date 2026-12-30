/** Find the first event at or after the cut, or strictly after it when the
 *  event at the cut has already been applied. Timelines are in time order. */
export function eventCursor(events: readonly { time: number }[], time: number, inclusive = true): number {
  let low = 0, high = events.length
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2)
    const at = events[mid].time
    if (at < time || (!inclusive && at === time)) low = mid + 1
    else high = mid
  }
  return low
}
