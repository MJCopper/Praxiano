// Legacy snapshots keep their provenance. Never reuse their stored neural votes for a new repair.
import { DatabaseSync } from 'node:sqlite'
import { copyFileSync, constants } from 'node:fs'
import { blindHands } from '../../src/practice/blindHands'

const [source, dest] = process.argv.slice(2)
copyFileSync(source, dest, constants.COPYFILE_EXCL)
const db = new DatabaseSync(dest)
const load = db.prepare('select position, pitch as midi, seconds as time, duration from notes where song=? order by position')
const save = db.prepare('update notes set model=?,score=?,blind=?,rules=? where song=? and position=?')
db.exec('begin')
try {
  for (const { key } of db.prepare('select rowid as key from lessons').all()) {
    const notes = load.all(key)
    const reading = blindHands(notes, { lhMaxFingers: 5, rhMaxFingers: 5 }, 12)
    reading.forEach(({ model, confidence, hand, rule }, i) =>
      save.run(model, confidence, hand, rule, key, notes[i].position))
  }
  db.exec('commit')
} finally {
  db.close()
}
