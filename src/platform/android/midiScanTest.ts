import assert from 'node:assert/strict'
import { midiScanner } from './midiScan'

export async function runMidiScanTest() {
  const seen: number[] = []
  let reads = 0
  let resolve!: (value: number) => void
  let reject!: (error: Error) => void
  const scan = midiScanner(() => new Promise<number>((ok, fail) => {
    reads++
    resolve = ok
    reject = fail
  }), value => seen.push(value))

  const first = scan()
  assert.equal(scan(), first)
  await Promise.resolve()
  scan(true)
  scan(true)
  resolve(1)
  await Promise.resolve()
  assert.equal(reads, 2)
  assert.deepEqual(seen, [])
  resolve(2)
  await first
  assert.deepEqual(seen, [2])

  const failed = scan()
  await Promise.resolve()
  reject(new Error('unavailable'))
  await assert.rejects(failed, /unavailable/)
  const retry = scan()
  await Promise.resolve()
  scan(true)
  reject(new Error('disconnected'))
  await Promise.resolve()
  resolve(3)
  await retry
  assert.deepEqual(seen, [2, 3])
  assert.equal(reads, 5)
  return 0
}
