import { create } from 'zustand'
import type { ParsedMidi } from '../types'

type Info={low:number;high:number;hands:number}
type Links=Record<string,string>
const reachKey='lessons.reach.v1',pairKey='lessons.links'
export const useLessonIndex=create<{songs:Record<string,Info>;links:Links;ready:boolean}>(()=>({songs:{},links:{},ready:false}))
let pending=Promise.resolve()
function enqueue(task:()=>Promise<void>) {
  const result=pending.then(async()=>{
    if (!useLessonIndex.getState().ready) {
      const values=await window.electronAPI.getPrefs([reachKey,pairKey])
      useLessonIndex.setState({songs:values[reachKey]??{},links:values[pairKey]??{},ready:true})
    }
    await task()
  })
  pending=result.catch(console.error)
  return result
}

export function indexLesson(midi:ParsedMidi|null) {
  const path=midi?._filePath
  return enqueue(async()=>{
    if (!path || !midi) return
    let low=128,high=-1,hands=0
    for (const track of (midi._unmoved??midi).tracks) if (!track.isDrum) for (const note of track.notes) {
      low=Math.min(low,note.midi)
      high=Math.max(high,note.midi)
      hands|=note.hand==='L'?1:note.hand==='R'?2:4
    }
    const previous=useLessonIndex.getState().songs[path]
    if (previous?.low===low && previous.high===high && previous.hands===hands) return
    const songs={...useLessonIndex.getState().songs}
    if (high>=0) songs[path]={low,high,hands}
    else delete songs[path]
    await window.electronAPI.setPrefs({[reachKey]:songs})
    useLessonIndex.setState({songs})
  })
}

export function linkLessons(path:string,target?:string) {
  return enqueue(async()=>{
    const links={...useLessonIndex.getState().links}
    if (links[path]) delete links[links[path]]
    delete links[path]
    if (target) {
      if (links[target] || path===target) throw Error('Already paired')
      links[path]=target
      links[target]=path
    }
    await window.electronAPI.setPrefs({[pairKey]:links})
    useLessonIndex.setState({links})
  })
}

export function moveLessons(paths:Map<string,string>) {
  void enqueue(async()=>{
    const prior=useLessonIndex.getState()
    const destinations=new Set(paths.values())
    const retain=(path:string)=>paths.has(path)||!destinations.has(path)
    const move=(path:string)=>paths.get(path)??path
    const songs=Object.fromEntries(Object.entries(prior.songs).filter(([p])=>retain(p)).map(([p,v])=>[move(p),v]))
    const links=Object.fromEntries(Object.entries(prior.links).filter(([p,q])=>retain(p)&&retain(q)).map(([p,q])=>[move(p),move(q)]))
    await window.electronAPI.setPrefs({[reachKey]:songs,[pairKey]:links})
    useLessonIndex.setState({songs,links})
  })
}
