import { runLyricsScan, LYRICS_BATCH } from './lyricsScan'

export async function runLyricsScanTest(): Promise<number> {
  let fail = 0
  function check(ok: boolean, message: string) {
    if (!ok) { fail++; console.error(message) }
  }
  const paths = [...Array.from({ length: 45 }, (_, i) => i + '.mid'), 'tab.gp5', 'song.KAR']
  const files = paths.map(path => ({
    path, lyrics: path === 'song.KAR' ? true : path === '0.mid' ? false : undefined,
  }))
  const batches: string[][] = []
  const saved: ReadonlySet<string>[] = []
  let busy = true
  const deps = {
    check: async (ps: string[]) => {
      check(!busy, 'parsing waits for playback')
      batches.push(ps)
      return ps.map(path => ({ path, lyrics: path === '7.mid' }))
    },
    save: (songs: ReadonlySet<string>) => { saved.push(songs) },
    isActive: () => true,
    isBusy: () => busy,
    pause: async () => { busy = false },
  }
  await runLyricsScan(files, deps)
  check(saved[0].has('song.KAR') && saved[0].size === 1, 'cached results available before backfill')
  check(batches.every(b => b.length <= LYRICS_BATCH), 'small backfill batches')
  check(batches.flat().length === 44 && !batches.flat().includes('0.mid'), 'skip cached and non-MIDI songs')
  check(saved.at(-1)?.has('7.mid') === true && saved.at(-1)?.size === 2, 'backfill preserves cached songs')
  saved.length = batches.length = 0
  await runLyricsScan(files, { ...deps, isActive: () => !batches.length })
  check(saved.length === 1 && batches.length === 1, 'cancelled scan cannot publish stale results')
  batches.length = 0
  await runLyricsScan([{ path: 'vocal.mid', lyrics: true }, { path: 'silent.mid', lyrics: false }], deps)
  check(!batches.length && saved.at(-1)?.size === 1, 'cached lyrics need no backfill')
  await runLyricsScan([], deps)
  check(saved.at(-1)?.size === 0, 'empty library clears marks')
  return fail
}
