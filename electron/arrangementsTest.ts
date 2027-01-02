import { songLabel, arrangementIndex } from '../src/utils/arrangementIndex'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { practiceDatabase } from './practiceDatabase'
import { planImports } from '../src/practice/songImport'
import { libraryGroups } from '../src/practice/libraryGroups'
import type { LocalSong } from '../src/sync/local'

export async function runArrangementsTest() {
  const root = await mkdtemp(join(tmpdir(),'arrangements-'))
  const data = join(root,'db')
  let db = practiceDatabase(data)
  const inventory = async (): Promise<LocalSong[]> => db.sync('inventory')
  const midi = Buffer.from('4d546864000000060000000101e04d54726b0000000400ff2f00','hex')
  try {
    db.library.initialize(join(root,'library'),false)
    for (const [i,level] of ['Beginner','Beginner','Advanced',''].entries()) {
      const dir = join(root,'edition-'+i)
      await mkdir(dir)
      midi[13] = 120+i
      await writeFile(join(dir,'file.mid'),midi)
      await writeFile(join(dir,'file.json'),JSON.stringify({
        official_title:'Study', official_author:'Composer', arranger:'Editor '+i, difficulty:level,
      }))
      await db.library.importFolder(dir,false,async summary => {
        assert.equal(summary.added,1)
        return 'update'
      })
      const songs = await inventory()
      assert.equal(songs.length,i+1)
      assert.equal(new Set(songs.map(s => s.workKey)).size,1)
    }
    const files = db.library.files()
    const groups = arrangementIndex(files)
    assert.equal(groups.collapse(files).length,1)
    assert.equal(files[0].workTitle,'Composer - Study')
    assert.equal(groups.versions(files[2])?.length,4)
    assert.equal(groups.versions(files[0])?.filter(f=>f.difficulty==='Beginner').length,2)
    assert.equal(arrangementIndex(files.slice(0,1)).versions(files[0]),undefined)
    const rows = (await inventory()).sort((a,b) => a.path.localeCompare(b.path))
    assert.deepEqual(rows.map(r => r.listedDifficulty),['Beginner','Beginner','Advanced',null])
    assert.equal(libraryGroups(rows,'Other arrangements')?.size,4)
    assert.equal(libraryGroups(rows,'Older revisions')?.size,0)
    assert.equal(new Set(rows.map(r => r.lesson?.id)).size,4)
    assert.equal(planImports([{path:'New/Study - Easy.mid',digest:'a'}],
      [{path:'Old/Study - Easy.mid',digest:'b'}]).summary.added,1)
    const [a,b,c] = rows
    const meta = {...a.lesson!,workId:a.workKey,workTitle:'Study',aliases:['Etude'],
      arranger:'Editor',hasChords:true,hasFingering:true,sourceId:'edition-A'}
    const folder = join(root,'edition-0')
    await writeFile(join(folder,'Lessons.json'),JSON.stringify({version:1,lessons:[{...meta,path:'file.mid'}]}))
    await db.library.importFolder(folder,false,async summary=>{
      assert.equal(summary.unchanged,1)
      return 'update'
    })
    const entry = db.library.files().find(f=>f.path===a.path)!
    assert.equal(songLabel(entry),'Study')
    assert.equal(songLabel({...entry,name:'Raw filename - Easy.mid'}),'Study')
    assert(entry.hasChords && entry.hasFingering && entry.searchTerms?.includes('Etude'))
    assert.equal(entry.arranger,'Editor')
    assert.equal(entry.artist, 'Composer')
    assert.equal(entry.title, 'Study')
    await rm(join(folder,'Lessons.json'))
    db.checkpoint(a.path,{cue:11})
    db.checkpoint(b.path,{cue:22})
    const split = {...c.lesson!,artist:'Artist - Duo',title:'Variation',workId:'independent:test',custom:true}
    await db.sync('manage',{op:'details',items:[{path:c.path,digest:c.digest,lesson:split}]})
    assert.equal(new Set((await inventory()).map(s=>s.workKey)).size,2)
    const dir = join(root,'edition-0')
    midi[13] = 128
    await writeFile(join(dir,'file.mid'),midi)
    await db.library.importFolder(dir,false,async ()=>'both')
    const retained = await inventory()
    assert.equal(retained.filter(r=>r.listedDifficulty==='Beginner').length,3)
    assert.equal(new Set(retained.map(r=>r.lesson?.id)).size,5)
    db.close()
    // Simulate an existing library predating the membership table.
    const raw = new DatabaseSync(join(data,'history.sqlite'))
    const saved = raw.prepare('SELECT artist,title FROM song_metadata WHERE song_id=?').get(c.local)
    assert.deepEqual({...saved}, {artist:split.artist,title:split.title})
    raw.exec('DROP TABLE song_metadata')
    raw.close()
    db = practiceDatabase(data)
    const migrated = (await inventory()).find(s => s.path === c.path)!
    assert.equal(migrated.workKey, split.workId)
    assert.equal(migrated.artist, split.artist)
    assert.equal(migrated.title, split.title)
    db.close()
    const legacy = new DatabaseSync(join(data,'history.sqlite'))
    legacy.exec('DROP TABLE song_arrangements')
    legacy.close()
    db = practiceDatabase(data)
    const after = await inventory()
    assert.equal(new Set(after.map(s=>s.workKey)).size,2)
    assert.equal(after.find(s=>s.path===c.path)?.workKey,split.workId)
    assert.equal(JSON.parse(after.find(s=>s.path===a.path)!.progress!).cue,11)
    assert.equal(JSON.parse(after.find(s=>s.path===b.path)!.progress!).cue,22)
    await db.sync('lesson',{path:c.path,digest:c.digest,lesson:{...split,workId:a.workKey,artist:'New artist',title:'New title'}})
    assert.equal(new Set((await inventory()).map(s=>s.workKey)).size,1)
    const synced = db.library.files().find(f => f.path === c.path)!
    assert.equal(synced.artist, 'New artist')
    assert.equal(synced.title, 'New title')
  } finally {
    db.close()
    await rm(root,{recursive:true,force:true})
  }
  return 0
}
