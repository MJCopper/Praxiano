import { DatabaseSync } from 'node:sqlite'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { lessonReader } from '../../src/practice/lessonReader'
import { assignHands } from '../../src/utils/handAssignment'
import { decodeScores } from '../../src/practice/resolveHands'

const dir = process.argv[2]
const db = new DatabaseSync(join(dir,'training.sqlite'),{readOnly:true})
const readers = ['release/MIDI/Hand-Training/v3',dir].map(path =>
  lessonReader(JSON.parse(readFileSync(join(path,'model.json')))))
const expected = readFileSync(join(dir,'probabilities.bin'))
const limits = {lhMaxFingers:5,rhMaxFingers:5}
const report = { parity: {notes:0, maxError:0, different:0}, cohorts:{} }
const stmt = db.prepare(`select seconds as time,duration,pitch as midi,target,weight,finger
  from notes n left join printed p on p.song=+n.song and p.ordinal=+n.ordinal where n.song=? order by position`)
let offset = 0
for (const song of db.prepare('select rowid,category,split from lessons order by rowid').all()) {
  const rows = stmt.all(song.rowid)
  const notes = rows.map(({time,duration,midi})=>({time,duration,midi}))
  const v4 = readers[1](notes)
  for (const p of v4) {
    const ref = expected.readFloatLE(offset++*4)
    report.parity.maxError = Math.max(report.parity.maxError,Math.abs(ref-p))
    report.parity.different += Number((p>=.5)!==(ref>=.5))
  }
  if (song.split!=='test') continue
  const v3 = readers[0](notes)
  const rules = assignHands(notes,{...limits,secondReading:false}).assignments
  const engines = [v3,v4].map(scores=>decodeScores(notes,rules,scores,limits))
  const source = song.category==='Pianog'
  const sets = new Set()
  rows.forEach(({target,weight,finger},i)=>{
    const cohorts = source ? ['Pianog',...(finger?['printed']:[]),...(weight?['eligible']:[])] : weight?['lessons']:[]
    for (const key of cohorts) {
      const m = report.cohorts[key] ??= {songs:0,notes:0,v3:0,v4:0,engine3:0,engine4:0}
      sets.add(m)
      m.notes++
      m.v3 += Number((v3[i]>=.5?'R':'L')===target)
      m.v4 += Number((v4[i]>=.5?'R':'L')===target)
      m.engine3 += Number(engines[0][i].hand===target)
      m.engine4 += Number(engines[1][i].hand===target)
    }
  })
  for (const m of sets) m.songs++
}
report.parity.notes=offset
db.close()
console.log(report)
assert(offset*4===expected.length && report.parity.maxError<1e-5)
writeFileSync(join(dir,'comparison.json'),JSON.stringify(report,null,2))
