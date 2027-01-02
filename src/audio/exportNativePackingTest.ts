import { nativeTestSong } from './exportNativeFixture'
import { packNativeJob } from './exportNative'
import { TAIL_SEC } from './exportEncode'

export function runNativePackingTest(): number {
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }
  const song = nativeTestSong()
  const job = packNativeJob(song, { fluidDir: 'F', soundfonts: ['S'], masterGain: 1.37 })
  check(job.times.length === song.events.length && job.bytes.length === song.events.length * 3, 'one packed entry per event')
  const k = song.events.findIndex(e => (e.status & 0xf0) === 0x90)
  check(job.times[k] === song.events[k].time && job.tracks[k] === song.events[k].track
    && job.bytes[3 * k] === song.events[k].status && job.bytes[3 * k + 1] === song.events[k].d1 && job.bytes[3 * k + 2] === song.events[k].d2, 'event packed as time, track, status, d1, d2')
  check(job.job.channels.length === 16 && job.job.sampleRate === 44100 && job.job.tailSec === TAIL_SEC, '16 channels, 44.1 kHz, 2 s tail')
  check(job.job.masterGain === 1.37 && job.job.toneDb === 0 && job.job.compEnabled === false, 'master from the song (neutral) × the given gain')

  console.log(`native packing: ${pass} passed, ${fail} failed`)
  return fail
}
