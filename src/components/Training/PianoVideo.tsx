import { isAndroidApp } from '../../platform/android/runtime'
import { MotionCamera } from './MotionCamera'
import { drawCat, palettes } from './VideoScene'
import { seekFrame } from './VideoKeys'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../../store'
import { buildKeyLayoutRatios, isBlackKey } from '../../utils/keyLayout'
import { t } from '../../utils/i18n'

export function PianoVideo() {
  const midi = useStore((s) => s.midi)
  const canvas = useRef<HTMLCanvasElement>(null)
  const video = window.electronAPI.video
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    void video?.available().then(setOffline).catch(console.error)
  }, [video])
  const [theme, setTheme] = useState(0)
  const [model, setModel] = useState(false)
  const [hands, setHands] = useState(true)
  const [pet, setPet] = useState(false)
  const [camera, setCamera] = useState(0)
  const [venue, setVenue] = useState(0)
  const [gems, gem] = useState(false)
  const [bolt, lightning] = useState(false)
  const [staff, project] = useState(false)
  const [background, setBackground] = useState('')
  const movie = useRef<HTMLVideoElement>(null)
  useEffect(
    () => () => {
      if (background) URL.revokeObjectURL(background)
    },
    [background],
  )
  const [angle, setAngle] = useState(30)
  const [width, setWidth] = useState(isAndroidApp ? 640 : 1280)
  const [audio, setAudio] = useState(!isAndroidApp)
  const [fps, setFps] = useState(30)
  const [watermark, setWatermark] = useState('')
  const [opacity, setOpacity] = useState(55)
  const [pulse, setPulse] = useState(false)
  const [title, setTitle] = useState('')
  const [status, setStatus] = useState('')
  const [running, setRunning] = useState(false)
  const [position, setPosition] = useState(0)
  const cleanup = useRef<(() => void) | null>(null)
  const notes = useMemo(
    () =>
      midi?.tracks
        .filter((track) => !track.isDrum)
        .flatMap((tr) => tr.notes)
        .sort((a, b) => a.time - b.time) ?? [],
    [midi],
  )
  const keys = useMemo(() => {
    const low = notes.reduce((value, n) => Math.min(value, n.midi), 21)
    const high = notes.reduce((value, n) => Math.max(value, n.midi), 108)
    return buildKeyLayoutRatios(low, high).map((k, i) => ({ ...k, pitch: low + i }))
  }, [notes])
  useEffect(() => () => cleanup.current?.(), [])
  async function start(save: boolean, encode = false) {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx || !midi || !notes.length) return
    const clip = background ? movie.current : null
    if (clip && (!Number.isFinite(clip.duration) || !clip.duration || clip.readyState < 2)) {
      setStatus(t`Background video unavailable or still loading.`)
      return
    }
    const abort = new AbortController()
    const [sky, leftColor, rightColor] = palettes[theme]
    const height = el.height
    let envelope: Float32Array | undefined
    let duration = midi.duration
    const tilt = camera === 3 ? 0.58 : angle / 100
    const front = height * 0.78
    const visible = new Set<(typeof notes)[number]>()
    const active = new Set<number>()
    const keyOrder = keys.map(key => ({ ...key, black: isBlackKey(key.pitch) }))
      .sort((a, b) => Number(a.black) - Number(b.black))
    const scaleSteps = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6]
    let displayedSecond = -1
    const chunks: Blob[] = []
    let context: AudioContext | undefined
    let source: AudioBufferSourceNode | undefined
    let wav: Uint8Array | undefined
    let stream: MediaStream | undefined
    let recorder: MediaRecorder | undefined
    let frame = 0,
      index = 0,
      cancelled = false
    setStatus('')
    if (save) {
      try {
        if (audio) {
          setRunning(true)
          setStatus(t`Rendering SoundFont audio…`)
          if (!encode) context = new AudioContext()
          cleanup.current = () => {
            cancelled = true
            void context?.close()
            setRunning(false)
            setStatus('')
          }
          await context?.resume()
          const [{ studioBanks }, { renderStudio }, { buildExportSong }] = await Promise.all([
            import('../../audio/exportAudio'),
            import('../../audio/exportStudio'),
            import('../../audio/exportSong'),
          ])
          if (cancelled) return
          const state = useStore.getState()
          const banks = await studioBanks(state.selectedSoundfont)
          if (cancelled) return
          const sound = await renderStudio(
            buildExportSong(midi, state.tracks, 'original'),
            banks,
            (fraction) => {
              if (!cancelled) setStatus(t`Rendering audio · ${Math.round(fraction * 100)}%`)
            },
            () => cancelled,
          )
          if (cancelled) return
          if (!sound.l.length) throw Error('No audio')
          duration = Math.max(duration, sound.l.length / sound.rate)
          if (pulse) {
            // Keep a 50 Hz peak envelope so offline frames and live capture
            // use the same audio clock without retaining another stereo buffer.
            envelope = new Float32Array(Math.ceil((50 * sound.l.length) / sound.rate))
            let level = 0
            for (let i = 0; i < envelope.length; i++) {
              level *= 0.86
              const end = Math.min(sound.l.length, Math.floor(((i + 1) * sound.rate) / 50))
              for (let j = Math.floor((i * sound.rate) / 50); j < end; j += 8)
                level = Math.max(level, Math.abs(sound.l[j]), Math.abs(sound.r[j]))
              envelope[i] = level
            }
          }
          if (encode) wav = (await import('../../audio/exportEncode')).encodeWav(sound)
          else if (context) {
            const buffer = context.createBuffer(2, sound.l.length, sound.rate)
            buffer.copyToChannel(sound.l as Float32Array<ArrayBuffer>, 0)
            buffer.copyToChannel(sound.r as Float32Array<ArrayBuffer>, 1)
            source = context.createBufferSource()
            source.buffer = buffer
          }
          if (cancelled) return
          setStatus('')
        }
        if (!encode) {
          stream = el.captureStream(fps)
          if (source && context) {
            const destination = context.createMediaStreamDestination()
            source.connect(destination)
            stream.addTrack(destination.stream.getAudioTracks()[0])
          }
          recorder = new MediaRecorder(stream, { mimeType: 'video/webm' })
          recorder.ondataavailable = (e) => {
            if (e.data.size) chunks.push(e.data)
          }
          recorder.onstop = async () => {
            if (cancelled) return
            try {
              const movie = new Blob(chunks, { type: 'video/webm' })
              const path = isAndroidApp
                ? await (await import('../../platform/android/saveMovie')).saveMovie(movie)
                : await window.electronAPI.saveExport(
                    '',
                    useStore.getState().libraryFolder,
                    'Piano-' + Date.now() + '.webm',
                    new Uint8Array(await movie.arrayBuffer()),
                  )
              setStatus(path)
            } catch {
              setStatus(t`Could not save video.`)
            } finally {
              setRunning(false)
            }
          }
          recorder.onerror = () => {
            finish(true)
            setStatus(t`Video recording failed.`)
          }
        }
      } catch {
        if (cancelled) return
        cleanup.current = null
        setRunning(false)
        void context?.close()
        stream?.getTracks().forEach((track) => track.stop())
        setStatus(t`Video recording unavailable.`)
        return
      }
    }
    setRunning(true)
    let scene: ReturnType<typeof import('./PianoModel').pianoModel> | undefined
    function finish(cancel: boolean) {
      scene?.dispose()
      scene = undefined
      if (cancelled) return
      if (cancel) setStatus('')
      cancelled = cancel
      abort.abort()
      clip?.pause()
      if (encode && cancel) video?.cancel()
      cancelAnimationFrame(frame)
      if (recorder?.state === 'recording') recorder.stop()
      stream?.getTracks().forEach((track) => track.stop())
      void context?.close()
      if (!save || cancel || encode) setRunning(false)
      cleanup.current = null
    }
    cleanup.current = () => finish(true)
    if (model) {
      try {
        const { pianoModel } = await import('./PianoModel')
        if (cancelled) return
        scene = pianoModel(width, height, keys, notes, tilt, palettes[theme], hands, venue, theme === 2)
      } catch {
        finish(true)
        setStatus(t`3D unavailable. Disable 3D and try again.`)
        return
      }
    }
    if (clip && !encode) {
      clip.currentTime = 0
      try {
        await clip.play()
      } catch {
        finish(true)
        setStatus(t`Could not play the background.`)
        return
      }
      if (cancelled) return
    }
    try {
      recorder?.start(1000)
    } catch {
      finish(true)
      setStatus(t`Video recording unavailable.`)
      return
    }
    const startTime = performance.now()
    const audioStart = context?.currentTime ?? 0
    source?.start(audioStart)
    let zoom = 1,
      pan = 0,
      lastTime = 0
    const x = (u: number, y: number) =>
      width * (0.5 + (u - 0.5 - pan) * zoom * (1 - tilt * (1 - y / (scene ? front : height))))
    function face(left: number, right: number, y: number, bottom: number, color: string) {
      ctx!.fillStyle = color
      ctx!.beginPath()
      ctx!.moveTo(x(left, y), y)
      ctx!.lineTo(x(right, y), y)
      ctx!.lineTo(x(right, bottom), bottom)
      ctx!.lineTo(x(left, bottom), bottom)
      ctx!.closePath()
      ctx!.fill()
      if (theme === 2) {
        ctx!.strokeStyle = '#171126'
        ctx!.lineWidth = 2
        ctx!.stroke()
      }
      if (gems && y < front && bottom <= front) {
        ctx!.save()
        ctx!.fillStyle = 'rgba(255,255,255,.45)'
        ctx!.beginPath()
        ctx!.moveTo(x(left, y), y)
        ctx!.lineTo(x(right, y), y)
        ctx!.lineTo(x((left + right) / 2, bottom), bottom)
        ctx!.fill()
        ctx!.restore()
      }
    }
    function draw(now: number) {
      const time = encode ? now : context ? context.currentTime - audioStart : (now - startTime) / 1000
      const second = Math.floor(time)
      if (second !== displayedSecond) {
        displayedSecond = second
        setPosition(second)
      }
      ctx!.fillStyle = sky
      ctx!.fillRect(0, 0, width, height)
      while (index < notes.length && notes[index].time <= time + 4) visible.add(notes[index++])
      if (clip && clip.readyState >= 2) {
        ctx!.globalAlpha = 0.45
        ctx!.drawImage(clip, 0, 0, width, height)
        ctx!.globalAlpha = 1
      }
      if (envelope) {
        ctx!.globalAlpha = Math.min(0.25, (envelope[Math.floor(time * 50)] ?? 0) * 0.3)
        ctx!.fillStyle = rightColor
        ctx!.fillRect(0, 0, width, front)
        ctx!.globalAlpha = 1
      }
      zoom = camera === 2 ? 1.25 + 0.24 * Math.sin(time * 0.37) : camera === 3 ? 1.65 : camera ? 1.45 : 1
      if (camera) {
        let sum = 0,
          count = 0
        for (const n of visible) {
          if (n.time + n.duration < time || n.time > time + 0.5) continue
          const key = keys[n.midi - keys[0].pitch]
          if (key) {
            sum += key.x + key.width / 2
            count++
          }
        }
        if (count)
          pan +=
            (Math.max(-0.15, Math.min(0.15, sum / count - 0.5)) - pan) * (1 - Math.exp(-4 * (time - lastTime)))
        lastTime = time
      }
      active.clear()
      if (venue && !scene) {
        ctx!.save()
        ctx!.strokeStyle = leftColor
        ctx!.globalAlpha = 0.22
        for (let i = 0; i < 32; i++) {
          if (venue === 1) {
            ctx!.beginPath()
            ctx!.moveTo(width / 2, front * 0.3)
            ctx!.lineTo(width * (i / 16 - 0.5), front)
            ctx!.stroke()
            const d = (i / 32) ** 2
            ctx!.strokeRect(-1, front * (0.3 + 0.7 * d), width + 2, 1)
          } else {
            ctx!.fillStyle = rightColor
            ctx!.globalAlpha = 0.5 + 0.45 * Math.sin(i + time * 2)
            ctx!.fillRect(width * ((i * 0.618) % 1), front * ((i * 0.372) % 1), 3, 3)
          }
        }
        ctx!.restore()
      }
      for (const note of visible) {
        if (note.time + note.duration < time) {
          visible.delete(note)
          continue
        }
        const key = keys[note.midi - keys[0].pitch]
        if (!key) continue
        if (note.time <= time) active.add(note.midi)
        face(
          key.x + 0.0004,
          key.x + key.width - 0.0004,
          Math.max(0, front * (1 + (time - note.time - note.duration) / 4)),
          Math.min(front, front * (1 + (time - note.time) / 4)),
          note.hand === 'L' ? leftColor : rightColor,
        )
      }
      if (scene) scene.draw(ctx!, time, pan, zoom, active)
      else
        for (const key of keyOrder) {
          const { pitch: n, black } = key
          const bottom = height * (black ? 0.91 : 1)
          const depth = height * (active.has(n) ? 0.006 : 0.019)
          face(key.x + 0.0004, key.x + key.width - 0.0004, bottom - depth, bottom, black ? '#090a11' : '#898da0')
          face(
            key.x + 0.0004,
            key.x + key.width - 0.0004,
            front,
            bottom - depth,
            active.has(n) ? '#ff8f30' : black ? '#14161e' : '#eeeef0',
          )
        }
      if (bolt)
        for (const pitch of active) {
          const k = keys[pitch - keys[0].pitch],
            u = x(k.x + k.width / 2, front)
          ctx!.save()
          ctx!.strokeStyle = 'white'
          ctx!.shadowColor = rightColor
          ctx!.shadowBlur = 8
          ctx!.beginPath()
          ctx!.moveTo(u, front)
          for (let i = 1; i <= 9; i++)
            ctx!.lineTo(u + Math.sin(pitch + i * 45 + Math.floor(time * 18)) * 7, front - i * height * 0.009)
          ctx!.stroke()
          ctx!.restore()
        }
      if (staff) {
        ctx!.save()
        const gap = height * 0.013
        ctx!.fillStyle = '#070916be'
        ctx!.fillRect(0, height * 0.09, width, height * 0.26)
        for (const base of [0.18, 0.3])
          for (let i = 0; i < 5; i++) {
            ctx!.fillStyle = '#ffffff66'
            ctx!.fillRect(0, height * base - i * gap, width, 1)
          }
        for (const n of visible) {
          const low = n.hand === 'L' || (!n.hand && n.midi < 60)
          const d = Math.floor(n.midi / 12) * 7 + scaleSteps[n.midi % 12]
          const y = height * (low ? 0.3 : 0.18) - ((d - (low ? 25 : 37)) * gap) / 2
          const u = width * (0.16 + Math.max(0, n.time - time) * 0.2)
          ctx!.fillStyle = low ? leftColor : rightColor
          ctx!.shadowColor = ctx!.fillStyle
          ctx!.shadowBlur = n.time <= time ? 18 : 0
          ctx!.beginPath()
          ctx!.ellipse(u, y, gap * 0.7, gap * 0.5, -0.4, 0, Math.PI * 2)
          ctx!.fill()
          if (isBlackKey(n.midi)) ctx!.fillText('♯', u - gap * 2, y)
        }
        ctx!.restore()
      }
      if (pet) drawCat(ctx!, time, active.size > 0, rightColor)
      ctx!.fillStyle = 'white'
      ctx!.font = Math.round(height * 0.04) + 'px sans-serif'
      ctx!.fillText(title, 20, height * 0.07)
      if (watermark.trim()) {
        ctx!.save()
        ctx!.globalAlpha = opacity / 100
        ctx!.textAlign = 'right'
        ctx!.font = Math.round(height * 0.028) + 'px sans-serif'
        ctx!.shadowColor = 'black'
        ctx!.shadowBlur = 4
        ctx!.fillText(watermark, width * 0.98, height * 0.74, width * 0.48)
        ctx!.restore()
      }
      if (encode) return
      if (time >= duration) finish(false)
      else frame = requestAnimationFrame(liveFrame)
    }
    function liveFrame(now: number) {
      try {
        draw(now)
      } catch {
        finish(true)
        setStatus(t`The video renderer stopped. Try a lower resolution or disable 3D.`)
      }
    }
    if (encode && video) {
      try {
        await video.start(width, fps, wav)
        if (cancelled) {
          video.cancel()
          return
        }
        const total = Math.ceil(duration * fps)
        for (let i = 0; i < total && !cancelled; i++) {
          if (clip) await seekFrame(clip, (i / fps) % clip.duration, abort.signal)
          if (cancelled) break
          draw(i / fps)
          await video.frame(new Uint8Array(ctx.getImageData(0, 0, width, height).data.buffer))
          if (i % fps === 0) setStatus(t`Encoding · ${Math.floor((i * 100) / total)}%`)
        }
        if (!cancelled) setStatus(await video.finish())
      } catch {
        video.cancel()
        if (!cancelled) setStatus(t`Offline encoding failed. Check FFmpeg and available disk space.`)
      } finally {
        finish(cancelled)
      }
    } else frame = requestAnimationFrame(liveFrame)
  }
  if (!notes.length) return <p>{t`Open a song with pitched notes first.`}</p>
  return (
    <>
      {background && <video ref={movie} hidden src={background} loop muted playsInline preload="auto" />}
      <canvas
        ref={canvas}
        width={width}
        height={(width * 9) / 16}
        style={{ width: 'min(100%, 720px)', maxHeight: '42vh', objectFit: 'contain', background: '#101625' }}
      />
      <small>
        {t`Silent preview · keep this window visible during export.`} {position}s /{' '}
        {Math.ceil(midi?.duration ?? 0)}s
      </small>
      {running ? (
        <button onClick={() => cleanup.current?.()}>{t`Cancel`}</button>
      ) : (
        <div className="training-row">
          <label>
            <input type="checkbox" checked={audio} onChange={() => setAudio(!audio)} />
            {t`SoundFont audio on export`}
          </label>
          <select aria-label={t`Theme`} value={theme} onChange={(e) => setTheme(+e.target.value)}>
            {[t`Midnight`, t`Orchid`, t`Cartoon`, t`Forest`].map((name, i) => (
              <option key={i} value={i}>
                {name}
              </option>
            ))}
          </select>
          <select aria-label={t`View`} value={camera} onChange={(e) => setCamera(+e.target.value)}>
            {[t`Fixed`, t`Follow notes`, t`Cinematic`, t`Pianist view`].map((v, i) => (
              <option key={v} value={i}>
                {v}
              </option>
            ))}
          </select>
          <select aria-label={t`Venue`} value={venue} onChange={(e) => setVenue(+e.target.value)}>
            {[t`Studio`, t`Stage`, t`Stars`].map((v, i) => (
              <option key={v} value={i}>
                {v}
              </option>
            ))}
          </select>
          <label>
            <input type="checkbox" checked={staff} onChange={() => project(!staff)} />
            {t`Glowing staff`}
          </label>
          <label>
            <input type="checkbox" checked={gems} onChange={() => gem(!gems)} />
            {t`Gem facets`}
          </label>
          <label>
            <input type="checkbox" checked={bolt} onChange={() => lightning(!bolt)} />
            {t`Lightning`}
          </label>
          <label>
            <input type="checkbox" checked={pet} onChange={() => setPet(!pet)} />
            {t`Animated cat`}
          </label>
          <label>
            {t`Background video`}{' '}
            <input
              type="file"
              accept="video/*"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) setBackground(URL.createObjectURL(file))
                e.target.value = ''
              }}
            />
          </label>
          {background && <button onClick={() => setBackground('')}>{t`Remove background`}</button>}
          <label>
            <input type="checkbox" checked={model} onChange={() => setModel(!model)} />
            {t`3D piano`}
          </label>
          {model && (
            <label>
              <input type="checkbox" checked={hands} onChange={() => setHands(!hands)} />
              {t`Animated hands`}
            </label>
          )}
          {!isAndroidApp && (
            <MotionCamera
              adjust={(direction) => setAngle((value) => Math.min(65, Math.max(0, value + direction * 5)))}
            />
          )}
          <label>
            {t`Perspective`}{' '}
            <input type="range" min={0} max={65} value={angle} onChange={(e) => setAngle(+e.target.value)} />
          </label>
          <label>
            {t`Watermark`}{' '}
            <input maxLength={60} value={watermark} onChange={(e) => setWatermark(e.target.value)} />
          </label>
          {watermark && (
            <label>
              {t`Watermark opacity`}{' '}
              <input
                type="range"
                min={0}
                max={100}
                value={opacity}
                onChange={(e) => setOpacity(+e.target.value)}
              />
              {opacity}%
            </label>
          )}
          <label>
            <input type="checkbox" checked={pulse} disabled={!audio} onChange={() => setPulse(!pulse)} />
            {t`Pulse background with SoundFont audio during export`}
          </label>
          <input
            placeholder={t`Video title`}
            maxLength={60}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <select aria-label={t`Resolution`} value={width} onChange={(e) => setWidth(+e.target.value)}>
            {[640, 1280, 1920].map((w) => (
              <option key={w} value={w}>
                {w} × {(w * 9) / 16}
              </option>
            ))}
          </select>
          <select aria-label={t`Frame rate`} value={fps} onChange={(e) => setFps(+e.target.value)}>
            {[24, 30, 60].map((n) => (
              <option key={n} value={n}>
                {n} fps
              </option>
            ))}
          </select>
          <button onClick={() => start(false)}>{t`Preview`}</button>
          {offline && <button onClick={() => start(true, true)}>{t`Offline WebM`}</button>}
          {typeof HTMLCanvasElement.prototype.captureStream === 'function' &&
            typeof MediaRecorder !== 'undefined' &&
            MediaRecorder.isTypeSupported('video/webm') && (
              <button onClick={() => start(true)}>{t`Save WebM`}</button>
            )}
        </div>
      )}
      <span role="status" style={{ overflowWrap: 'anywhere' }}>
        {status}
      </span>
    </>
  )
}
