import { readdirSync, statSync } from 'fs'
import { readdir, stat, realpath } from 'fs/promises'
import { join } from 'path'
import type { LibraryFile } from '../src/types'

// ── Library scan — the recursive walk behind the Library folder picker.
// Follows symlinks: Dirent reports the entry's own type, never its target,
// so a linked .mid is neither a file nor a directory and would be skipped
// without the statSync below. Broken links are skipped silently, as
// unreadable directories are. ─────────────────────────────────────────────
const LIBRARY_EXT = /\.(mid|midi|kar|musicxml|xml|mxl|gp|gp3|gp4|gp5|gpx|cap)$/i

export async function scanMidiFolder(folderPath: string, inaccessible?: (dir: string) => void): Promise<LibraryFile[]> {
  // Traverse in directory order so an alias and its real path are still listed
  // once under the first path reached. Await disk I/O without blocking Electron.
  const visited = new Set<string>()
  const results: LibraryFile[] = []
  async function scanDir(dir: string): Promise<void> {
    let entries
    try {
      const real = await realpath(dir)
      if (visited.has(real)) return
      visited.add(real)
      entries = await readdir(dir, { withFileTypes: true })
    } catch { inaccessible?.(dir); return }

    for (const entry of entries) {
      const path = join(dir, entry.name)
      let kind: Pick<typeof entry, 'isDirectory' | 'isFile'> = entry
      if (entry.isSymbolicLink()) {
        try { kind = await stat(path) } catch { continue }
      }
      if (kind.isDirectory()) await scanDir(path)
      else if (kind.isFile() && LIBRARY_EXT.test(entry.name)) results.push({ name: entry.name, path })
    }
  }
  await scanDir(folderPath)
  return results.sort((a, b) => a.name.localeCompare(b.name))
}

// Subfolder names one level below the Library folder, empty ones included.
// A linked folder counts as a folder, so it shows in the folder list and in
// "Move to folder" like any other; a broken link is left out.
export function listFolderNames(folderPath: string): string[] {
  try {
    return readdirSync(folderPath, { withFileTypes: true })
      .filter(e => {
        if (e.isDirectory()) return true
        if (!e.isSymbolicLink()) return false
        try { return statSync(join(folderPath, e.name)).isDirectory() } catch { return false }
      })
      .map(e => e.name)
  } catch { return [] }
}
