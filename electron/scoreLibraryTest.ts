import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync, strToU8 } from 'fflate'
import { parseMidi } from 'midi-file'
import { practiceDatabase } from './practiceDatabase'
import { mobileMidiLibrary } from '../src/platform/android/midiLibrary'
import { historySchema, type SqlRow } from '../src/practice/historySql'
import { midiLibrarySchema } from '../src/practice/midiLibrarySql'

const xml = Buffer.from(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <work><work-title>Test score</work-title></work>
  <identification><creator type="composer">Test composer</creator></identification>
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
    <harmony><root><root-step>C</root-step></root><kind>major</kind></harmony>
    <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type>
      <staff>1</staff><notations><technical><fingering>3</fingering></technical></notations>
      <lyric><text>Test</text></lyric></note>
  </measure></part>
</score-partwise>`)
const mxl = Buffer.from(zipSync({
  'META-INF/container.xml': strToU8('<container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>'),
  'score.xml': xml,
}))
function playable(data: string | null) {
  assert.ok(data)
  assert.ok(parseMidi(Buffer.from(data, 'base64')).tracks.flat().some(e => e.type === 'noteOn' && e.noteNumber === 60))
}

export async function runScoreLibraryTest() {
  // alphaTab import-only mode needs Node globals rather than the runner's partial DOM.
  const g = globalThis as any
  const { window, document } = g
  delete g.window
  delete g.document
  const root = await mkdtemp(join(tmpdir(), 'scores-'))
  const db = new DatabaseSync(':memory:')
  let store = practiceDatabase(join(root, 'data'))
  try {
    const source = join(root, 'Test.musicxml')
    await writeFile(source, xml)
    store.library.initialize(join(root, 'library'), false)
    const path = await store.library.importFile(source)
    const digest = store.library.info(path)!.digest
    assert.deepEqual(store.library.read(path), xml)
    store.save(path, { v: 1, sessions: [{ id: 1, notes: 1, takes: [] }] })
    const hands = { test: { mode: 'Original', manual: { 0: 'R' }, auto: {}, count: 1, version: '1' } }
    store.savePrefs({ handPlans: hands })
    store.close()
    store = practiceDatabase(join(root, 'data'))
    const lib = store.library
    playable(await lib.scorePlayback(path, digest))
    assert.equal(lib.files().length, 1)
    assert.equal(lib.files()[0].lyrics, true)
    assert.deepEqual(store.prefs(['handPlans']).handPlans, hands)
    assert.ok(store.load(path))
    await writeFile(source, '<other/>')
    await assert.rejects(lib.importFile(source, async () => 'update'))
    assert.deepEqual(lib.read(path), xml)
    const restored = await lib.importBytes(join(lib.root(), 'Test.mxl'), mxl)
    playable(await lib.scorePlayback(restored, lib.info(restored)!.digest))
    assert.deepEqual(lib.read(restored), mxl)

    db.exec('PRAGMA foreign_keys=ON')
    for (const q of [...historySchema, ...midiLibrarySchema]) db.exec(q.sql)
    const mobile = mobileMidiLibrary(async q => db.prepare(q.sql).all(...q.args).map(row =>
      Object.fromEntries(Object.entries(row).map(([key,v]) =>
        [key, v instanceof Uint8Array ? Buffer.from(v).toString('base64') : v])) as SqlRow),
    async commands => {
      for (const q of commands) db.prepare(q.sql).run(...q.args.map((v,i) =>
        q.blobIndex === i ? Buffer.from(String(v), 'base64') : v))
    })
    for (const [path, bytes] of [['/Library/Test.xml', xml], ['/Library/Test.mxl', mxl]] as const) {
      await mobile.save(path, bytes.toString('base64'))
      const digest = String((await mobile.info(path))!.digest)
      assert.equal(await mobile.read(path), bytes.toString('base64'))
      playable(await mobile.scorePlayback(path, digest))
      assert.equal(db.prepare('SELECT composer FROM score_documents').get()?.composer, 'Test composer')
      assert.deepEqual({ ...db.prepare("SELECT staff,voice,pitch,duration,fingers,lyrics FROM score_events WHERE kind='note'").get() },
        { staff: '1', voice: '1', pitch: 60, duration: 4, fingers: '3', lyrics: 'Test' })
      assert.equal(db.prepare("SELECT harmony FROM score_events WHERE kind='harmony'").get()?.harmony, 'C major')
      db.exec('DELETE FROM score_playback')
      playable(await mobile.scorePlayback(path, digest))
      await mobile.remove(path)
      assert.equal(db.prepare('SELECT count(*) n FROM score_playback').get()?.n, 0)
      assert.equal(db.prepare('SELECT count(*) n FROM score_events').get()?.n, 0)
    }
    const native = await lib.scorePlayback(path, digest)
    assert.ok(native)
    await mobile.save('/Library/Native.mid', native)
    assert.equal(db.prepare('SELECT format FROM score_documents').get()?.format, 'midi')
    assert.equal(db.prepare('SELECT count(*) n FROM score_playback').get()?.n, 0)
    db.exec('DELETE FROM score_documents')
    assert.equal(await mobile.read('/Library/Native.mid'), native)
    assert.equal(db.prepare("SELECT pitch FROM score_events WHERE kind='note'").get()?.pitch, 60)
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0)
  } finally {
    store.close()
    db.close()
    g.window = window
    g.document = document
    await rm(root, { recursive: true, force: true })
  }
  return 0
}
