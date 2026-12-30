import { promptNotes } from './training'
import { livePedal } from '../hooks/livePedal'

export async function runTrainingTest() {
  let failures=0
  for (const size of [25,37,49,61,88]) {
    const low=21, high=low+size-1
    for (let seed=0;seed<300;seed++) {
      const notes=promptNotes('independence',seed,low,high,5)
      if (notes.length!==8 || new Set(notes).size!==5 ||
        !notes.every((n,i)=>n>=low && n<=high && (i%2 || n===notes[0]))) failures++
      for (const anchor of [low,high,low+12]) {
        const pair=promptNotes('interval',seed,low,high,2,anchor)
        const distance=Math.abs(pair[0]-pair[1])
        if (pair[0]!==anchor || pair[1]<low || pair[1]>high || distance<1 || distance>12) failures++
      }
    }
  }
  const sent:number[]=[]
  const pedal=livePedal(value=>sent.push(value),()=>{})
  pedal.change('A',127,true)
  pedal.change('A',0,true)
  pedal.change('A',100,true)
  pedal.change('B',127,true)
  pedal.remove('B')
  pedal.change('A',0,true)
  if (sent.join()!=='127,100,127,100') failures++
  pedal.flush()
  if (sent.at(-1)!==0) failures++
  pedal.change('A',127,true)
  pedal.change('A',0,true)
  await new Promise(resolve=>setTimeout(resolve,100))
  if (sent.at(-1)!==0) failures++
  pedal.change('A',127,false)
  pedal.change('A',0,false)
  if (sent.at(-1)!==0) failures++
  pedal.reset()
  return failures
}
