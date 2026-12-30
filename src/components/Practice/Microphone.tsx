import { getNoteName } from '../../utils/noteNames'
import { useEffect } from 'react'
import { useMic, AttackDetector } from '../../practice/acoustic'
import { currentMatcher, microphoneStrike, rebuildListening, useWaiting } from '../../practice/listen'
import { usePractice } from '../../practice/practiceMode'
import { startWaiting, waitingOn, endHold } from '../../practice/waiting'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'

const prefs = 'practice.acoustic.v1'
function stop(status = '') {
  useMic.setState({
    enabled: false,
    preview: false,
    result: '',
    status,
    level: 0,
    calibrate: false,
    headphones: false,
  })
}
function configure(patch: { sensitivity?: number; tuning?: number }) {
  useMic.setState(patch)
  const { sensitivity, tuning } = useMic.getState()
  void window.electronAPI.setPrefs({ [prefs]: { sensitivity, tuning } }).catch(console.error)
}
export function MicrophoneControl() {
  const m = useMic()
  const playing = useStore((s) => s.playbackState === 'playing')
  const holding = useWaiting((s) => s.holding)
  useEffect(
    () => () => {
      if (useMic.getState().preview) stop()
    },
    [],
  )
  const waiting = usePractice(
    (p) => p.active && p.songReady && (p.way === 'wait' || (p.way === 'practise' && p.waitOn)),
  )
  return (
    <div className="input-mic">
      {!m.enabled && (
        <button
          disabled={playing || holding}
          onClick={() =>
            m.preview
              ? stop()
              : useMic.setState({ preview: true, result: '', status: t`Starting microphone…` })
          }
        >
          {m.preview ? t`Stop microphone preview` : t`Preview microphone`}
        </button>
      )}
      <button
        disabled={!waiting && !m.enabled}
        aria-pressed={m.enabled}
        onClick={() => {
          if (m.enabled) {
            stop()
            return
          }
          useMic.setState({
            enabled: true,
            preview: false,
            calibrate: false,
            result: '',
            status: t`Starting microphone…`,
          })
          if (!useWaiting.getState().holding) startWaiting()
          if (!useWaiting.getState().holding) stop(t`No playable cue here. Select a passage and retry.`)
        }}
      >
        {m.enabled ? t`Use keyboard instead` : t`Microphone · experimental`}
      </button>
      {!waiting && <small>{t`Open a playable song and enable Wait first.`}</small>}
      <span role="status">{m.status}</span>
      {(m.enabled || m.preview) && (
        <>
          <meter min={0} max={100} value={m.level} aria-label={t`Input level`} />
          <label>
            {t`Sensitivity`}{' '}
            <select value={m.sensitivity} onChange={(e) => configure({ sensitivity: +e.target.value })}>
              {[t`Low`, t`Medium`, t`High`].map((v, i) => (
                <option key={i} value={i}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <button onClick={() => useMic.setState({ calibrate: !m.calibrate, result: '' })}>
            {m.calibrate ? t`Cancel tuning` : t`Tune with A4`} · {m.tuning} Hz
          </button>
          {m.result && <span role="status">{m.result}</span>}
          <button
            onClick={() => {
              configure({ tuning: 440 })
              useMic.setState({ calibrate: false, result: '' })
            }}
          >{t`Reset A4 to 440 Hz`}</button>
          {m.enabled && (
            <label>
              <input
                type="checkbox"
                checked={m.headphones}
                onChange={(e) => {
                  endHold(false)
                  useMic.setState({ headphones: e.target.checked })
                  startWaiting()
                }}
              />
              {t`Allow accompaniment with headphones`}
            </label>
          )}
          <small>{t`Local cue detection only. No audio is saved. Wrong notes and accuracy cannot be measured.`}</small>
        </>
      )}
    </div>
  )
}
export function MicrophoneSession() {
  const preview = useMic((m) => m.preview)
  const enabled = useMic((m) => m.enabled)
  const status = useMic((m) => m.status)
  const holding = useWaiting((w) => w.holding)
  const song = useStore((s) => s.midi)
  useEffect(() => {
    let live = true
    const initial = useMic.getState()
    void window.electronAPI
      .getPrefs([prefs])
      .then((v) => {
        const m = v[prefs]
        if (
          live &&
          initial === useMic.getState() &&
          [0, 1, 2].includes(m?.sensitivity) &&
          m.tuning >= 420 &&
          m.tuning <= 460
        )
          useMic.setState({ sensitivity: m.sensitivity, tuning: m.tuning })
      })
      .catch(console.error)
    const off = useMic.subscribe((m, b) => {
      if (m.enabled !== b.enabled && usePractice.getState().active) rebuildListening(true)
    })
    const leave = () => {
      if (useMic.getState().enabled) {
        endHold(false)
        stop()
      } else if (useMic.getState().preview) stop()
    }
    const offSong = useStore.subscribe((s, b) => {
      if (s.midi !== b.midi || (useMic.getState().preview && s.playbackState === 'playing')) leave()
    })
    const visibility = () => {
      if (document.hidden) leave()
    }
    const practice = usePractice.subscribe(() => {
      if (!usePractice.getState().active || (useMic.getState().enabled && !waitingOn())) leave()
    })
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('praxiano-background', leave)
    return () => {
      live = false
      offSong()
      off()
      practice()
      leave()
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('praxiano-background', leave)
    }
  }, [])
  useEffect(() => {
    if (preview && holding) {
      stop()
      return
    }
    if ((!preview && (!enabled || !holding || !song || !waitingOn())) || document.hidden) return
    useMic.setState({ status: t`Starting microphone…`, level: 0 })
    let live = true,
      frame = 0,
      lastMeter = 0
    let stream: MediaStream | undefined, ctx: AudioContext | undefined
    async function begin() {
      ctx = new AudioContext()
      await ctx.resume()
      if (!live) return
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { autoGainControl: false, echoCancellation: false, noiseSuppression: false },
        video: false,
      })
      if (!live) {
        stream.getTracks().forEach((tr) => tr.stop())
        return
      }
      stream.getAudioTracks()[0].onended = () => {
        if (live) stop(t`Microphone disconnected. Select it again to retry.`)
      }
      const fft = ctx.createAnalyser()
      fft.fftSize = 8192
      fft.smoothingTimeConstant = 0
      ctx.createMediaStreamSource(stream).connect(fft)
      const detector = new AttackDetector(ctx.sampleRate / fft.fftSize)
      const bins = new Float32Array(fft.frequencyBinCount)
      const start = performance.now()
      const samples: number[] = []
      const previewKeys = new Set(Array.from({ length: 88 }, (_, i) => i + 21))
      let lastPitch = '',
        pitchUntil = 0
      let until = start + 1200,
        deadline = 0
      function read(now: number) {
        if (!live || (!useMic.getState().enabled && !useMic.getState().preview)) return
        frame = requestAnimationFrame(read)
        const wait = useWaiting.getState(),
          matcher = currentMatcher()
        if (!preview && (!wait.holding || !matcher || !waitingOn())) return
        fft.getFloatFrequencyData(bins)
        const m = useMic.getState()
        const quiet = now < start + 1200
        if (now - lastMeter > 120) {
          let peak = -100
          for (const v of bins) peak = Math.max(peak, v)
          useMic.setState({
            level: Math.min(100, Math.max(0, 100 + peak)),
            status: quiet
              ? t`Measuring room noise. Keep quiet.`
              : m.calibrate
                ? t`Play and hold A3, A4 or A5.`
                : preview
                  ? now < pitchUntil
                    ? lastPitch
                    : t`Preview only · no scoring`
                  : t`Microphone listening · Wait`,
          })
          lastMeter = now
        }
        if (m.calibrate && !quiet) {
          // Pianooo micInput.ts calibration window (HOAI-droid, GPL-3.0).
          if (!deadline) deadline = now + 5000
          const hz = detector.tune(bins)
          if (hz) samples.push(hz)
          if (samples.length >= 16 || now >= deadline) {
            let result = t`No clear A heard. Try again a little louder.`
            if (samples.length >= 8) {
              samples.sort((a, b) => a - b)
              const tuning = samples[samples.length >> 1]
              if (samples.filter((n) => Math.abs(n - tuning) < 3).length >= 8) {
                configure({ tuning })
                const cents = Math.round(1200 * Math.log2(tuning / 440))
                result = t`Tuned to ${tuning} Hz (${cents} cents from standard pitch).`
              }
            }
            useMic.setState({ calibrate: false, result })
          }
          until = now + 350
        } else {
          samples.length = 0
          deadline = 0
        }
        if (preview) {
          // Run the same attack detector, but never submit preview notes to Wait.
          const hits = detector.frame(bins, now, previewKeys, m.tuning, m.sensitivity, quiet)
          if (!m.calibrate && hits.length) {
            const key = hits[0]
            const name = getNoteName(key, 'english') + (Math.floor(key / 12) - 1)
            lastPitch = t`Detected ${name} · preview only`
            pitchUntil = now + 850
          }
          return
        }
        if (!matcher) return
        const pitches = new Set(
          wait.step.filter((i) => !matcher.isDone(i)).map((i) => matcher.expected[i].midi),
        )
        for (const note of detector.frame(bins, now, pitches, m.tuning, m.sensitivity, quiet)) {
          if (now >= until && useWaiting.getState() === wait && currentMatcher() === matcher)
            microphoneStrike(note)
        }
      }
      frame = requestAnimationFrame(read)
    }
    void begin().catch(() => {
      if (live) stop(t`Microphone unavailable. Check permission and retry.`)
    })
    return () => {
      live = false
      cancelAnimationFrame(frame)
      stream?.getTracks().forEach((tr) => tr.stop())
      void ctx?.close().catch(() => {})
    }
  }, [enabled, holding, song, preview])
  return enabled && holding ? (
    <button
      onClick={() => stop()}
      style={{
        position: 'absolute',
        zIndex: 50,
        top: 6,
        left: 8,
        fontSize: 11,
        background: '#312017',
        color: '#ffd19d',
        borderRadius: 6,
        padding: 5,
      }}
    >
      {status} ×
    </button>
  ) : null
}
