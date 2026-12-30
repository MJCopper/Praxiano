import { create } from 'zustand'

export const useTraining = create(() => ({ open: false, started: false, calibrating: false }))
export function closeTraining() { useTraining.setState({ open: false, started: false, calibrating: false }) }

export const patterns = {
  harmonicMinor:[0,2,3,5,7,8,11,12],
  melodicMinor:[0,2,3,5,7,9,11,12],
  dominantSeventh:[0,4,7,10,12],
  diminishedSeventh:[0,3,6,9,12],
  majorSeventh:[0,4,7,11,12],
  major: [0, 2, 4, 5, 7, 9, 11, 12],
  minor: [0, 2, 3, 5, 7, 8, 10, 12],
  blues: [0, 3, 5, 6, 7, 10, 12],
  pentatonic: [0, 2, 4, 7, 9, 12],
  chromatic: Array.from({ length: 13 }, (_, i) => i),
  majorArpeggio: [0, 4, 7, 12],
  minorArpeggio: [0, 3, 7, 12],
}
export const triads = [[0,4,7], [0,3,7], [0,3,6], [0,4,8]]
export type Quiz = 'nameInterval' | 'quality' | 'inversion'
export type Reading = 'treble' | 'bass' | 'grand'
export type Exercise = Reading | 'independence' | 'progression' | 'lanes' | 'rhythm' | Quiz | 'playTriad' | keyof typeof patterns | 'pitch' | 'interval' | 'memory'

export function laneKeys(low: number, high: number, count: number) {
  const white = Array.from({ length: high - low + 1 }, (_, i) => low + i)
    .filter(n => [0, 2, 4, 5, 7, 9, 11].includes(n % 12))
  if (white.length < count) return []
  const start = Math.floor((white.length - count) / 2)
  return white.slice(start, start + count)
}

// Keep generation independent of audio and wall time so Retry always has the same answer.
export function promptNotes(mode: Exercise, seed: number, low: number, high: number, length: number, reference?:number,scaleSetup?:{octaves:number;direction:string}): number[] {
  let state = seed >>> 0
  function pick(count: number) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return Math.floor(state / 4294967296 * count)
  }
  const width = high - low
  if (width < 0) return []
  if (mode === 'independence') {
    const keys=laneKeys(low,high,5)
    if (!keys.length) return []
    const pivot=pick(5)
    return keys.filter((_,i)=>i!==pivot).flatMap(note=>[keys[pivot],note])
  }
  if (mode === 'progression') {
    if (width < 14) return []
    const root = low + pick(width - 13)
    // Root-position tonic, subdominant and dominant triads.
    return [0, 5, 7, 0].flatMap(offset => triads[0].map(interval => root + offset + interval))
  }
  if (mode === 'lanes') {
    const keys = laneKeys(low, high, length)
    if (keys.length < 2) return []
    const sequence = [keys[pick(keys.length)]]
    while (sequence.length < 12) {
      const options = keys.filter(n => n !== sequence[sequence.length - 1])
      sequence.push(options[pick(options.length)])
    }
    return sequence
  }
  if (mode === 'rhythm') {
    // Eighth-note slots. Start on beat one, then vary the offbeats.
    return [0, 1, 2, 3, 4, 5, 6, 7].filter(i => i === 0 || i === 4 || pick(2) === 1)
  }
  if (mode === 'treble' || mode === 'bass' || mode === 'grand') {
    const white = [0, 2, 4, 5, 7, 9, 11]
    const pool = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => i + from)
      .filter(n => n >= low && n <= high && white.includes(n % 12))
    const upper = pool(60, 81)
    const lower = pool(40, mode === 'bass' ? 60 : 59)
    if ((mode !== 'bass' && upper.length < 2) || (mode !== 'treble' && lower.length < 2)) return []
    const result: number[] = []
    for (let i = 0; i < 4; i++) {
      const source = mode === 'bass' || (mode === 'grand' && i % 2 === 0) ? lower : upper
      const candidates = source.filter(n => n !== result[i - 1])
      result.push(candidates[pick(candidates.length)])
    }
    return result
  }
  if (mode === 'pitch') return [low + pick(width + 1)]
  if (mode === 'memory') {
    if (!width) return []
    const span = Math.min(12, width)
    const base = low + pick(width - span + 1)
    const notes = [pick(span + 1)]
    while (notes.length < length) notes.push((notes[notes.length - 1] + 1 + pick(span)) % (span + 1))
    return notes.map(n => base + n)
  }
  if (mode === 'interval' || mode === 'nameInterval') {
    if (!width) return []
    if (reference !== undefined && reference >= low && reference <= high) {
      const from = Math.max(low,reference-12)
      const to = Math.min(high,reference+12)
      const other = from+pick(to-from)
      return [reference,other>=reference ? other+1 : other]
    }
    const distance = 1 + pick(Math.min(12, width))
    const root = low + pick(width - distance + 1)
    return pick(2) ? [root, root + distance] : [root + distance, root]
  }
  if (mode === 'playTriad') return promptNotes('quality', seed, low, high, length)
  if (mode === 'quality' || mode === 'inversion') {
    if (width < (mode === 'quality' ? 8 : 9)) return []
    const offsets = [...triads[pick(mode === 'quality' ? 4 : 2)]]
    const inversion = mode === 'inversion' ? pick(3) : 0
    for (let i = 0; i < inversion; i++) offsets.push(offsets.shift()! + 12)
    const span = offsets[2] - offsets[0]
    const root = low + pick(width - span + 1) - offsets[0]
    return offsets.map(offset => root + offset)
  }
  if (width < 12) return []
  const octaves=scaleSetup?.octaves??1
  const span=12*octaves
  if(width<span)return []
  const root=reference??(low+pick(width-span+1))
  if(root<low||root+span>high)return []
  const series=(pattern:number[])=>[...Array.from({length:octaves},(_,i)=>pattern.slice(0,-1).map(x=>root+i*12+x)).flat(),root+span]
  const up=series(patterns[mode])
  const down=series(mode==='melodicMinor'?patterns.minor:patterns[mode]).reverse()
  return scaleSetup?.direction==='up'?up:scaleSetup?.direction==='down'?down:[...up,...down.slice(1)]
}
