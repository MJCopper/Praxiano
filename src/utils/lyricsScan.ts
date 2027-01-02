type Song = { path: string; lyrics?: boolean }
export const LYRICS_BATCH = 20

// Read cached SQLite flags in bulk. Only legacy or outdated entries need MIDI parsing.
export async function runLyricsScan(files: readonly Song[], d: {
  check: (paths: string[]) => Promise<Song[]>
  save: (paths: ReadonlySet<string>) => void
  isActive: () => boolean
  isBusy: () => boolean
  pause: (ms: number) => Promise<void>
}) {
  if (!d.isActive()) return
  const found = new Set<string>()
  const pending: string[] = []
  for (const { path, lyrics } of files) {
    if (!/\.(mid|midi|kar)$/i.test(path)) continue
    if (lyrics == null) pending.push(path)
    else if (lyrics) found.add(path)
  }
  d.save(pending.length ? new Set(found) : found)
  let published = found.size
  for (let i = 0; i < pending.length; i += LYRICS_BATCH) {
    while (d.isActive() && d.isBusy()) await d.pause(1000)
    if (!d.isActive()) return
    const rows = await d.check(pending.slice(i, i + LYRICS_BATCH))
    if (!d.isActive()) return
    for (const row of rows) if (row.lyrics) found.add(row.path)
    if (found.size !== published && (i % 500 === 0 || i + LYRICS_BATCH >= pending.length)) {
      d.save(new Set(found))
      published = found.size
    }
    if (i + LYRICS_BATCH < pending.length) await d.pause(40)
  }
}
