import { buildFileGrid } from './beatGridBuild'
import { buildBeatGrid } from './beatGrid'
import type { ParsedMidi } from '../types'

export function runBeatGridTest(): number {
  console.group('[beatGrid] self-check')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }

  // 4/4 at 120bpm: bar = 2s, half-bar = 1s
  const m1 = { _barTimes: [0, 2, 4, 6], duration: 8 } as unknown as ParsedMidi
  const g1 = buildBeatGrid(m1)
  check(JSON.stringify(g1.bars) === '[0,2,4,6]', '4/4 bars pass through')
  check(g1.halfBars[0] === 0 && g1.halfBars[1] === 1 && g1.halfBars[2] === 2,
    `half-bars interleave midpoints, got ${g1.halfBars.slice(0,3)}`)

  // missing grid -> 2s fallback
  const m2 = { duration: 10 } as unknown as ParsedMidi
  const g2 = buildBeatGrid(m2)
  check(g2.bars.length > 0 && g2.bars[1] === 2, 'fallback grid is 2s')

  const mixed = buildFileGrid({
    ppq: 480,
    timeSignatures: [
      { ticks: 480, timeSignature: [3, 4] },
      { ticks: 1440, timeSignature: [4, 4] },
      { ticks: 1440, timeSignature: [6, 8] },
    ],
    ticksToSeconds: ticks => ticks / 960,
    secondsToTicks: seconds => seconds * 960,
  }, 3)
  check(mixed.barTimes.join() === '0,1.5,3,4.5', 'first signature applies at the start and the last signature at a shared tick wins')
  check(mixed.beatTimes.slice(0, 9).join() === '0,0.5,1,1.5,1.75,2,2.25,2.5,2.75', 'the beat spacing follows the new meter')

  console.log(`beatGrid: ${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}
