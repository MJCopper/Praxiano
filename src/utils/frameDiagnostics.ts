// Bounded samples for the existing performance report. No active polling.
const frames=[new Float32Array(600),new Float32Array(600)]
const counts=[0,0]
const highlights=new Float32Array(300)
// Group note-offs received before the same callback into a single chord
// sample. Keep isolated black and white keys separate for device comparisons.
const releaseTimes = [new Float32Array(300), new Float32Array(300), new Float32Array(300)]
const releaseCounts = [0, 0, 0]
let releaseGroup = -1
let inputCount=0
let pending=0
// Keep the last attack visible after the rolling FPS average recovers.
let attack: { peakMs: number; queueMs: number | null; soundMs: number; handlerMs: number; nextMs: number; followingMs: number | null } | null = null
let matchMs = 0, keyUpdateMs = 0
export function recordMatch(ms: number) { matchMs = ms }
export function recordKeyUpdate(ms: number) { keyUpdateMs = ms }
let epoch=0
let reduced=0
let libraryReady:number|undefined

export function recordFrame(ms:number,effects:boolean,adapted:boolean) {
  if (ms<=0 || ms>=1000 || document.hidden) return
  const slot=Number(effects)
  frames[slot][counts[slot]++%frames[slot].length]=ms
  if (adapted && effects) reduced++
}
export function inputForFrame(at:number, soundSent:number, stamp:number, measurePeak:boolean) {
  if (pending || document.hidden) return
  const token=epoch
  const handlerMs=performance.now()-at
  pending=requestAnimationFrame(()=>{
    pending=0
    if (token!==epoch || document.hidden) return
    const elapsed=performance.now()-at
    if (elapsed<0 || elapsed>=1000) return
    highlights[inputCount++%highlights.length]=elapsed
    const queueMs = stamp > 0 && stamp <= at && at-stamp < 1000 ? at-stamp : null
    const sample = { peakMs: elapsed, queueMs, soundMs: soundSent-at, handlerMs, nextMs: elapsed,
      followingMs: null as number | null }
    attack = sample
    // Sample callbacks independently of the waterfall, even during idle
    // mist or with effects disabled. Only the visible meter needs the tail.
    let previous = at + elapsed
    function observe() {
      if (attack !== sample || document.hidden) return
      const now = performance.now()
      const gap = now - previous
      sample.followingMs ??= gap
      sample.peakMs = Math.max(sample.peakMs, gap)
      previous = now
      if (measurePeak && now - at < 300) requestAnimationFrame(observe)
    }
    requestAnimationFrame(observe)
  })
}
// Keep the largest post-release callback gap visible even after FPS recovers.
let release: { queueMs: number | null; handlerMs: number; peakMs: number } | null = null
export function releaseForFrame(at: number, black: boolean, measurePeak: boolean, stamp?: number) {
  if (document.hidden) return
  if (releaseGroup !== -1) {
    releaseGroup = 2
    if (release) release.handlerMs = Math.max(release.handlerMs, performance.now() - at)
    return
  }
  releaseGroup = Number(black)
  const sample = { queueMs: stamp && stamp <= at && at - stamp < 1000 ? at - stamp : null,
    handlerMs: performance.now() - at, peakMs: 0 }
  release = sample
  let previous = at
  function observe() {
    if (release !== sample) return
    const group = releaseGroup
    releaseGroup = -1
    if (document.hidden) return
    const now = performance.now()
    if (group !== -1 && now >= at && now-at < 1000)
      releaseTimes[group][releaseCounts[group]++ % releaseTimes[group].length] = now-at
    sample.peakMs = Math.max(sample.peakMs, now - previous)
    previous = now
    if (measurePeak && now - at < 300) requestAnimationFrame(observe)
  }
  requestAnimationFrame(observe)
}
export function libraryLoaded() { libraryReady??=performance.now() }
export function resetFrameStats() {
  epoch++
  matchMs = keyUpdateMs = 0
  attack=null
  release=null
  releaseGroup = -1
  releaseCounts.fill(0)
  counts.fill(0)
  inputCount=reduced=0
  elapsed = samples = head = live.reductions = live.level = live.updated = live.fps = live.meanMs = live.worstMs = 0
  live.lateMs = live.prepareMs = live.submitMs = live.lastActive = 0
}
function summary(series:Float32Array,count:number) {
  const values=series.slice(0,Math.min(series.length,count)).sort()
  if (!values.length) return null
  const percentile=(p:number)=>+values[Math.ceil(p*values.length)-1].toFixed(2)
  return {samples:values.length,medianMs:percentile(.5),p95Ms:percentile(.95),maxMs:percentile(1)}
}
export function frameStats() {
  return {
    waterfall:meterStats(),
    effectsOff:summary(frames[0],counts[0]),effectsOn:summary(frames[1],counts[1]),reducedFrames:reduced,
    inputToNextAnimationCallback:summary(highlights,inputCount),
    releaseToNextAnimationCallback: {
      white: summary(releaseTimes[0], releaseCounts[0]),
      black: summary(releaseTimes[1], releaseCounts[1]),
      chord: summary(releaseTimes[2], releaseCounts[2]),
    },
    firstLibraryReadyMs:libraryReady??null,
    jsHeapBytes:(performance as Performance & {memory?:{usedJSHeapSize:number}}).memory?.usedJSHeapSize??null,
  }
}

// Average a second of actual animation. Never use a single callback after
// a rest as a frame-rate estimate. Include animated mist between notes.
const live = { fps: 0, meanMs: 0, worstMs: 0, width: 0, height: 0, notes: 0, particles: 0,
  quality: '', reductions: 0, level: 0, updated: 0, lastActive: 0, lateMs: 0, prepareMs: 0, submitMs: 0 }
const times = new Float32Array(256)
const late = new Float32Array(256)
const prepare = new Float32Array(256)
const submit = new Float32Array(256)
let elapsed = 0, samples = 0, head = 0

export function sampleRender(now: number, interval: number, level: number, label: string,
                             width: number, height: number, notes: number, particles: number,
                             callbackDelay = 0, prepareMs = 0, submitMs = 0) {
  if (level > live.level) live.reductions++
  live.level = level
  live.width = width
  live.height = height
  live.notes = notes
  live.particles = particles
  live.quality = label
  if (interval <= 0 || interval >= 1000) return
  if (now - live.lastActive > 2000) {
    elapsed = samples = head = live.fps = live.updated = 0
    live.lateMs = live.prepareMs = live.submitMs = live.meanMs = live.worstMs = 0
  }
  live.lastActive = now
  while (samples && (samples === times.length || elapsed - times[head] >= 1000)) {
    elapsed -= times[head]
    head = (head + 1) % times.length
    samples--
  }
  const i = (head + samples++) % times.length
  times[i] = interval
  elapsed += times[i]
  late[i] = callbackDelay
  prepare[i] = prepareMs
  submit[i] = submitMs
  if (samples < 4 || elapsed < 250 || (live.updated && now - live.updated < 250)) return
  live.fps = Math.round(1000 * samples / elapsed)
  live.meanMs = elapsed / samples
  live.worstMs = live.lateMs = live.prepareMs = live.submitMs = 0
  for (let n = 0; n < samples; n++) {
    const j = (head + n) % times.length
    live.worstMs = Math.max(live.worstMs, times[j])
    live.lateMs = Math.max(live.lateMs, late[j])
    live.prepareMs = Math.max(live.prepareMs, prepare[j])
    live.submitMs = Math.max(live.submitMs, submit[j])
  }
  live.updated = now
}
export function meterStats() {
  return { ...live, release: release && { ...release }, matchMs, keyUpdateMs, attack: attack && { ...attack }, inputMs: inputCount ? highlights[(inputCount - 1) % highlights.length] : null }
}
