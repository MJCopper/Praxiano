import assert from 'node:assert/strict'
import { base64ToBytes, bytesToBase64 } from './base64'

export function runBase64Test() {
  for (const n of [0, 1, 2, 3, 24575, 24576, 24577, 100001]) {
    const data = Uint8Array.from({ length: n + 3 }, (_, i) => i % 256).subarray(2, n + 2)
    const text = Buffer.from(data).toString('base64')
    assert.equal(bytesToBase64(data), text)
    assert.deepEqual(base64ToBytes(text), data)
  }
  assert.throws(() => base64ToBytes('!'))
  return 0
}
