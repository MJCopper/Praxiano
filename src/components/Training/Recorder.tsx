import { splitPasses, render, type Event, type Layer } from '../../practice/layers'
import { layerBank, type LayerBank } from '../../audio/layerBank'
import { useEffect, useRef, useState } from 'react'
import { Midi } from '@tonejs/midi'
import { playPracticeAccompaniment } from '../../hooks/useAudioEngine'
import { onPlayedKey } from '../../piano/noteLifecycle'
import { onPlayedControl } from '../../hooks/useMidiInput'
import { metronomeContext, scheduleMetronomeClick } from '../../hooks/useMetronome'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'

// Preview notes on the accompaniment channel so they cannot enter the new take.
function playLayers(layers: Layer[], banks: Map<string, LayerBank>, midi: Midi, origin: number, end: () => void) {
  const events = midi.tracks
    .flatMap((track) => {
      const layer = layers[Number(track.name.split(' ')[1]) - 1]
      const bank = banks.get(layer?.bank ?? '')
      const pedal = track.controlChanges[64] ?? []
      const next = new Map<number, number>()
      return [...track.notes].reverse().flatMap((note) => {
        let at = note.time + note.duration
        let lo = 0,
          hi = pedal.length
        while (lo < hi) {
          const mid = (lo + hi) >>> 1
          if (pedal[mid].time <= at) lo = mid + 1
          else hi = mid
        }
        if (lo && pedal[lo - 1].value >= 0.5) {
          while (lo < pedal.length && pedal[lo].value >= 0.5) lo++
          at = Math.min(pedal[lo]?.time ?? at, next.get(note.midi) ?? Infinity)
        }
        next.set(note.midi, note.time)
        return [
          { bank, program: layer?.program ?? 0, note, at: note.time, on: true },
          { bank, program: 0, note, at: Math.max(note.time + 0.001, at), on: false },
        ]
      })
    })
    .sort((a, b) => a.at - b.at || Number(a.on) - Number(b.on))
  const voices = new Map<(typeof events)[number]['note'], () => void>()
  let cursor = 0
  let timer = 0
  function tick() {
    const now = (performance.now() - origin) / 1000
    while (cursor < events.length && events[cursor].at <= now) {
      const { note, on, bank, program } = events[cursor++]
      if (on)
        voices.set(
          note,
          bank?.play(note.midi, Math.round(note.velocity * 127), program) ??
            playPracticeAccompaniment(note.midi, Math.round(note.velocity * 127)),
        )
      else {
        voices.get(note)?.()
        voices.delete(note)
      }
    }
    if (cursor === events.length) {
      end()
      return
    }
    timer = window.setTimeout(tick, Math.max(1, (events[cursor].at - now) * 1000))
  }
  timer = window.setTimeout(tick, 0)
  return () => {
    clearTimeout(timer)
    voices.forEach((release) => release())
    voices.clear()
  }
}

const storage = 'recorder.draft.v1'
export function Recorder() {
  const [layers, setLayers] = useState<Layer[]>([])
  const banks = useRef(new Map<string, LayerBank>())
  const alive = useRef(true)
  const [loading, load] = useState(false)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      for (const b of banks.current.values()) b.close()
      banks.current.clear()
    }
  }, [])
  const [ready, setReady] = useState(false)
  const [recording, setRecording] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [overdub, setOverdub] = useState(true)
  const [loop, setLoop] = useState(false)
  const [undo, setUndo] = useState<Layer[][]>([])
  const [bars, setBars] = useState(0)
  const preview = useRef<(() => void) | null>(null)
  const [bpm, setBpm] = useState(100)
  const [division, setDivision] = useState(0)
  const [count, setCount] = useState(true)
  const [time, setTime] = useState(0)
  const [message, setMessage] = useState('')
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => {
    let live = true
    void window.electronAPI
      .getPrefs([storage])
      .then((values) => {
        if (!live) return
        if (values[storage]) {
          const draft = JSON.parse(values[storage])
          setLayers(draft.layers)
          setBpm(draft.bpm)
        }
        setReady(true)
      })
      .catch(() => setMessage(t`Could not load the recording draft.`))
    return () => {
      live = false
      stop.current?.()
      preview.current?.()
    }
  }, [])
  useEffect(() => {
    const used = new Set(layers.map((l) => l.bank))
    for (const [id, bank] of banks.current)
      if (!used.has(id)) {
        bank.close()
        banks.current.delete(id)
      }
  }, [layers])
  function persist(next: Layer[]) {
    void window.electronAPI
      .setPrefs({ [storage]: JSON.stringify({ bpm, layers: next }) })
      .catch(() => setMessage(t`Recording draft could not be saved.`))
  }
  function commit(next: Layer[]) {
    setUndo((history) => [...history.slice(-19), layers])
    setLayers(next)
    persist(next)
  }
  function start() {
    if (stop.current) return
    const beat = 60 / bpm
    const clicks: OscillatorNode[] = []
    let origin = performance.now()
    if (count) {
      const ctx = metronomeContext()
      const first = ctx.currentTime + 0.15
      for (let i = 0; i < 4; i++) clicks.push(scheduleMetronomeClick(first + beat * i, !i))
      origin += (beat * 4 + 0.15 + (ctx.outputLatency || ctx.baseLatency || 0)) * 1000
    }
    const events: Event[] = []
    const period = bars ? bars * 4 * beat : Infinity
    const repeat = loop && !!bars
    const limit = repeat ? Infinity : period
    const accompaniment = overdub && layers.length ? render(layers, bpm, division) : null
    let backing = accompaniment ? playLayers(layers, banks.current, accompaniment, origin, () => {}) : null
    let pass = 0
    const elapsed = () => Math.max(0, (performance.now() - origin) / 1000)
    const offKeys = onPlayedKey((k) => {
      if (k.at >= origin && k.at < origin + limit * 1000)
        events.push({
          device: k.device,
          time: (k.at - origin) / 1000,
          kind: k.on ? 'on' : 'off',
          number: k.note,
          value: k.vel,
        })
    })
    const offControls = onPlayedControl((device, number, value) => {
      if (performance.now() >= origin && elapsed() < limit)
        events.push({ device, time: elapsed(), kind: 'cc', number, value })
    })
    setMessage('')
    setRecording(true)
    setTime((performance.now() - origin) / 1000)
    const clock = window.setInterval(() => {
      setTime((performance.now() - origin) / 1000)
      if (repeat && elapsed() >= (pass + 1) * period) {
        pass = Math.floor(elapsed() / period)
        backing?.()
        if (accompaniment)
          backing = playLayers(layers, banks.current, accompaniment, origin + pass * period * 1000, () => {})
      }
      if (elapsed() >= limit) stop.current?.()
    }, 20)
    const snapshot = () => [...layers, ...splitPasses(events, Math.min(limit, elapsed()), period)]
    let saved = 0
    const backup = window.setInterval(() => {
      if (events.length !== saved) {
        saved = events.length
        persist(snapshot())
      }
    }, 5000)
    stop.current = () => {
      stop.current = null
      clearInterval(clock)
      clearInterval(backup)
      offKeys()
      offControls()
      backing?.()
      clicks.forEach((click) => click.stop())
      setRecording(false)
      if (events.length) {
        commit(snapshot())
      }
    }
  }
  async function save() {
    try {
      const path = await window.electronAPI.saveExport(
        '',
        useStore.getState().libraryFolder,
        'Recording-' + Date.now() + '.mid',
        render(layers, bpm, division).toArray(),
      )
      setMessage(path)
    } catch {
      setMessage(t`Could not export MIDI.`)
    }
  }
  const beats = Math.max(
    4,
    ...layers.map((layer) => (layer.beat ?? 0) + (layer.duration * (layer.repeats ?? 1) * bpm) / 60),
  )
  return (
    <>
      {recording && <strong>{time < 0 ? t`Count in…` : t`Recording · ${time.toFixed(1)} s`}</strong>}
      <small>{t`Each pass creates a separate layer. Move layers by beats, mute or duplicate them before exporting.`}</small>
      <div className="training-row">
        <label>
          BPM{' '}
          <select
            disabled={loading || recording || !!layers.length}
            value={bpm}
            onChange={(e) => setBpm(+e.target.value)}
          >
            {[60, 70, 80, 90, 100, 110, 120, 140, 160].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" disabled={recording} checked={count} onChange={() => setCount(!count)} />
          {t`Count in`}
        </label>
        <select aria-label={t`Quantise on export`} value={division} onChange={(e) => setDivision(+e.target.value)}>
          <option value={0}>{t`Original timing`}</option>
          {[4, 8, 16, 32].map((n) => (
            <option key={n} value={n}>
              1/{n}
            </option>
          ))}
        </select>
      </div>
      <div className="training-row">
        <label>
          <input type="checkbox" checked={overdub} disabled={recording} onChange={() => setOverdub(!overdub)} />
          {t`Hear earlier takes`}
        </label>
        <select
          aria-label={t`Recording length`}
          value={bars}
          disabled={recording}
          onChange={(e) => setBars(+e.target.value)}
        >
          <option value={0}>{t`Open length`}</option>
          {[1, 2, 4, 8, 16].map((n) => (
            <option value={n} key={n}>
              {t`${n} bars`} · 4/4
            </option>
          ))}
        </select>
        {!!bars && (
          <label>
            <input type="checkbox" checked={loop} disabled={recording} onChange={() => setLoop(!loop)} />
            {t`Record repeating passes`}
          </label>
        )}
        <button
          disabled={loading || recording || !layers.some((layer) => !layer.muted)}
          onClick={() => {
            if (previewing) {
              preview.current?.()
              setPreviewing(false)
              return
            }
            setPreviewing(true)
            preview.current = playLayers(
              layers,
              banks.current,
              render(layers, bpm, division),
              performance.now(),
              () => setPreviewing(false),
            )
          }}
        >
          {previewing ? t`Stop preview` : t`Preview notes`}
        </button>
        <button
          data-primary
          disabled={loading || !ready || previewing}
          onClick={() => (recording ? stop.current?.() : start())}
        >
          {recording ? t`Stop` : t`Record`}
        </button>
        <button
          disabled={loading || recording || previewing || !undo.length}
          onClick={() => {
            const previous = undo.at(-1)
            if (!previous) return
            setUndo(undo.slice(0, -1))
            setLayers(previous)
            persist(previous)
          }}
        >{t`Undo`}</button>
        <button
          disabled={loading || recording || !layers.some((layer) => !layer.muted)}
          onClick={save}
        >{t`Export MIDI`}</button>
      </div>
      {layers.map((layer, i) => {
        const beat = layer.beat ?? 0
        const edit = (changes: Partial<Layer>) =>
          commit(layers.map((value, index) => (index === i ? { ...value, ...changes } : value)))
        return (
          <fieldset
            disabled={loading || recording || previewing}
            key={i}
            style={{ width: '92%', border: '1px solid var(--border)' }}
          >
            <legend>{t`Take ${i + 1} · ${layer.duration.toFixed(1)} s · ${layer.events.filter((e) => e.kind === 'on').length} notes`}</legend>
            <div style={{ background: 'var(--bg-tile)', height: 12 }}>
              <div
                style={{
                  height: '100%',
                  marginLeft: (beat / beats) * 100 + '%',
                  width: ((layer.duration * (layer.repeats ?? 1) * bpm) / 60 / beats) * 100 + '%',
                  background: layer.muted ? 'var(--text-muted)' : 'var(--text-amber)',
                }}
              />
            </div>
            <div className="training-row">
              <label>
                {t`Passes`}{' '}
                <input
                  type="number"
                  min="1"
                  max="16"
                  value={layer.repeats ?? 1}
                  onChange={(e) => edit({ repeats: Math.max(1, Math.min(16, Math.floor(+e.target.value))) })}
                />
              </label>
              <label>
                {t`Velocity`}{' '}
                <input
                  type="range"
                  min=".05"
                  max="1"
                  step=".05"
                  value={layer.volume ?? 1}
                  onChange={(e) => edit({ volume: +e.target.value })}
                />
              </label>
              <button aria-pressed={!!layer.solo} onClick={() => edit({ solo: !layer.solo })}>{t`Solo`}</button>
              <label>
                {t`Program`}{' '}
                <input
                  type="number"
                  min="0"
                  max="127"
                  value={layer.program ?? 0}
                  onChange={(e) => edit({ program: Math.max(0, Math.min(127, Math.floor(+e.target.value))) })}
                />
              </label>
              <label>
                {t`Preview SoundFont · relink after reopening`}{' '}
                <input
                  type="file"
                  accept=".sf2"
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    e.target.value = ''
                    load(true)
                    try {
                      const id = file.name + ' · ' + file.size + ' · ' + file.lastModified
                      if (!banks.current.has(id)) {
                        const bank = await layerBank(file)
                        if (!alive.current) {
                          bank.close()
                          return
                        }
                        banks.current.set(id, bank)
                      }
                      edit({ bank: id })
                    } catch {
                      setMessage(t`Could not load SoundFont.`)
                    } finally {
                      load(false)
                    }
                  }}
                />
              </label>
              {layer.bank && (
                <button onClick={() => edit({ bank: undefined })}>
                  {banks.current.has(layer.bank) ? '' : '⚠ '}
                  {layer.bank} ×
                </button>
              )}
              <button disabled={!beat} onClick={() => edit({ beat: beat - 1 })}>
                −1
              </button>
              <span>{t`Beat ${beat + 1}`}</span>
              <button onClick={() => edit({ beat: beat + 1 })}>+1</button>
              <button aria-pressed={!!layer.muted} onClick={() => edit({ muted: !layer.muted })}>{t`Mute`}</button>
              <button
                onClick={() =>
                  commit([
                    ...layers,
                    { ...layer, beat: beat + Math.ceil((layer.duration * (layer.repeats ?? 1) * bpm) / 60) },
                  ])
                }
              >{t`Duplicate`}</button>
              <button onClick={() => commit(layers.filter((_, index) => index !== i))}>{t`Remove`}</button>
            </div>
          </fieldset>
        )
      })}
      <span role="status" style={{ overflowWrap: 'anywhere' }}>
        {message}
      </span>
    </>
  )
}
