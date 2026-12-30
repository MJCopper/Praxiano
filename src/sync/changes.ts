// Notify the scheduler only after local persistence succeeds.
export function syncChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent?.(new Event('praxiano-progress-saved'))
}

// Close can follow a checkpoint or exercise submission before its IPC reply.
const writes = new Set<Promise<unknown>>()
export function syncAfterWrite<T>(write: Promise<T>): Promise<T> {
  writes.add(write)
  return write.then(result => {
    syncChanged()
    return result
  }).finally(() => writes.delete(write))
}

export const pendingSyncWrites = () => Promise.allSettled([...writes])
