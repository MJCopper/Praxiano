import type { LibraryFile } from '../types'
import { sortBySong } from './libraryNames'

export type FolderGroup = { folder: string; files: LibraryFile[] }

// Keep the physical path for playback and history. A corrected edition can
// follow a sibling into its catalogue category under the same collection root.
export function catalogueDirectory(files: LibraryFile[]) {
  const directory = (file: LibraryFile) => {
    const path = file.path.replaceAll('\\', '/')
    return path.slice(0, path.lastIndexOf('/'))
  }
  const homes = new Map<string,Set<string>>()
  for (const f of files) {
    if (!f.workKey || !f.catalogueCategory) continue
    const dir = directory(f)
    if (!dir.endsWith('/'+f.catalogueCategory)) continue
    const group = homes.get(f.workKey) ?? new Set<string>()
    group.add(dir)
    homes.set(f.workKey,group)
  }
  return (file: LibraryFile) => {
    const dir = directory(file)
    if (!file.workKey || !file.catalogueCategory || /[\\/]/.test(file.catalogueCategory)) return dir
    const preferred = dir.slice(0,dir.lastIndexOf('/')+1) + file.catalogueCategory
    return homes.get(file.workKey)?.has(preferred) ? preferred : dir
  }
}

function buildIndex(files: LibraryFile[], root: string | null, hidden: string[], songFirst: boolean) {
  const directoryFor = catalogueDirectory(files)
  const filesByPath = new Map<string, LibraryFile>()
  const hiddenPaths = new Set(hidden)
  const visibleFiles = hiddenPaths.size ? [] as LibraryFile[] : files
  const folderByPath = new Map<string,string>()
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
    // Show imported catalogue categories separately inside a shared collection root.
    const directory = directoryFor(file).slice(prefix.length)
    const folder = file.catalogueCategory && directory.endsWith('/'+file.catalogueCategory)
      ? directory : path.slice(prefix.length, slash)
    folderByPath.set(file.path,folder)
    const group = byFolder.get(folder)
    if (group) group.push(file)
    else byFolder.set(folder, [file])
  }
  if (!songFirst && visibleFiles.some(f=>f.workTitle)) {
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
    const byTitle = (a:LibraryFile,b:LibraryFile) => collator.compare(a.workTitle || a.name,b.workTitle || b.name)
    rootFiles.sort(byTitle)
    for (const songs of byFolder.values()) songs.sort(byTitle)
  }
  if (songFirst) for (const [folder, songs] of byFolder) byFolder.set(folder, sortBySong(songs))
  return { filesByPath, folderByPath, hiddenPaths, visibleFiles, byFolder, rootFiles: songFirst ? sortBySong(rootFiles) : rootFiles }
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
  const parents = new Set([...groups.keys()].filter(k=>k.includes('/')).map(k=>k.split('/')[0]))
  for (const name of names) if (!groups.has(name) && !parents.has(name)) groups.set(name, [])
  return Array.from(groups, ([folder, files]) => ({ folder, files }))
    .sort((a, b) => priority(a.folder) - priority(b.folder) || a.folder.localeCompare(b.folder))
}
