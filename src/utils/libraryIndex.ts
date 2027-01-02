import type { LibraryFile } from '../types'
import { sortBySong } from './libraryNames'

export type FolderGroup = { folder: string; files: LibraryFile[] }

function buildIndex(files: LibraryFile[], root: string | null, hidden: string[], songFirst: boolean) {
  const filesByPath = new Map<string, LibraryFile>()
  const hiddenPaths = new Set(hidden)
  const visibleFiles = hiddenPaths.size ? [] as LibraryFile[] : files
  const byFolder = new Map<string, LibraryFile[]>()
  const rootFiles: LibraryFile[] = []
  const prefix = root === null ? null : root.replaceAll('\\', '/').replace(/\/$/, '') + '/'
  for (const file of files) {
    filesByPath.set(file.path, file)
    if (hiddenPaths.has(file.path)) continue
    if (visibleFiles !== files) visibleFiles.push(file)
    const path = file.path.replaceAll('\\', '/')
    const slash = prefix && path.startsWith(prefix) ? path.indexOf('/', prefix.length) : -1
    if (!prefix || slash < 0) {
      rootFiles.push(file)
      continue
    }
    const folder = path.slice(prefix.length, slash)
    const group = byFolder.get(folder)
    if (group) group.push(file)
    else byFolder.set(folder, [file])
  }
  if (songFirst) for (const [folder, songs] of byFolder) byFolder.set(folder, sortBySong(songs))
  return { filesByPath, hiddenPaths, visibleFiles, byFolder, rootFiles: songFirst ? sortBySong(rootFiles) : rootFiles }
}

// The Files view unmounts when the library closes or the player visits Queue.
// Retain one ordering per immutable file list. A refresh releases the old index.
const indexes = new WeakMap<LibraryFile[], {
  root: string | null; hidden: string[]; songFirst: boolean; index: ReturnType<typeof buildIndex>
}>()

export function libraryIndex(files: LibraryFile[], root: string | null, hidden: string[], songFirst: boolean) {
  const cached = indexes.get(files)
  if (cached && cached.root === root && cached.hidden === hidden && cached.songFirst === songFirst) return cached.index
  const index = buildIndex(files, root, hidden, songFirst)
  indexes.set(files, { root, hidden, songFirst, index })
  return index
}

function priority(folder: string) {
  const name = folder.toLowerCase()
  return name === 'praxiano' ? 0 : name === 'demo' ? 1 : 2
}

// Empty folder names arrive separately. Merge them without sorting songs again.
export function folderGroups(byFolder: Map<string, LibraryFile[]>, names: string[]): FolderGroup[] {
  const groups = new Map(byFolder)
  for (const name of names) if (!groups.has(name)) groups.set(name, [])
  return Array.from(groups, ([folder, files]) => ({ folder, files }))
    .sort((a, b) => priority(a.folder) - priority(b.folder) || a.folder.localeCompare(b.folder))
}
