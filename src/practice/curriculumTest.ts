import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { Midi } from '@tonejs/midi'
import { analyse, passage } from './analyseLesson'
import { catalogue, catalogSchema, migrateCatalogue, courseYear } from './catalogSql'
import { historySchema, saveSongHistory, moveIndexedSong, type SqlStatement } from './historySql'
import {
  compareRepair,
  defaults,
  minutesFor,
  progress,
  qualifies,
  recommend,
  fits,
  matchesLesson,
  describe,
  daily,
  fresh,
  type Item,
} from './curriculum'
import type { TakeRecord } from './take'

export async function runCurriculumTest() {
  const controllerRange = { low: 48, high: 72 }
  const info = { ...controllerRange, hands: 2 }
  const filters = { level: '0', hands: '2', fit: true }
  assert(matchesLesson('A - Simple.mid', undefined, info, filters, controllerRange))
  assert(matchesLesson('A - Hard.mid', 0, info, filters, controllerRange))
  assert(!matchesLesson('A.mid', 0, { ...info, hands: 3 }, filters, controllerRange))
  assert(!matchesLesson('A.mid', 0, { ...info, high: 73 }, filters, controllerRange))
  assert(!matchesLesson('A.mid', 0, undefined, filters, controllerRange))
  assert(
    matchesLesson(
      'A - Lesson.midi',
      1,
      undefined,
      { level: 'lesson', hands: 'unknown', fit: false },
      controllerRange,
    ),
  )
  const midi = new Midi(),
    track = midi.addTrack()
  for (const [time, pitch] of [
    [0, 60],
    [0, 64],
    [1, 72],
    [2, 61],
  ])
    track.addNote({ time, midi: pitch, duration: 0.4, velocity: 0.7 })
  const analysis = analyse(midi.toArray().slice().buffer, 'exercise.mid')
  assert.equal(analysis.chord, 2)
  assert.equal(analysis.high, 72)
  assert.deepEqual(
    passage(track.notes, 0, 2, 'B').map((c) => c.keys),
    [[60, 64], [72]],
  )
  const range = { low: 48, high: 72 }
  for (const width of [25, 37, 49, 61, 88]) assert(fits(analysis, { low: 48, high: 48 + width - 1 }))
  assert(!fits(analysis, { low: 36, high: 60 }))
  const k = {
    at: 1000,
    hand: 'B',
    way: 'practise',
    from: 0,
    wait: false,
    speed: 90,
    end: 'end',
    counts: { hit: 19, missed: 1, extra: 0 },
    passage: { kind: 'song', from: 0, to: 10 },
    coverage: { complete: true, expected: 20, unreachable: 0 },
    bars: [[2, 3, 1, 0, 0, 0]],
  } as TakeRecord
  assert(qualifies(k, 3, defaults))
  for (const changes of [
    { wait: true },
    { hand: 'R' },
    { assisted: true },
    { speed: 89 },
    { end: 'pause' },
    { input: 'mic' },
    { coverage: { ...k.coverage, unreachable: 1 } },
    { passage: { ...k.passage, kind: 'loop' } },
  ])
    assert(!qualifies({ ...k, ...changes } as TakeRecord, 3, defaults))
  const change = compareRepair({ ...k, at: 3000, bars: [[2, 4, 0, 0, 0, 0]] }, [k], 2, 2000)
  assert.equal(change?.before, 1)
  assert.equal(change?.now, 0)
  const prior = compareRepair({ ...k, at: 3000 }, [
    { ...k, at: 1500, bars: [[2, 2, 2, 0, 0, 0]] }, k,
    { ...k, at: 1800, bars: [[2, 8, 0, 0, 0, 0]] },
  ], 2, 2000)
  assert.equal(prior?.before, 2)
  const p = progress([k, { ...k, at: 2000 }], 3, defaults)
  assert.equal(p.passes, 2)
  assert.equal(p.weak?.bar, 2)
  assert(p.due > 2000)
  const item = (name: string): Item => ({
    ...describe({ path: 'Pop/' + name + '.mid', analysis, stamp: '1' }),
    progress: fresh(),
  })
  const a = item('Artist - Title - Simple'),
    b = item('Artist - Title - Hard'),
    c = item('Artist - Other - Simple')
  assert.equal(a.group, b.group)
  assert.notEqual(a.group, c.group)
  // Folder names alone must never change ranking or the warm-up.
  const legacy = { ...defaults, method: true }
  for (const category of ['Finger Exercises', 'Clementi Piano Method', 'My collection']) {
    const song = { ...a, category }
    assert.equal(recommend([song], range, legacy, 3)[0].i, song)
    assert.equal(recommend([song, b], range, { ...legacy, ability: 3 }, 3)[0].i, b)
    assert.deepEqual(daily([song], range, legacy, 15, 3), daily([a], range, defaults, 15, 3))
  }
  assert.equal(recommend([a, b], range, { ...defaults, ability: 3 }, 3)[0].i, b)
  assert.equal(recommend([a, b], range, defaults, 3)[0].i, a)
  assert.equal(recommend([{ ...a, edit: { exclude: true } }], range, defaults, 3).length, 0)
  const stars = new Set([a.path])
  assert.equal(recommend([a, c], range, defaults, 3, stars)[0].i, a)
  assert.equal(a.edit?.favorite, undefined)
  stars.clear()
  assert.notEqual(recommend([a], range, defaults, 3, stars)[0].reason, 'favorite')
  assert.equal(
    recommend([{ ...a, edit: { favorite: true } }], range, defaults, 3, stars)[0].reason,
    'favorite',
  )
  const many = Array.from({length: 80}, (_, n) => item('Artist - Piece ' + (80 - n) + ' - Easy'))
  const full = recommend(many, range, defaults, 3)
  assert.equal(full.length, many.length)
  for (const limit of [0, 1, 6, 32, 50])
    assert.deepEqual(recommend(many, range, defaults, 3, undefined, limit), full.slice(0, limit))
  const single = { ...k, hand: 'R' as const }
  assert(qualifies(single, 2, defaults))
  assert(!qualifies(single, 3, defaults))
  assert.equal(progress([k, { ...k, at: 2000 }, { ...k, at: p.due + 1 }], 3, defaults).review, 2)
  a.progress = p
  assert.equal(recommend([a, b], range, defaults, 3)[0].i, b)
  assert(!recommend([a, b], { low: 12, high: 36 }, defaults, 3).length)
  for (const n of [10, 20, 30]) {
    assert.equal(
      minutesFor(n).reduce((x, y) => x + y),
      n,
    )
    assert.equal(daily([a, b, c], range, defaults, n, 3).length, 5)
  }
  for (const exact of [false, true]) {
    const db = new DatabaseSync(':memory:')
    const batch = (commands: SqlStatement[]) => {
      for (const cmd of commands) db.prepare(cmd.sql).run(...cmd.args)
    }
    const query = (cmd: SqlStatement) => db.prepare(cmd.sql).all(...cmd.args) as any[]
    batch([...historySchema, ...catalogSchema])
    const link = {
      'lessons.links': { [a.path]: b.path, [b.path]: a.path },
      'lessons.reach.v1': { [a.path]: range },
    }
    batch(migrateCatalogue(link, exact))
    batch(migrateCatalogue(link, exact))
    assert.equal(query({ sql: 'SELECT * FROM curriculum_versions', args: [] }).length, 2)
    const read = () => catalogue({ paths: [a.path] }, exact, query, batch)
    const write = () => catalogue({ paths: [], write: [a, b] }, exact, query, batch)
    await write()
    await write()
    assert.equal(query({ sql: 'SELECT * FROM curriculum_versions', args: [] }).length, 2)
    const id = (await read())[0].id
    batch(
      saveSongHistory(
        a.path,
        {
          v: 1,
          sessions: [
            {
              id: 1,
              takes: [
                { ...k, at: 100000000 },
                { ...k, at: 100002000 },
              ],
            },
          ],
        },
        exact ? { key: a.path } : {},
      ),
    )
    assert.equal((await read())[0].progress.count, 2)
    assert.equal((await courseYear(1970, query)).songs, 1)
    // Cross both page boundaries with identical timestamps.
    batch(saveSongHistory(b.path, {
      v: 1, sessions: [{ id: 2, takes: Array.from({ length: 501 }, (_, i) =>
        ({ ...k, at: 100002000, blockId: 'block-' + i })) }],
    }, exact ? { key: b.path } : {}))
    const pageSizes: number[] = []
    const library = await catalogue({ paths: [a.path, b.path] }, exact, cmd => {
      const rows = query(cmd)
      if (cmd.sql.includes('FROM takes')) pageSizes.push(rows.length)
      return rows
    }, batch)
    assert.deepEqual(pageSizes, [250, 250, 3])
    assert.equal(library.find(row => row.path === a.path)?.progress.count, 2)
    const long = library.find(row => row.path === b.path)!.progress
    assert.equal(long.count, 501)
    assert.equal(long.weak?.count, 10)
    for (let j = 0; j < 502; j++)
      db.prepare('INSERT INTO training_attempts VALUES(?,?,?,?)').run(
        String(j).padStart(3, '0'),
        100000000,
        'pitch',
        JSON.stringify({ at: 100000000, exercise: 'pitch', clean: j > 496, blockId: 'a' }),
      )
    const summary = await courseYear(1970, query)
    assert.equal(summary.attempts, 502)
    assert.equal(summary.blocks, 502)
    assert.equal(summary.songs, 2)
    assert.deepEqual(summary.improving, ['pitch'])
    await catalogue(
      { paths: [], write: [{ ...a, analysis: { ...analysis, revision: 'new' } }] },
      exact,
      query,
      batch,
    )
    assert.equal((await read())[0].progress.count, 0)
    const moved = 'Pop/Moved.mid'
    batch(exact ? moveIndexedSong(a.path, moved, a.path, moved) : moveIndexedSong(a.path, moved))
    assert.equal((await catalogue({ paths: [moved] }, exact, query, batch))[0].id, id)
    db.close()
  }
  return 0
}
