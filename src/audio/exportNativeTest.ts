import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { nativeTestSong } from './exportNativeFixture'
import { packNativeJob } from './exportNative'
import { TAIL_SEC } from './exportEncode'

export async function runExportNativeTest(): Promise<number> {
  console.group('[exportNative] self-check')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }

  const song = nativeTestSong()
  const dir = process.env.PRAXIANO_TEST_NATIVE_DIR || 'native/build'
  const req = createRequire(resolve('package.json'))
  const { OfflineRender } = req(resolve(dir, 'praxiano_audio.node'))
  const real = packNativeJob(song, { fluidDir: resolve(dir, 'fluidsynth'), soundfonts: [resolve('public/GeneralUser-GS.sf2')], masterGain: 1.37 })
  const r = new OfflineRender(real.job, real.times, real.tracks, real.bytes, real.trackCount, real.duration)
  let out: Float32Array[] | null = null, last = 0
  while (!(out = r.take())) { last = r.progress(); await new Promise(res => setTimeout(res, 50)) }
  const want = Math.round((20 + TAIL_SEC) * 44100)
  check(Math.abs(out[0].length - want) <= 1 && out[1].length === out[0].length, `length = song + tail (${want}), got ${out[0].length}`)
  let peak = 0
  for (let i = 0; i < out[0].length; i++) peak = Math.max(peak, Math.abs(out[0][i]), Math.abs(out[1][i]))
  check(peak > 0.01, `makes sound, peak ${peak}`)
  check(last >= 0 && last <= 1, `progress in 0..1, got ${last}`)

  // 3. Cancel
  const c = new OfflineRender(real.job, real.times, real.tracks, real.bytes, real.trackCount, real.duration)
  c.cancel()
  let threw = ''
  try { while (!c.take()) await new Promise(res => setTimeout(res, 20)) } catch (e: any) { threw = String(e?.message ?? e) }
  check(threw === 'cancelled', `cancel → "cancelled", got "${threw}"`)

  console.log(`exportNative: ${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}
