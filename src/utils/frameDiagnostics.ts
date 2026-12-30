// Bounded samples for the existing performance report. No active polling.
const frames=[new Float32Array(600),new Float32Array(600)]
const counts=[0,0]
const highlights=new Float32Array(300)
let inputCount=0
let pending=0
let epoch=0
let reduced=0
let libraryReady:number|undefined

export function recordFrame(ms:number,effects:boolean,adapted:boolean) {
  if (ms<=0 || ms>=200 || document.hidden) return
  const slot=Number(effects)
  frames[slot][counts[slot]++%frames[slot].length]=ms
  if (adapted && effects) reduced++
}
export function inputForFrame(at:number) {
  if (pending || document.hidden) return
  const token=epoch
  pending=requestAnimationFrame(()=>{
    pending=0
    if (token!==epoch || document.hidden) return
    const elapsed=performance.now()-at
    if (elapsed>=0 && elapsed<1000) highlights[inputCount++%highlights.length]=elapsed
  })
}
export function libraryLoaded() { libraryReady??=performance.now() }
export function resetFrameStats() {
  epoch++
  counts.fill(0)
  inputCount=reduced=0
}
function summary(series:Float32Array,count:number) {
  const values=series.slice(0,Math.min(series.length,count)).sort()
  if (!values.length) return null
  const percentile=(p:number)=>+values[Math.ceil(p*values.length)-1].toFixed(2)
  return {samples:values.length,medianMs:percentile(.5),p95Ms:percentile(.95),maxMs:percentile(1)}
}
export function frameStats() {
  return {
    effectsOff:summary(frames[0],counts[0]),effectsOn:summary(frames[1],counts[1]),reducedFrames:reduced,
    inputToNextAnimationCallback:summary(highlights,inputCount),
    firstLibraryReadyMs:libraryReady??null,
    jsHeapBytes:(performance as Performance & {memory?:{usedJSHeapSize:number}}).memory?.usedJSHeapSize??null,
  }
}
