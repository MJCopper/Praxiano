/** Dispatch visual events in time order with just one pending timer. */
export function scheduleVisualTimeline<T extends { at: number }>(events: T[], dispatch: (event: T) => void, anchor = performance.now()) {
  events.sort((a, b) => a.at - b.at)
  let cursor = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let cancelled = false

  const scheduleNext = () => {
    if (cancelled || cursor >= events.length) return
    timer = setTimeout(tick, Math.max(0, Math.ceil(anchor + events[cursor].at - performance.now())))
  }
  function tick() {
    timer = undefined
    const elapsed = performance.now() - anchor
    while (!cancelled && cursor < events.length && events[cursor].at <= elapsed) dispatch(events[cursor++])
    scheduleNext()
  }
  scheduleNext()
  return () => {
    cancelled = true
    clearTimeout(timer)
  }
}
