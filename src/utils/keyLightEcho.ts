// ── Light notes a keyboard sends back ───────────────────────────────────────
// Some keyboards echo every note they receive. A note-on Praxiano sent only to
// light a key must not come back as the player pressing it. Same velocity,
// same key, soon after: an echo, counted once. Shared by the lights output
// (hooks/keyLightsOutput.ts) and the MIDI input (hooks/useMidiInput.ts).
import { LIGHT_VELOCITY } from './keyLights'

const ECHO_MS = 250
interface EchoQueue { times: number[]; head: number }
const sent = new Map<string, EchoQueue>()

function skipExpired(queue: EchoQueue, now: number): void {
  while (queue.head < queue.times.length && now - queue.times[queue.head] >= ECHO_MS) queue.head++
}

export const echoKey = (device: string, note: number) => `${device}:${note}`

export function noteLightSent(device: string, msgs: number[][], now = performance.now()): void {
  for (const [status, note, vel] of msgs) {
    if ((status & 0xF0) !== 0x90 || vel !== LIGHT_VELOCITY) continue
    const key = echoKey(device, note)
    const queue = sent.get(key)
    if (!queue) {
      sent.set(key, { times: [now], head: 0 })
      continue
    }
    skipExpired(queue, now)
    if (queue.head > 0 && queue.head * 2 >= queue.times.length) {
      queue.times.copyWithin(0, queue.head)
      queue.times.length -= queue.head
      queue.head = 0
    }
    queue.times.push(now)
  }
}

export function isLightEcho(device: string, note: number, vel: number, now = performance.now()): boolean {
  if (vel !== LIGHT_VELOCITY) return false
  const key = echoKey(device, note)
  const queue = sent.get(key)
  if (!queue) return false
  skipExpired(queue, now)
  const found = queue.head < queue.times.length
  if (found) queue.head++
  if (queue.head === queue.times.length) sent.delete(key)
  return found
}

export function clearLightEchoes(): void { sent.clear() }
