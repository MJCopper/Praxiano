export type Outcome = 'success' | 'retry' | 'interrupted' | 'blocked' | 'preview'
type Clock = {
  now: () => number
  set: (fn: () => void, delay: number) => () => void
}
const realClock: Clock = {
  now: Date.now,
  set(fn, delay) {
    const timer = setTimeout(fn, delay)
    return () => clearTimeout(timer)
  },
}

// One timer owns the next attempt. A change arriving during a request belongs
// to the next batch, even when its three-second delay expires before we finish.
export function syncScheduler(hooks: {
  enabled: () => boolean
  available: () => boolean
  run: (poll: boolean) => void
  pending: (dirty: boolean) => void
  next?: (time?: number) => void
}, clock = realClock) {
  let cancel: (() => void) | undefined
  let running = false, disposed = false, blocked = false
  let dirty = false, inFlight = false, failures = 0
  let due = 0, retryAt = 0, poll = false
  function arm() {
    cancel?.()
    cancel = undefined
    if (disposed || running || blocked || !hooks.enabled() || !hooks.available()) {
      hooks.next?.()
      return
    }
    hooks.next?.(Math.max(due, retryAt, clock.now()))
    cancel = clock.set(() => {
      cancel = undefined
      if (!disposed && !running && !blocked && hooks.enabled() && hooks.available()) hooks.run(poll && !dirty)
    }, Math.max(0, Math.max(due, retryAt) - clock.now()))
  }
  function schedule(change = false, reconnect = false) {
    if (disposed || (!hooks.enabled() && !running)) return
    if (change) dirty = true
    if (reconnect) retryAt = 0
    hooks.pending(dirty || inFlight)
    // A playback/visibility wake after a clean sync only needs the remote cursor.
    // Local edits, startup and interrupted full passes still require inventory.
    if (dirty) poll = false
    due = clock.now() + 3000
    arm()
  }
  return {
    schedule,
    start() {
      cancel?.()
      hooks.next?.()
      running = true
      inFlight = dirty
      dirty = false
    },
    finish(result: Outcome) {
      running = false
      if (disposed) return
      if (result !== 'success') dirty ||= inFlight
      inFlight = false
      hooks.pending(dirty)
      if (result !== 'preview') blocked = result === 'blocked'
      // An interrupted pull may already have advanced the cursor before applying records.
      if (result === 'interrupted') poll = false
      if (result === 'retry') {
        retryAt = clock.now() + Math.min(60000, 5000 * 2 ** Math.min(failures++, 4))
        due = retryAt
        poll = false
      } else if (result === 'success') {
        failures = retryAt = 0
        poll = !dirty
        if (poll) due = clock.now() + 60000
      } else if (!dirty) {
        due = clock.now() + (result === 'preview' ? 60000 : 3000)
      }
      arm()
    },
    reset() {
      cancel?.()
      blocked = dirty = inFlight = poll = false
      failures = retryAt = 0
      hooks.next?.()
      hooks.pending(false)
    },
    dispose() { disposed = true; cancel?.(); hooks.next?.() },
  }
}
