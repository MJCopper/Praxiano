import { create } from 'zustand'

type Levels = Record<string, number>
export const useMirror = create(() => ({
  levels: { primary: 1 } as Levels,
  devices: [] as MediaDeviceInfo[],
  failed: false,
  monitor: false,
}))
let graph: { ctx: AudioContext; primary: GainNode; outputs: AudioNode[] } | undefined
const routes = new Map<string, { gain: GainNode; stop: () => void }>()
let mic: MediaStreamAudioSourceNode | undefined
let request = 0,
  revision = 0
export async function monitorMic(enabled: boolean) {
  const token = ++request
  mic?.disconnect()
  mic?.mediaStream.getTracks().forEach((track) => track.stop())
  mic = undefined
  useMirror.setState({ monitor: false })
  if (!enabled || !graph || !routes.size) return
  let stream: MediaStream | undefined
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    if (token !== request) {
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    mic = graph.ctx.createMediaStreamSource(stream)
    for (const route of routes.values()) mic.connect(route.gain)
    stream.getAudioTracks()[0].onended = () => void monitorMic(false)
    useMirror.setState({ monitor: true })
  } catch {
    stream?.getTracks().forEach((t) => t.stop())
    if (token === request) useMirror.setState({ failed: true })
  }
}
function route() {
  if (!graph) return
  const { ctx, primary, outputs } = graph
  const { devices, levels } = useMirror.getState()
  primary.gain.setTargetAtTime(levels.primary, ctx.currentTime, 0.01)
  for (const [id, r] of routes)
    if (!(id in levels) || !devices.some((d) => d.deviceId === id)) {
      r.stop()
      routes.delete(id)
      void monitorMic(false)
    }
  for (const { deviceId: id } of devices) {
    if (!(id in levels)) continue
    const existing = routes.get(id)
    if (existing) {
      existing.gain.gain.setTargetAtTime(levels[id], ctx.currentTime, 0.01)
      continue
    }
    const gain = ctx.createGain(),
      bus = ctx.createMediaStreamDestination(),
      audio = new Audio()
    gain.gain.value = levels[id]
    gain.connect(bus)
    for (const output of outputs) output.connect(gain)
    void monitorMic(false)
    const stop = () => {
      for (const output of outputs)
        try {
          output.disconnect(gain)
        } catch {}
      gain.disconnect()
      audio.pause()
      audio.srcObject = null
      bus.stream.getTracks().forEach((t) => t.stop())
    }
    routes.set(id, { gain, stop })
    void audio
      .setSinkId(id)
      .then(() => {
        if (routes.get(id)?.gain !== gain) return
        audio.srcObject = bus.stream
        return audio.play()
      })
      .catch(() => {
        if (routes.get(id)?.gain !== gain) return
        void monitorMic(false)
        stop()
        routes.delete(id)
        useMirror.setState({ failed: true })
      })
  }
}
export async function refreshMirror() {
  try {
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter(
      (d) => d.kind === 'audiooutput' && d.deviceId && !['default', 'communications'].includes(d.deviceId),
    )
    useMirror.setState({ devices })
    route()
  } catch {
    useMirror.setState({ failed: true })
  }
}
export function selectMirror(id: string, value?: number) {
  revision++
  const levels = { ...useMirror.getState().levels }
  if (value === undefined) delete levels[id]
  else levels[id] = value
  useMirror.setState({ levels, failed: false })
  route()
  void window.electronAPI
    .setPrefs({ 'studio.levels': JSON.stringify(levels) })
    .catch(() => useMirror.setState({ failed: true }))
}
function hide() {
  if (document.hidden) void monitorMic(false)
}
function dispose() {
  void monitorMic(false)
  for (const r of routes.values()) r.stop()
  routes.clear()
  graph = undefined
  navigator.mediaDevices?.removeEventListener('devicechange', refreshMirror)
  document.removeEventListener('visibilitychange', hide)
}
export function attachMirror(ctx: AudioContext, primary: GainNode, ...outputs: AudioNode[]) {
  if (!('setSinkId' in HTMLMediaElement.prototype) || !navigator.mediaDevices) return
  dispose()
  graph = { ctx, primary, outputs }
  navigator.mediaDevices.addEventListener('devicechange', refreshMirror)
  document.addEventListener('visibilitychange', hide)
  void window.electronAPI
    .getPrefs(['studio.mirror', 'studio.levels'])
    .then((p) => {
      if (!revision && graph?.ctx === ctx) {
        const levels: Levels = { primary: 1 }
        if (p['studio.levels']) {
          for (const [id, value] of Object.entries(JSON.parse(p['studio.levels'])))
            if (typeof value === 'number' && value >= 0 && value <= 1) levels[id] = value
        } else if (p['studio.mirror']) levels[p['studio.mirror']] = 1
        useMirror.setState({ levels })
        route()
      }
      return refreshMirror()
    })
    .catch(() => useMirror.setState({ failed: true }))
}
if (import.meta.hot) import.meta.hot.dispose(dispose)
