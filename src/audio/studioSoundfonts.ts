const DEFAULT_SELECTION = 'generaluser-gs'
const BUNDLED_BANK = 'GeneralUser-GS'

interface SoundBanks {
  setPriority(order: string[]): Promise<void>
  addSoundBank(bytes: ArrayBuffer, id: string): Promise<void>
  deleteSoundBank(id: string): Promise<void>
}

/** The worklet shares one response channel for bank operations. Keep those
 *  operations sequential, and only apply the latest requested soundfont. */
export function createStudioSoundfontLoader(
  banks: SoundBanks,
  read: (id: string) => Promise<ArrayBuffer | null>,
) {
  let active: string | null = null
  let pending: { id: string; done: Promise<void> } | null = null
  return function select(id: string): Promise<void> {
    if (pending?.id === id) return pending.done
    const before = pending?.done.catch(() => {}) ?? Promise.resolve()
    const done = before.then(async () => {
      if (pending?.id !== id || id === active) return
      const old = active
      if (id === DEFAULT_SELECTION) {
        if (old) await banks.deleteSoundBank(old)
        active = null
        return
      }

      const bytes = await read(id)
      if (pending?.id !== id) return
      if (!bytes) throw new Error(`Soundfont is not available: ${id}`)
      // Keep the old bank available until the replacement is ready.
      await banks.addSoundBank(bytes, id)
      if (pending?.id !== id) {
        await banks.deleteSoundBank(id)
        return
      }

      await banks.setPriority(old ? [id, BUNDLED_BANK, old] : [id, BUNDLED_BANK])
      active = id
      if (old) await banks.deleteSoundBank(old)
    }).finally(() => {
      if (pending?.done === done) pending = null
    })
    pending = { id, done }
    return done
  }
}
