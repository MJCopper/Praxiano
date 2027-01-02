import assert from 'node:assert/strict'
import { folderGroups, libraryIndex } from './libraryIndex'

export function runLibraryIndexTest(): number {
  const root = 'C:/Songs/'
  const files = ['B - Song 9.mid', 'A - Song 10.mid', 'Pop/Nested/Track.mid', 'Other/Hidden.mid']
    .map(name => ({ path: (root + name).replaceAll('/', '\\'), name: name.split('/').at(-1)! }))
  const editions = ['Rock','Pop'].map(category => ({name:'Study.mxl',path:root+'Lessons/'+category+'/Study.mxl', catalogueCategory:category}))
  const nested = libraryIndex(editions,root,[],false)
  assert.deepEqual(folderGroups(nested.byFolder,['Lessons']).map(g=>g.folder),['Lessons/Pop','Lessons/Rock'])
  const corrected = [editions[0],{...editions[1], catalogueCategory:'Rock'}].map(f=>({...f,workKey:'same'}))
  const regrouped = libraryIndex(corrected,root,[],false)
  assert.deepEqual(regrouped.byFolder.get('Lessons/Rock'),corrected)
  assert.equal(regrouped.filesByPath.get(corrected[1].path),corrected[1])
  const hidden = [files[3].path]
  const first = libraryIndex(files, root, hidden, false)
  assert.deepEqual(first.rootFiles, files.slice(0, 2))
  assert.deepEqual(first.visibleFiles, files.slice(0, 3))
  assert.equal(first.filesByPath.get(files[3].path), files[3])
  assert.deepEqual(first.byFolder.get('Pop'), [files[2]])
  assert.equal(libraryIndex(files, root, hidden, false), first)
  const groups = folderGroups(first.byFolder, ['Empty', 'Pop', 'Demo', 'Praxiano'])
  assert.deepEqual(groups.map(g => g.folder), ['Praxiano', 'Demo', 'Empty', 'Pop'])
  assert.equal(groups[3].files, first.byFolder.get('Pop'))
  assert.equal(first.byFolder.size, 1)
  const visible = libraryIndex(files, root, [], false)
  assert.deepEqual(visible.byFolder.get('Other'), [files[3]])
  assert.equal(libraryIndex(files, 'C:/Song', hidden, false).rootFiles.length, 3)
  const sorted = libraryIndex([...files].reverse(), root, hidden, true)
  assert.deepEqual(sorted.rootFiles, files.slice(0, 2))
  return 0
}
