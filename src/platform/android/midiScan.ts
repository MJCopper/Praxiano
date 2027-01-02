// Access requests share a pending scan. Hardware changes during that scan
// require a fresh snapshot, even if the first request fails.
export function midiScanner<T>(read: () => Promise<T>, publish: (snapshot: T) => void) {
  let pending: Promise<void> | undefined
  let changed = false
  async function scan() {
    try {
      do {
        changed = false
        let snapshot: T
        try {
          snapshot = await read()
        } catch (error) {
          if (changed) continue
          throw error
        }
        if (!changed) publish(snapshot)
      } while (changed)
    } finally {
      pending = undefined
    }
  }
  return (deviceChanged = false) => {
    if (pending && deviceChanged) changed = true
    return pending ??= Promise.resolve().then(scan)
  }
}
