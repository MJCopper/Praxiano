import { zipSync } from 'fflate'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { service } from '../server.mts'

test('two clients, retries, stale edits, pagination, restart and restore', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sync-')),
    file = join(dir, 'live.sqlite'),
    key = randomUUID()
  let server, url
  const start = async (db, token) => {
    server = service(db, token).listen(0, '127.0.0.1')
    await once(server, 'listening')
    url = 'http://127.0.0.1:' + server.address().port + '/api/v1/'
  }
  const stop = async () => {
    server.close()
    await once(server, 'close')
  }
  t.after(async () => {
    if (server?.listening) await stop()
    rmSync(dir, { recursive: true, force: true })
  })
  assert.throws(() => service(file, ''))
  await start(file, key)
  for (const path of ['/v1/health', '/v1/info', '/api/info', '/api/v10/info']) {
    assert.equal((await fetch(new URL(path, url))).status, 404)
  }
  assert.equal((await fetch(url + 'health')).status, 200)
  const request = async (path, method = 'GET', body, headers = {}, token = key) =>
    fetch(url + path, {
      method,
      headers: { Authorization: 'Bearer ' + token, ...headers },
      body: Buffer.isBuffer(body) ? body : JSON.stringify(body),
    })
  const api = async (...args) => {
    const res = await request(...args)
    assert.ok(res.ok, await res.clone().text())
    return res.json()
  }
  assert.equal((await fetch(url + 'info')).status, 401)
  assert.equal((await api('info')).protocol,1)
  url=url.replace('/api/v1/','/api/v2/')
  assert.equal((await api('info')).protocol,2)
  assert.equal((await request('revisions?after=-1')).status,422)
  const { generation, diagnostics } = await api('info')
  assert.equal(diagnostics, true)
  assert.deepEqual((await api('info')).formats, ['mid','midi','kar','xml','musicxml','mxl'])
  for (const invalid of ['<unrelated/>','<score-partwise/>','PKinvalid']) {
    const data = Buffer.from(invalid)
    const hash = createHash('sha256').update(data).digest('hex')
    assert.equal((await request('blobs/'+hash,'PUT',data)).status,422)
  }
  assert.equal((await request('diagnostics','GET',undefined,{},'wrong')).status,401)
  for (const device of ['phone', 'pc']) await api('devices/' + device, 'PUT', { label: device })
  const bytes = Buffer.from('4d546864000000060000000101e04d54726b0000000400ff2f00', 'hex')
  const digest = createHash('sha256').update(bytes).digest('hex')
  const blob = 'blobs/' + digest
  assert.equal((await request(blob, 'PUT', bytes.subarray(1))).status, 422)
  assert.equal((await api(blob, 'PUT', bytes)).stored, true)
  assert.equal((await api(blob, 'PUT', bytes)).stored, false)
  assert.deepEqual((await api('blobs/missing', 'POST', { hashes: [digest] })).missing, [])
  assert.equal(await (await request(blob, 'GET', undefined, { Range: 'bytes=0-3' })).text(), 'MThd')
  const absent = '1'.repeat(64)
  assert.deepEqual((await api('blobs/verify','POST',{hashes:[digest,absent]})).invalid,[absent])
  assert.equal((await request('blobs/verify','POST',{hashes:Array(33).fill(digest)})).status,422)
  const push = async (device, ...operations) =>
    (await api('operations', 'POST', { device, generation, operations })).results.map((r) => r.status)
  const song = { op: 'one', kind: 'song', id: 'song', base: 0, data: { path: 'Piano/A.mid', digest } }
  assert.deepEqual(await push('pc', {...song,op:'mismatch',data:{path:'Bad.xml',digest}}), ['rejected'])
  assert.deepEqual(await push('pc', song), ['accepted'])
  assert.deepEqual(await push('pc', song), ['duplicate'])
  assert.deepEqual(await push('pc', { ...song, op: 'bad', id: 'bad', data: { path: '../file.mid', digest } }), [
    'rejected',
  ])
  const invalidHands = { mode: 'Smart', version: 'test', count: 2, manual: { 2: 'L' }, auto: {} }
  const marks = { op:'invalid-hands', kind:'marks', id:'song', base:0,
    data:{song:'song', digest, tags:[], favourite:false, hands:invalidHands} }
  assert.deepEqual(await push('pc', marks), ['rejected'])
  const take = (hand) => ({
    op: hand,
    kind: 'take',
    id: hand,
    base: 0,
    data: { song: 'song', digest, notes: 2, session: 1, take: { at: 2, hand, wait: true } },
  })
  assert.deepEqual(await push('phone', take('L')), ['accepted'])
  assert.deepEqual(await push('pc', take('R')), ['accepted'])
  const rejected = {...take('R'), op:'replay', id:'replay'}
  rejected.data.take.played = [[0,60]]
  assert.deepEqual(await push('pc', rejected), ['rejected'])
  assert.deepEqual(await push('pc', {...song, base:1}), ['conflict'])
  assert.equal((await request('operations','POST',{device:'pc',generation,operations:Array(101).fill(song)})).status,422)
  assert.equal((await request(blob,'GET',undefined,{Range:'bytes=999-'})).status,416)
  const page = await api('snapshot?limit=1')
  const rename = { ...song, op: 'new', base: 1, data: { digest, path: 'B.mid' } }
  assert.deepEqual(await push('pc', rename), ['accepted'])
  assert.deepEqual(await push('phone', { ...rename, op: 'stale' }), ['conflict'])
  assert.equal((await api('snapshot?after=' + page.next + '&through=' + page.through)).events.length, 2)
  await api('devices/phone','PUT',{label:'My phone',platform:'Android',version:'2.0'})
  await api('ack', 'POST', { device: 'phone', generation, cursor: page.next })
  const stats = await api('diagnostics')
  const phone = stats.devices.find(d=>d.id==='phone')
  assert.equal(phone.label,'My phone')
  assert.equal(phone.platform,'Android')
  assert.equal(phone.version,'2.0')
  assert.ok(phone.synced && phone.cursor < stats.through)
  assert.equal(stats.bytes,bytes.length)
  assert.ok(stats.database>0)
  // Exercise byte-limited pagination with a short final page and a fixed cursor.
  const large = Array.from({length: 8}, (_, i) => {
    const id = 'large-' + i
    return { op: id, id, kind: 'attempt', base: 0, data: { id, at: i, exercise: 'x'.repeat(150000) } }
  })
  for (const batch of [large.slice(0,4), large.slice(4)])
    assert.deepEqual(await push('pc', ...batch), Array(4).fill('accepted'))
  for (const route of ['snapshot', 'changes']) {
    const first = await api(route + '?after=' + stats.through)
    assert.ok(first.next < first.through)
    const rest = await api(route + '?after=' + first.next + '&through=' + first.through)
    assert.equal(rest.next, first.through)
    assert.deepEqual([...first.events, ...rest.events].map(e => e.id), large.map(e => e.id))
  }
  const xml = Buffer.from('<score-partwise><part id="P1"><measure number="1"/></part></score-partwise>')
  const compressed = Buffer.from(zipSync({
    'META-INF/container.xml': Buffer.from('<container><rootfiles><rootfile full-path="part.xml"/></rootfiles></container>'),
    'part.xml': xml,
  }))
  const scores = [
    ['musicxml',xml,'application/vnd.recordare.musicxml+xml'],
    ['mxl',compressed,'application/vnd.recordare.musicxml'],
  ]
  for (const [ext,data,mime] of scores) {
    const hash = createHash('sha256').update(data).digest('hex')
    assert.equal((await api('blobs/'+hash,'PUT',data)).stored,true)
    const item = { ...song,op:ext,id:ext,data:{path:'Study.'+ext,digest:hash} }
    assert.deepEqual(await push('pc',{...item,op:ext+'wrong',data:{...item.data,path:'Wrong.mid'}}),['rejected'])
    assert.deepEqual(await push('pc',item),['accepted'])
    const downloaded = await request('blobs/'+hash)
    assert.equal(downloaded.headers.get('Content-Type'),mime)
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),data)
  }
  const copy = join(dir, 'backup.sqlite'),
    restore = join(dir, 'restored.sqlite')
  const cli = (db, ...args) =>
    execFileSync(process.execPath, ['--experimental-strip-types', join(import.meta.dirname, '..', 'server.mts'), ...args], {
      env: { ...process.env, PRAXIANO_DB: db },
    })
  cli(file, 'backup', copy)
  // The operator mounts backups read-only. WAL snapshots require writable
  // sidecars even for a read-only connection on a fresh host.
  const { DatabaseSync } = await import('node:sqlite')
  const snapshot = new DatabaseSync(copy, {readOnly: true})
  assert.equal(snapshot.prepare('PRAGMA journal_mode').get().journal_mode, 'delete')
  const expected = snapshot.prepare('SELECT * FROM shared_songs ORDER BY id').all()
  snapshot.close()
  await stop()
  // Simulate a pre-upgrade server. Current state must rebuild from heads
  // without issuing new events or invalidating client identities.
  const legacy = new DatabaseSync(file)
  const before = legacy.prepare('SELECT count(*) AS n FROM events').get().n
  for (const {name} of legacy.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name GLOB 'shared_*'").all())
    legacy.exec('DROP TABLE '+name)
  legacy.exec('PRAGMA user_version=1')
  legacy.close()
  await start(file, key)
  const backups = readdirSync(dir).filter(name => name.startsWith('live.sqlite.before-v5-') && name.endsWith('.sqlite'))
  assert.equal(backups.length,1)
  const recovery = new DatabaseSync(join(dir,backups[0]), {readOnly:true})
  assert.equal(recovery.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
  assert.equal(recovery.prepare('PRAGMA user_version').get().user_version,1)
  assert.equal(recovery.prepare('SELECT count(*) AS n FROM events').get().n,before)
  recovery.close()
  const upgraded = new DatabaseSync(file, {readOnly:true})
  assert.equal(upgraded.prepare('PRAGMA user_version').get().user_version,5)
  assert.equal(upgraded.prepare('SELECT count(*) AS n FROM events').get().n,before)
  assert.deepEqual(upgraded.prepare('SELECT * FROM shared_songs ORDER BY id').all(),expected)
  upgraded.close()
  assert.deepEqual(await push('pc', rename), ['duplicate'])
  assert.equal((await api('changes?after=3')).events[0].data.path, 'B.mid')
  await stop()
  // Version 2 had a digest index but no relational revision history.
  const previous = new DatabaseSync(file)
  previous.exec('DROP TABLE shared_revisions; DROP TABLE shared_shapes; PRAGMA user_version=2')
  const count=previous.prepare("SELECT count(*) AS n FROM events WHERE kind='song'").get().n
  previous.close()
  await start(file,key)
  url=url.replace('/api/v1/','/api/v2/')
  const revisions=await api('revisions')
  assert.equal(revisions.revisions.length,count)
  assert.equal(revisions.next,revisions.through)
  assert.equal(readdirSync(dir).filter(name=>name.startsWith('live.sqlite.before-v5-') && name.endsWith('.sqlite')).length,2)
  await stop()
  const schemaThree=new DatabaseSync(file)
  schemaThree.exec('DROP TABLE shared_purges; DROP TABLE shared_take_flags; PRAGMA user_version=3')
  schemaThree.close()
  await start(file,key)
  url=url.replace('/api/v1/','/api/v2/')
  assert.equal((await api('info')).schema,5)
  assert.deepEqual((await api('revisions')).revisions,revisions.revisions)
  await stop()
  const schemaFour=new DatabaseSync(file)
  schemaFour.exec("UPDATE shared_arrangements SET work_id='stale'; PRAGMA user_version=4")
  schemaFour.close()
  await start(file,key)
  url=url.replace('/api/v1/','/api/v2/')
  const rebuilt=new DatabaseSync(file,{readOnly:true})
  assert.equal(rebuilt.prepare("SELECT count(*) n FROM shared_arrangements WHERE work_id='stale'").get().n,0)
  rebuilt.close()
  const purge={op:'wipe',kind:'purge',id:song.id,base:0,data:{deletedVersion:3,confirm:true}}
  assert.deepEqual(await push('pc',purge),['conflict'])
  assert.deepEqual(await push('pc',{...rename,op:'trash',base:2,deleted:true}),['accepted'])
  assert.deepEqual(await push('pc',{...purge,op:'stale-purge',data:{deletedVersion:2,confirm:true}}),['conflict'])
  assert.deepEqual(await push('pc',purge),['accepted'])
  assert.deepEqual(await push('pc',purge),['duplicate'])
  assert.equal((await request(blob)).status,404)
  assert.equal((await api('diagnostics')).counts.take,0)
  assert(!(await api('revisions')).revisions.some(r=>r.song_id===song.id))
  assert.deepEqual(await push('phone',{...song,op:'resurrect'}),['conflict'])
  const expiring=scores[0][0]
  assert.deepEqual(await push('pc',{...song,id:expiring,op:'expire',base:1,deleted:true}),['accepted'])
  await stop()
  const ageing=new DatabaseSync(file)
  ageing.prepare('UPDATE shared_songs SET changed_at=1 WHERE id=?').run(expiring)
  ageing.close()
  await start(file,key)
  assert((await api('snapshot?after='+revisions.through)).events.some(r=>r.kind==='purge'&&r.id===expiring))
  await stop()
  cli(restore, 'restore', copy)
  const rotated = randomUUID()
  await start(restore, rotated)
  assert.equal((await request('info')).status, 401)
  assert.notEqual((await api('info', 'GET', undefined, {}, rotated)).generation, generation)
  assert.equal((await request('ack', 'POST', { generation, cursor: 1, device: 'pc' }, {}, rotated)).status, 410)
  for (const [,data,mime] of scores) {
    const hash = createHash('sha256').update(data).digest('hex')
    const res = await request('blobs/'+hash,'GET',undefined,{},rotated)
    assert.equal(res.headers.get('Content-Type'),mime)
    assert.deepEqual(Buffer.from(await res.arrayBuffer()),data)
  }
  // Damage only the disposable restored copy. The digest still exists,
  // so a missing-blob query alone would not detect this problem.
  const damaged = new DatabaseSync(restore)
  try {
    damaged.prepare("UPDATE midi_blobs SET content=x'00' WHERE digest=?").run(digest)
  } finally { damaged.close() }
  assert.deepEqual((await api('blobs/verify','POST',{hashes:[digest]}, {}, rotated)).invalid,[digest])

})
