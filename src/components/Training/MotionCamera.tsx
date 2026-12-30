import { useEffect, useRef, useState } from 'react'
import { t } from '../../utils/i18n'

// Local motion only. No webcam pixels enter the preview or exported movie.
export function MotionCamera({ adjust }: { adjust: (direction: number) => void }) {
  const [second, show] = useState(false)
  if (!navigator.mediaDevices?.getUserMedia) return null
  return (
    <>
      <Camera adjust={adjust} />
      <label>
        <input type="checkbox" checked={second} onChange={() => show(!second)} />
        {t`Second gesture camera`}
      </label>
      {second && <Camera adjust={adjust} />}
    </>
  )
}
function Camera({ adjust }: { adjust: (direction: number) => void }) {
  const [enabled, setEnabled] = useState(false)
  const [error, setError] = useState(false)
  const [devices, list] = useState<MediaDeviceInfo[]>([])
  const [id, choose] = useState('')
  const [delay, setDelay] = useState(0)
  useEffect(() => {
    let live = true
    const refresh = () =>
      void navigator.mediaDevices
        .enumerateDevices()
        .then((items) => {
          if (live) list(items.filter((d) => d.kind === 'videoinput' && d.deviceId))
        })
        .catch(() => {})
    refresh()
    navigator.mediaDevices.addEventListener('devicechange', refresh)
    return () => {
      live = false
      navigator.mediaDevices.removeEventListener('devicechange', refresh)
    }
  }, [enabled])
  const update = useRef(adjust)
  update.current = adjust
  useEffect(() => {
    if (!enabled) return
    let disposed = false
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    const canvas = document.createElement('canvas')
    canvas.width = 48
    canvas.height = 24
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    let previous: Uint8ClampedArray | undefined
    let timer = 0,
      last = 0
    const pending = new Set<number>()
    function hide() {
      if (document.hidden) setEnabled(false)
    }
    document.addEventListener('visibilitychange', hide)
    async function start() {
      if (!ctx) throw Error()
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { deviceId: id ? { exact: id } : undefined, width: 320, height: 180 },
        audio: false,
      })
      if (disposed) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      video.srcObject = stream
      stream.getVideoTracks()[0].onended = () => {
        if (!disposed) setEnabled(false)
      }
      await video.play()
      if (disposed) return
      timer = window.setInterval(() => {
        ctx.drawImage(video, 0, 0, 48, 24)
        const data = ctx.getImageData(0, 0, 48, 24).data
        let left = 0,
          right = 0
        if (previous)
          for (let i = 1; i < data.length; i += 4) {
            if (Math.abs(previous[i] - data[i]) < 35) continue
            const x = (i >> 2) % 48
            if (x < 16) right++
            if (x >= 32) left++
          }
        previous = data
        if (
          performance.now() - last < 450 ||
          Math.max(left, right) < 46 ||
          Math.min(left, right) * 3 > Math.max(left, right)
        )
          return
        last = performance.now()
        const direction = right > left ? 1 : -1
        const token = window.setTimeout(() => {
          pending.delete(token)
          update.current(direction)
        }, delay)
        pending.add(token)
      }, 100)
    }
    void start().catch(() => {
      if (!disposed) {
        setError(true)
        setEnabled(false)
      }
    })
    return () => {
      disposed = true
      clearInterval(timer)
      for (const token of pending) clearTimeout(token)
      document.removeEventListener('visibilitychange', hide)
      const stream = video.srcObject as MediaStream | null
      stream?.getTracks().forEach((track) => track.stop())
      video.srcObject = null
    }
  }, [enabled, id, delay])
  if (!navigator.mediaDevices?.getUserMedia) return null
  return (
    <>
      <select aria-label={t`Camera`} value={id} onChange={(e) => choose(e.target.value)}>
        <option value="">{t`Default camera`}</option>
        {devices.map((d, i) => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.label || i + 1}
          </option>
        ))}
      </select>
      <label>
        {t`Delay (ms)`}{' '}
        <input
          type="number"
          disabled={enabled}
          min="0"
          max="3000"
          value={delay}
          onChange={(e) => setDelay(Math.min(3000, Math.max(0, +e.target.value)))}
        />
      </label>
      <button
        aria-pressed={enabled}
        onClick={() => {
          setError(false)
          setEnabled(!enabled)
        }}
      >
        {enabled ? t`Turn camera off` : t`Enable webcam gestures`}
      </button>
      {enabled && (
        <small>{t`Wave on the left or right to adjust perspective. Local only. Camera stops when preview or export starts.`}</small>
      )}
      {error && <span role="alert">{t`Camera unavailable or permission denied.`}</span>}
    </>
  )
}
