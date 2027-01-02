import { DatabaseSync } from 'node:sqlite'
import { describe } from '../../src/practice/songImport.ts'
import { zipSync } from 'fflate'
import { songKey } from '../../src/utils/songIdentity.ts'
import { newReport } from '../../src/sync/diagnostics.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { service } from '../server.mts'
import { synchronize } from '../../src/sync/client.ts'
import { practiceDatabase } from '../../electron/practiceDatabase.ts'
import { join, relative } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'

test('independent libraries sync songs, progress, checkpoints and renames', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'praxis-')),
    token = randomUUID()
  const server = service(join(dir, 'server.sqlite'), token).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port
  const options = { url, token, folder: '', progressOnly: false }
  let sent = 0
  const stores = []
  t.after(async () => {
    for (const s of stores) s.close()
    server.close()
    await once(server, 'close')
    rmSync(dir, { recursive: true, force: true })
  })
  function create(device) {
    const root = join(dir, device, 'songs'),
      db = practiceDatabase(join(dir, device))
    stores.push(db)
    const lib = db.library
    lib.initialize(root, false)
    let marks = { tags: [], favourite: false }
    let inventories = 0, previewCounts, refreshes = 0, batches = 0
    const hooks = {
      libraryChanged() { refreshes++ },
      previewCounts(value) { previewCounts = value.counts },
      busy: () => false,
      invalidate() {},
      moved() {},
      marks: (song, value, hasPath) => {
        if (song && value) {
          assert.ok(hasPath(song.absolute), 'marks see the current local inventory')
          assert.ok(!hasPath(join(root, 'Missing.mid')))
        }
        if (value) marks = { tags: value.tags, favourite: value.favourite, ...(value.hands ? {hands:value.hands} : {}) }
        return marks
      },
      async local(action, p) {
        if (action === 'inventory') inventories++
        if (action === 'saveAttempts') batches++
        if (action === 'inventory')
          return (await db.sync(action)).map((s) => ({ ...s, absolute: s.path, path: relative(root, s.path) }))
        if (action === 'read') {
          sent++
          return lib.read(p.path).toString('base64')
        }
        if (action === 'import') return lib.importBytes(join(root, p.path), Buffer.from(p.bytes, 'base64'), p.previous, p.lesson)
        if (action === 'rename') return lib.move([{ oldPath: p.path, newPath: join(root, p.to) }])
        return db.sync(action, p)
      },
    }
    return {
      db,
      lib,
      path: join(root, 'Study.mid'),
      busy: value => { hooks.busy = () => value },
      marks: (value) => hooks.marks(null, value),
      sync: (preview = false) => synchronize(options, hooks, preview),
      inspect: async (verify = false, wifiDeferred = false) => {
        const report = newReport()
        const readOnly = new Set(['meta','inventory','history','attempts','read','bases','remote','unpinned','policy','purges'])
        await synchronize(options, { ...hooks, report, verify, wifiDeferred,
          local: (action,input) => {
            assert.ok(readOnly.has(action), 'Preview attempted to write ' + action)
            return hooks.local(action,input)
          },
          marks: (song,value) => { assert.equal(value,undefined); return hooks.marks(song) },
        }, true)
        return report
      },
      poll: () => synchronize(options, {...hooks, poll: true}),
      inventories: () => inventories,
      refreshes: () => refreshes,
      batches: () => batches,
      previewCounts: () => previewCounts,
    }
  }
  const a = create('PC'),
    b = create('Phone')
  const bytes = Buffer.from('4d546864000000060000000101e04d54726b0000000400ff2f00', 'hex')
  a.lib.write(a.path, bytes)
  assert.match(await a.sync(true), /1 local/)
  assert.deepEqual(a.previewCounts(), { song: 0, take: 0, checkpoint: 0, attempt: 0 })
  assert.equal((await a.db.sync('counts')).song, 1)
  assert.equal(await a.db.sync('meta', {key:'cursor'}), undefined)
  const initial = await a.inspect()
  assert.deepEqual(initial.items.upload,['Study.mid'])
  assert.equal(initial.info.devices.length,0)
  assert.deepEqual((await a.inspect(false,true)).items.wifi,['Study.mid · upload'])
  await b.sync()
  assert.equal(b.lib.files().length, 0)
  const hands = { mode:'Smart', count:6, auto:{1:'R'}, manual:{2:'L'}, version:'test' }
  a.marks({ favourite: true, tags: [], hands })
  await a.sync()
  const pending = await b.inspect()
  assert.deepEqual(pending.items.download,['Study.mid'])
  assert.deepEqual(pending.items.receive,['Study.mid · marks'])
  assert.equal(pending.info.bytes, bytes.length)
  assert.equal(b.lib.files().length,0)
  await b.poll()
  assert.deepEqual(b.marks(), a.marks())
  assert.deepEqual(b.marks().hands, hands)
  assert.deepEqual(b.lib.read(b.path), bytes)
  const scans = b.inventories()
  assert.equal(await b.poll(), '')
  assert.equal(b.inventories(), scans, 'idle poll skips inventory when nothing changed')
  for (const [app, hand] of [
    [a, 'R'],
    [b, 'L'],
  ]) {
    app.db.save(app.path, {
      v: 1,
      sessions: [{ id: 1, notes: 1, takes: [{ at: 3, hand, realSec: 75, wait: true, played: [[0, 60]] }] }],
    })
  }
  const history = await a.db.sync('history', { path: a.path, digest: (await a.db.sync('inventory'))[0].digest })
  assert.equal(history.sessions[0].takes[0].played, undefined)
  a.db.checkpoint(a.path, { cue: 4 })
  a.marks({ favourite: true, tags: ['Test'] })
  a.db.training({ id: '100/12345', at: 100, exercise: 'scale' })
  assert.equal((await a.inspect()).items.send.length,4)
  await a.sync()
  assert.equal((await b.inspect()).items.receive.length,4)
  await b.sync()
  await a.sync()
  await b.sync()
  assert.equal(a.refreshes(), 0, 'local uploads do not reload the library')
  assert.equal(b.refreshes(), 1, 'only the initial download changes the file list')
  assert.deepEqual(b.marks(), a.marks())
  assert.equal(b.marks().hands, undefined, 'restoring the original also clears the remote plan')
  assert.equal((await b.db.sync('attempts')).length, 1)
  assert.equal((await a.db.sync('attempts')).length, 1)
  assert.equal(b.db.checkpoints(b.path)[0].progress.cue, 4)
  for (const app of [a, b]) {
    const expected = { song: 1, take: 2, checkpoint: 1, attempt: 1 }
    const details = await app.db.sync('details')
    assert.equal(details.seconds,150)
    assert.equal(details.practised,1)
    assert.equal(details.bytes,bytes.length)
    const { metrics } = JSON.parse(await app.db.sync('meta', {key:'cursor'})).snapshot
    assert.deepEqual(metrics, {folders:0,practised:1,seconds:150,favourite:1})
    assert.deepEqual({ ...await app.db.sync('counts') }, expected)
    assert.deepEqual(JSON.parse(await app.db.sync('meta', {key:'cursor'})).snapshot.counts, expected)
    const takes = app.db.load(app.path).sessions.flatMap((s) => s.takes)
    assert.deepEqual(takes.map((t) => t.hand).sort(), ['L', 'R'])
    assert.equal(takes.filter((t) => t.played).length, 1)
  }
  for (let i = 1; i <= 101; i++) a.db.training({ id: 'attempt-' + i, at: i, exercise: 'scale' })
  await a.sync()
  await b.sync()
  assert.equal(b.batches(), 3, 'one initial batch and two batches for 101 records')
  assert.equal((await b.db.sync('counts')).attempt, 102)
  a.lib.move([{ oldPath: a.path, newPath: a.path + '2.mid' }])
  await a.sync()
  await b.sync()
  assert.equal(b.db.load(b.path + '2.mid').sessions[0].takes.length, 2)
  assert.equal(sent, 1)
  const checked = await b.inspect(true)
  assert.ok(checked.verified)
  assert.deepEqual(checked.items,{})
  assert.equal(checked.localVerified,1)
  assert.equal(checked.serverVerified,1)
  assert.equal(checked.info.devices.length,2)
  // Older servers do not advertise in-place checksums or device details.
  const originalFetch = globalThis.fetch
  let downloadedForVerification = 0
  try {
    globalThis.fetch = async (url,init) => {
      if (url.endsWith('/info')) {
        const {diagnostics,version,...legacy} = await (await originalFetch(url,init)).json()
        return Response.json(legacy)
      }
      assert.ok(!url.endsWith('/blobs/verify') && !url.endsWith('/diagnostics'))
      if (url.includes('/blobs/')) downloadedForVerification++
      return originalFetch(url,init)
    }
    const legacy = await b.inspect(true)
    assert.equal(legacy.info,undefined)
    assert.equal(legacy.verified,true)
    assert.deepEqual(legacy.items,{})
    assert.equal(downloadedForVerification,1)
    await assert.rejects(b.inspect(true,true),/Wi-Fi/)
    assert.equal(downloadedForVerification,1)
  } finally { globalThis.fetch = originalFetch }
  assert.equal(b.refreshes(), 2, 'remote rename refreshes the library')
  const c = create('Second')
  const other = Buffer.from(bytes)
  other[13] = 128
  c.lib.write(c.path + '2.mid', other)
  assert.ok((await c.inspect(true)).items.conflict.length)
  await c.sync()
  assert.equal(c.lib.files().length, 2, 'keep different MIDI under the same name')
  assert.deepEqual(c.lib.read(c.path + '2.mid'), bytes)
  assert.deepEqual(c.lib.read(c.lib.files().find(f => f.name.includes('local')).path), other)
  await b.db.sync('unpin', {path: b.path + '2.mid'})
  b.lib.remove(b.path + '2.mid')
  await b.sync()
  assert.equal(b.lib.files().length, 0)
  await b.db.sync('repin')
  await b.sync()
  assert.deepEqual(b.lib.read(b.path + '2.mid'), bytes)

  const before = (await b.db.sync('inventory'))[0].local
  const lesson = {id:randomUUID(),digest:(await import('node:crypto')).createHash('sha256').update(other).digest('hex'),
    category:'Studies',artist:'',title:'Study',difficulty:'Hard',simple:false,revision:2}
  a.lib.replaceSong(a.path, other, {from:a.path+'2.mid',digest:a.lib.info(a.path+'2.mid').digest},lesson)
  await a.sync()
  b.busy(true)
  await b.sync()
  assert.deepEqual(b.lib.read(b.path+'2.mid'),bytes)
  b.busy(false)
  assert.deepEqual((await b.inspect()).items.download,['Study.mid'])
  await b.sync()
  assert.deepEqual(b.lib.read(b.path),other)
  assert.equal(b.lib.files().length,1)
  const updated = (await b.db.sync('inventory'))[0]
  assert.equal(updated.local,before)
  assert.equal(updated.lesson.id,lesson.id)
  assert.equal(updated.progress,null)
  assert.ok(b.db.load(b.path).sessions[0].takes.every(t => t.revisionDigest))
  assert.deepEqual(b.marks(),a.marks())
  await a.sync()
  await b.sync()
  assert.equal((await b.db.sync('counts')).take,2)
  assert.equal((await a.db.sync('counts')).take,2)
  assert.deepEqual((await b.inspect(true)).items,{})
  const fresh = create('Tablet')
  await fresh.sync()
  assert.equal((await fresh.db.sync('counts')).take,2)
  assert.ok(fresh.db.load(fresh.path).sessions[0].takes.every(t => t.revisionDigest))
  assert.deepEqual(fresh.marks(),a.marks())
  a.db.checkpoint(a.path, { cue: 7 })
  await a.sync()
  await b.sync()
  assert.equal(JSON.parse((await b.db.sync('inventory'))[0].progress)?.cue,7)
  const next = Buffer.from(bytes)
  next[13] = 130
  a.lib.write(a.path,next,true)
  await a.sync()
  await b.sync()
  assert.equal(b.lib.files().length,1)
  assert.deepEqual(b.lib.read(b.path),next)
  assert.equal((await b.db.sync('inventory'))[0].local,before)
  async function manage(client,op) {
    const row=(await client.db.sync('inventory'))[0]
    await client.db.sync('manage',{op,items:[row]})
  }
  await manage(a,'trash')
  assert.equal(a.lib.files().length,0)
  await a.sync()
  await b.sync()
  assert.equal(b.lib.files().length,0)
  await manage(b,'restore')
  await b.sync()
  await a.sync()
  assert.equal(a.lib.files().length,1)
  assert.equal((await a.db.sync('counts')).take,2)
  await manage(a,'reset')
  await a.sync()
  await b.sync()
  await a.sync()
  assert.equal((await b.db.sync('counts')).take,0)
  assert.equal((await a.db.sync('counts')).take,0)
  await b.inspect()
  assert.equal(b.previewCounts().take, 0)
  assert.equal(b.previewCounts().checkpoint, 0)
  assert.deepEqual({...await b.db.sync('sharedCounts')}, b.previewCounts())
  a.db.save(a.path,{v:1,sessions:[{id:101,notes:1,takes:[{at:102,hand:'R',realSec:1}]}]})
  await a.sync()
  await b.sync()
  assert.equal((await b.db.sync('counts')).take,1,'only takes recorded after the reset return')
  const divergent = Buffer.from(bytes)
  divergent[13] = 129
  b.lib.write(b.path,divergent,true)
  a.lib.write(a.path,bytes,true)
  await a.sync()
  await b.sync()
  assert.equal(b.lib.files().length,2)
  assert.deepEqual(b.lib.read(b.path),bytes)
  assert.deepEqual(b.lib.read(b.lib.files().find(f => f.name.includes('local')).path),divergent)

  const scores = create('Score-PC'), receiver = create('Score-Phone')
  options.folder = 'Scores'
  const makeXml = pitch => Buffer.from(`<?xml version="1.0"?>
    <score-partwise version="4.0">
      <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
      <part id="P1"><measure number="1">
        <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
        <note><pitch><step>${pitch}</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
      </measure></part>
    </score-partwise>`)
  const mxl = Buffer.from(zipSync({
    'META-INF/container.xml': Buffer.from('<container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>'),
    'score.xml': makeXml('C'),
  }))
  const sourceFiles = [['Piece.xml', makeXml('C')], ['Other.musicxml', makeXml('D')], ['Test.mxl', mxl]]
  for (const [name,data] of sourceFiles) await scores.lib.importBytes(join(scores.lib.root(),'Scores',name), data)
  const song = join(scores.lib.root(),'Scores','Piece.xml')
  const target = join(receiver.lib.root(),'Scores','Piece.xml')
  scores.db.save(song,{v:1,sessions:[{id:201,notes:1,takes:[{at:202,hand:'R',realSec:1}]}]})
  scores.db.checkpoint(song,{cue:2})
  scores.marks({favourite:true,tags:['score'],hands:{...hands,count:1,manual:{0:'R'},auto:{}}})
  const scoreFetch = globalThis.fetch
  globalThis.fetch = async (...args) => {
    const res = await scoreFetch(...args)
    if (!String(args[0]).endsWith('/info')) return res
    const info = await res.json()
    delete info.formats
    return Response.json(info)
  }
  try { assert.match(await scores.sync(true), /3 scores skipped/) }
  finally { globalThis.fetch = scoreFetch }
  await scores.sync()
  options.progressOnly = true
  await receiver.sync()
  assert.equal(receiver.lib.files().length,0)
  options.progressOnly = false
  await receiver.sync()
  assert.equal((await receiver.db.sync('counts')).song,3)
  assert.equal((await receiver.db.sync('details')).bytes,sourceFiles.reduce((n,[,data])=>n+data.length,0))
  const rows = await receiver.db.sync('inventory')
  for (const [name,data] of sourceFiles) {
    const path = join(receiver.lib.root(),'Scores',name)
    assert.deepEqual(receiver.lib.read(path),data)
    const row = rows.find(r=>r.path===path)
    const playback = Buffer.from(await receiver.lib.scorePlayback(path,row.digest),'base64')
    assert.equal(playback.toString('ascii',0,4),'MThd')
    assert.equal(row.fingerprint,songKey(Uint8Array.from(playback).buffer))
  }
  assert.equal((await receiver.db.sync('counts')).take,1)
  assert.deepEqual(receiver.marks(),scores.marks())
  const prior=rows.find(r=>r.path===target)
  assert.equal(JSON.parse(prior.progress).cue,2)
  assert.equal((await receiver.inspect(true)).localVerified,3)
  await scores.lib.importBytes(song,makeXml('E'),{from:song,digest:scores.lib.info(song).digest})
  await scores.sync()
  await receiver.sync()
  assert.deepEqual(receiver.lib.read(target),makeXml('E'))
  const current=(await receiver.db.sync('inventory')).find(r=>r.path===target)
  assert.equal(current.local,prior.local)
  assert.notEqual(current.fingerprint,prior.fingerprint)
  assert.equal(current.progress,null)
  assert.equal((await receiver.db.sync('counts')).take,1)

  const versions = (await scores.db.sync('inventory')).filter(s=>/\.(musicxml|mxl)$/.test(s.path))
  await scores.db.sync('manage',{op:'details',items:versions.map(({path,digest})=>({path,digest,
    lesson:{...describe(path,digest,randomUUID()),workId:'independent:sync-group',workTitle:'Study',custom:true,difficulty:'Beginner',
      arrangement:'Edition',arranger:'Editor',aliases:['Alias'],hasFingering:true,hasLyrics:true,hasChords:true,sourceId:path.split(/[\\/]/).pop()}
  }))})
  await scores.sync()
  await receiver.sync()
  const linked = (await receiver.db.sync('inventory')).filter(s=>s.workKey==='independent:sync-group')
  assert.deepEqual(linked.map(s=>s.listedDifficulty),['Beginner','Beginner'])
  assert.equal(new Set(linked.map(s=>s.lesson.sourceId)).size,2)
  assert(linked.every(s=>s.lesson.hasLyrics && s.lesson.hasFingering && s.lesson.hasChords && s.lesson.aliases[0]==='Alias'))
  const display = receiver.lib.files().filter(f=>f.workKey==='independent:sync-group')
  assert.equal(display.length,2)
  assert(display.every(f=>f.workTitle==='Study' && f.arranger==='Editor' && f.searchTerms.includes('Alias')))

  // The uploader has no lesson manifest. The recipient must not reinterpret
  // a renamed path, or the two devices will group the same file differently.
  options.folder = 'Parity'
  const owner = create('Owner'), peer = create('Peer')
  const songPath = (app,name) => join(app.lib.root(),'Parity',name+'.mid')
  const original = songPath(owner,'First - Original')
  const renamed = songPath(owner,'Second - Renamed')
  owner.lib.write(original,bytes)
  owner.lib.move([{oldPath:original,newPath:renamed}])
  await owner.sync()
  await peer.sync()
  const entry = async app => (await app.db.sync('inventory'))[0]
  const originalEntry = await entry(owner)
  const remoteEntry = await entry(peer)
  for (const key of ['artist','title','workKey']) assert.equal(remoteEntry[key],originalEntry[key])
  const changeArtist = async (app, artist) => {
    const {path,digest,lesson} = await entry(app)
    await app.db.sync('manage',{op:'details',items:[{path,digest,lesson:{...lesson,artist,custom:true}}]})
  }
  await changeArtist(peer,'Local edit')
  const moved = songPath(owner,'New location')
  owner.lib.move([{oldPath:renamed,newPath:moved}])
  await owner.sync()
  await peer.sync()
  await owner.sync()
  assert.equal((await entry(peer)).artist,'Local edit')
  assert.equal((await entry(owner)).artist,'Local edit')
  assert.equal((await entry(peer)).path,songPath(peer,'New location'))
  await changeArtist(owner,'Owner edit')
  await changeArtist(peer,'Peer edit')
  await owner.sync()
  assert((await peer.inspect()).items.conflict?.length)
  await peer.sync()
  assert.equal((await entry(peer)).artist,'Peer edit')

  assert.ok(originalEntry.uid)
  assert.equal(remoteEntry.uid,originalEntry.uid)
  assert.equal((await entry(owner)).uid,originalEntry.uid)
  const manageDir=(app,op,extra)=>app.db.sync('manage',{op,items:[],...extra})
  const dirName='Parity/Empty'
  await manageDir(owner,'move',{create:[dirName]})
  await owner.sync()
  await peer.sync()
  assert((await peer.db.sync('policy')).folders.includes(dirName))
  const firstId=(await peer.db.sync('policy')).ids[dirName]
  assert.equal(firstId,(await owner.db.sync('policy')).ids[dirName])
  const newName='Parity/Moved'
  await manageDir(owner,'move',{drop:dirName,create:[newName],moveTo:newName})
  await owner.sync()
  await peer.sync()
  assert.equal((await peer.db.sync('policy')).ids[newName],firstId)
  assert(!(await peer.db.sync('policy')).folders.includes(dirName))
  await manageDir(peer,'move',{drop:newName,create:[dirName],moveTo:dirName})
  await peer.sync()
  await owner.sync()
  assert.equal((await owner.db.sync('policy')).ids[dirName],firstId)
  await manageDir(peer,'trash',{drop:dirName})
  await peer.sync()
  await owner.sync()
  assert(!(await owner.db.sync('policy')).folders.includes(dirName))
  await manageDir(owner,'restore',{binFolder:dirName,create:[dirName]})
  await owner.sync()
  await peer.sync()
  assert((await peer.db.sync('policy')).folders.includes(dirName))
  options.folder=''
  await manageDir(owner,'retention',{days:60})
  await owner.sync()
  await peer.sync()
  assert.equal((await peer.db.sync('policy')).days,60)
  const replica=create('Restored')
  await replica.sync()
  assert.equal((await replica.db.sync('policy')).days,60)
  assert((await replica.db.sync('policy')).folders.includes(dirName))
  options.folder='Parity'
  await peer.sync()
  await replica.sync()
  const restored = new DatabaseSync(join(dir,'Restored','history.sqlite'),{readOnly:true})
  // A preview cannot empty the bin. Purge the test copy only after its deletion has synced.
  const removal=songPath(owner,'Discard')
  owner.lib.write(removal,bytes)
  await owner.sync()
  await peer.sync()
  await replica.sync()
  const discard=async (app,op)=>{
    const item=(await app.db.sync('inventory')).find(r=>r.path.endsWith('Discard.mid'))
    assert(item)
    await app.db.sync('manage',{op,items:[item]})
    return item.uid
  }
  const discarded=await discard(owner,'trash')
  await owner.sync()
  await peer.sync()
  // Offline practice after the deletion is a conflict, never silently lost.
  const offline=songPath(replica,'Discard')
  replica.db.save(offline,{v:1,sessions:[{id:12,notes:1,takes:[{at:14,hand:'R',realSec:1}]}]})
  await discard(owner,'purge')
  await owner.inspect()
  assert.equal((await owner.db.sync('purges')).length,1)
  await owner.sync()
  await peer.sync()
  await replica.sync()
  await peer.sync()
  assert.equal((await owner.db.sync('purges')).length,0)
  assert.equal(replica.db.load(offline).sessions[0].takes.length,1)
  assert((await replica.inspect()).items.conflict.some(x=>x.includes('Discard')))
  assert(!(await peer.db.sync('inventory')).some(r=>r.uid===discarded))
  assert(!((await peer.db.sync('remote')).some(r=>r.kind==='song'&&r.id===discarded)))
  assert.deepEqual(owner.lib.read(moved),bytes)
  // Compare every shared column, including nested collections, by primary key.
  const serverDB = new DatabaseSync(join(dir,'server.sqlite'),{readOnly:true})
  const clientDB = new DatabaseSync(join(dir,'Peer','history.sqlite'),{readOnly:true})
  try {
    const tables = serverDB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name GLOB 'shared_*'").all()
    assert(tables.length >= 18)
    for (const {name} of tables) {
      const primary = serverDB.prepare('PRAGMA table_info('+name+')').all().filter(c=>c.pk).map(c=>c.name)
      const sql='SELECT * FROM '+name+' ORDER BY '+primary.join(',')
      assert.deepEqual(clientDB.prepare(sql).all(),serverDB.prepare(sql).all(),name)
      assert.deepEqual(restored.prepare(sql).all(),serverDB.prepare(sql).all(),'snapshot '+name)
    }
    assert.equal(serverDB.prepare("SELECT artist FROM shared_songs WHERE path='Parity/New location.mid'").get().artist,'Owner edit')
    assert.equal(serverDB.prepare("SELECT count(*) AS n FROM shared_aliases WHERE alias='Alias'").get().n,2)
    assert(serverDB.prepare('SELECT count(*) AS n FROM shared_hands').get().n>0)
  } finally { serverDB.close(); clientDB.close(); restored.close() }
})
