import {createInterface} from 'node:readline'
import {lessonFeatures} from '../../src/practice/lessonFeatures'
for await (const line of createInterface({input:process.stdin})) {
  const {notes,rows} = lessonFeatures(JSON.parse(line))
  console.log(JSON.stringify(notes.map(({i},j)=>[i,rows[j]])))
}
