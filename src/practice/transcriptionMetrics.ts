type EventNote = { midi:number; time:number; duration:number; hand?:'L'|'R' }

// Match in chronological order within each pitch. Each event can count only once.
export function compareNotes(reference: EventNote[], actual: EventNote[], offset=0) {
  const sorted = (notes:EventNote[]) => notes.slice().sort((a,b)=>a.time-b.time)
  const queues = new Map<number,EventNote[]>()
  for (const note of sorted(actual).reverse()) {
    const queue = queues.get(note.midi) ?? []
    queue.push(note)
    queues.set(note.midi,queue)
  }
  let hits=0, onset=0, duration=0, rhythm=0, intervals=0, hands=0, wrongHand=0
  let lastTime:number|undefined, lastDelta=0
  for (const note of sorted(reference)) {
    const time = note.time + offset
    const queue = queues.get(note.midi)
    if (!queue) continue
    while (queue.length && queue[queue.length-1].time < time-.100001) queue.pop()
    const found = queue[queue.length-1]
    if (!found || found.time > time+.100001) continue
    queue.pop()
    const delta = found.time-time
    hits++
    onset += Math.abs(delta)
    duration += Math.abs(found.duration-note.duration)
    if (lastTime !== undefined && time > lastTime) {
      intervals++
      rhythm += Math.abs(delta-lastDelta)
    }
    lastTime=time
    lastDelta=delta
    if (found.hand && note.hand) {
      hands++
      if (found.hand !== note.hand) wrongHand++
    }
  }
  const mean = (sum:number,count:number) => count ? Math.round(1000*sum/count) : null
  return {hits, missed:reference.length-hits, extra:actual.length-hits, hands, wrongHand,
    onset:mean(onset,hits), duration:mean(duration,hits), rhythm:mean(rhythm,intervals)}
}
