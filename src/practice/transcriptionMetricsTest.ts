import { compareNotes } from './transcriptionMetrics'

export function runTranscriptionMetricsTest() {
  const n = {midi:60,time:0,duration:.3,hand:'L' as const}
  const ref = [n,{...n,time:1},{...n,midi:62}]
  const actual = [{...n,time:3.1,duration:.5},{...n,time:2,hand:'R' as const},{...n,time:2.01}]
  const r = compareNotes(ref,actual,2)
  const empty=compareNotes(ref,[])
  return Number(r.hits!==2 || r.extra!==1 || r.missed!==1 || r.hands!==2 || r.wrongHand!==1 ||
    r.onset!==50 || r.duration!==100 || r.rhythm!==100 || empty.onset!==null || empty.missed!==3)
}
