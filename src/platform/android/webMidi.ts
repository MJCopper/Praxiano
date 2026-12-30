// Adapts Pianooo’s Web MIDI facade to Android MidiManager.
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

interface NativeEndpoint { id: string; name: string; manufacturer: string }
interface PraxianoMidiPlugin {
  listDevices(): Promise<{ inputs: NativeEndpoint[]; outputs: NativeEndpoint[] }>
  send(opts: { id: string; data: number[] }): Promise<void>
  showBluetoothPairing(): Promise<void>
  addListener(event: 'midiMessage', fn: (e: { id: string; data: number[]; ageMs?: number }) => void): Promise<PluginListenerHandle>
  addListener(event: 'devicesChanged', fn: () => void): Promise<PluginListenerHandle>
}

export const PraxianoMidi = registerPlugin<PraxianoMidiPlugin>('PraxianoMidi')

type PortState = 'connected' | 'disconnected'

class Port extends EventTarget {
  state: PortState = 'connected'
  connection: 'open' | 'closed' | 'pending' = 'closed'
  onmidimessage: ((e: Event) => void) | null = null
  onstatechange: ((e: Event) => void) | null = null
  version = '1.0'
  constructor(public id: string, public name: string, public manufacturer: string, public type: 'input' | 'output') { super() }
  open() { this.connection = 'open'; return Promise.resolve(this) }
  close() { this.connection = 'closed'; return Promise.resolve(this) }
  send(data: number[] | Uint8Array) {
    if (this.type !== 'output' || this.state !== 'connected') return
    // Drop SysEx: nothing in Praxiano needs it and BLE links choke on large ones
    const bytes = Array.from(data)
    if (!bytes.length || bytes[0] === 0xF0) return
    void PraxianoMidi.send({ id: this.id, data: bytes }).catch(() => {})
  }
  clear() {}
  deliver(bytes: number[], ageMs = 0) {
    // WebKit has no MIDIMessageEvent constructor — a plain Event carrying
    // `data` is all Praxiano's handler reads
    const e = new Event('midimessage') as Event & { data: Uint8Array }
    Object.defineProperty(e, 'timeStamp', { value: Math.max(0, performance.now() - ageMs) })
    Object.defineProperty(e, 'data', { value: new Uint8Array(bytes) })
    this.dispatchEvent(e)
    this.onmidimessage?.(e)
  }
}

const inputs = new Map<string, Port>()
const outputs = new Map<string, Port>()


class Access extends EventTarget {
  onstatechange: ((e: Event) => void) | null = null
  sysexEnabled = false
  get inputs() { return new Map(inputs) }
  get outputs() { return new Map(outputs) }
  fire(port: Port) {
    const e = new Event('statechange') as Event & { port: Port }
    Object.defineProperty(e, 'port', { value: port })
    this.dispatchEvent(e)
    this.onstatechange?.(e)
  }
}

function sync(map: Map<string, Port>, list: NativeEndpoint[], type: 'input' | 'output'): Port[] {
  const changed: Port[] = []
  const present = new Set(list.map(d => d.id))
  for (const d of list) {
    const known = map.get(d.id)
    if (!known) { const p = new Port(d.id, d.name, d.manufacturer, type); map.set(d.id, p); changed.push(p) }
    else if (known.state !== 'connected') { known.state = 'connected'; changed.push(known) }
  }
  // Like Chromium, an unplugged port stays listed as disconnected
  for (const p of map.values()) if (!present.has(p.id) && p.state === 'connected') { p.state = 'disconnected'; changed.push(p) }
  return changed
}

const accesses = new Set<WeakRef<Access>>()

async function refreshDevices() {
  const { inputs: ins, outputs: outs } = await PraxianoMidi.listDevices()
  const changed = [...sync(inputs, ins, 'input'), ...sync(outputs, outs, 'output')]
  for (const p of changed) {
    const e = new Event('statechange')
    p.dispatchEvent(e); p.onstatechange?.(e)
    for (const ref of accesses) {
      const access = ref.deref()
      if (access) access.fire(p)
      else accesses.delete(ref)
    }
  }
}

let ready: Promise<void> | null = null
function start(): Promise<void> {
  ready ??= (async () => {
    await PraxianoMidi.addListener('midiMessage', ({ id, data, ageMs }) => { if (!document.hidden) inputs.get(id)?.deliver(data, ageMs) })
    await PraxianoMidi.addListener('devicesChanged', () => { void refreshDevices().catch(console.error) })
    await refreshDevices()
  })()
  return ready
}

/** Exposes the Android MIDI service through the API the renderer already uses. */
export function installWebMidi() {
  if (!Capacitor.isPluginAvailable('PraxianoMidi')) return
  const requestMIDIAccess = async () => {
    await start()
    const access = new Access()
    accesses.add(new WeakRef(access))
    return access as unknown as MIDIAccess
  }
  Object.defineProperty(navigator, 'requestMIDIAccess', { value: requestMIDIAccess, configurable: true, writable: true })
}
