import type { LibraryFile } from '../types'

export function arrangementIndex(files: LibraryFile[]) {
  const groups = new Map<string, LibraryFile[]>()
  for (const file of files) {
    if (!file.workKey) continue
    const versions = groups.get(file.workKey)
    if (versions) versions.push(file)
    else groups.set(file.workKey, [file])
  }
  // Collapse after filtering so a match on any version finds the song.
  function collapse(rows: LibraryFile[]) {
    const seen = new Set<string>()
    return rows.filter(({workKey}) => {
      if (!workKey) return true
      if (seen.has(workKey)) return false
      seen.add(workKey)
      return true
    })
  }
  function versions(file: LibraryFile) {
    const list = file.workKey && groups.get(file.workKey)
    return list && list.length > 1 ? list : undefined
  }
  return { collapse, versions }
}

// Catalogue imports may all have the same generic filename.
export function songLabel(file: LibraryFile) {
  return file.workTitle && /^file\./i.test(file.name) ? file.workTitle : file.name
}
