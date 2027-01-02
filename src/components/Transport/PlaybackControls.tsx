import { NoteSteps } from '../Keyboard/KeyboardControls'
import { usePianoToolbar, usePianoTransport } from '../../piano/usePianoTransport'
import { useSongScrub } from '../../piano/useSongScrub'
import { TapTempoPad } from './TapTempoPad'
import { tempoRatio } from '../../piano/mode'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../../store'
import { PianoEngine } from '../../piano/PianoEngine'
import { formatTime, playbackEventAt } from '../../utils/midiParser'
import { formatKey, transposeDetectedKey } from '../../utils/keyDetection'
import { stepSpeed, stepDisplayedBpm, typedBpm, typedSpeed } from '../../utils/bpmStep'
import { t } from '../../utils/i18n'
import { PlaybackTimeline, BarCounter, BpmValue, ToolbarTimeSignature, ToolbarMetronome, LoopButton } from './TopBar'
import { tickPath } from '../../practice/songTicks'
import LoopBars from '../Practice/LoopBars'
import { speedPercent } from '../../practice/practiceMode'
import { usePlayback } from '../../hooks/usePlayback'
import { useCurrentTempoTrust } from '../../hooks/useTempoTrustScan'
import { PracticeChords } from '../Practice/PracticeChords'
import { isAndroidApp } from '../../platform/android/runtime'
import { cancelTap } from '../../utils/tapTempoSession'
import Tooltip from '../Tooltip'
import './playbackControls.css'

export function MasterVolume() {
  const volume = useStore(s => s.masterVolume)
  const setVolume = useStore(s => s.setMasterVolume)
  return (
    <label>{t`Volume`}
      <input type="range" min="0" max="1" step=".01" value={volume}
        onChange={e => setVolume(e.target.valueAsNumber)} />
      {Math.round(volume * 100)}%
    </label>
  )
}

export default function PlaybackControls({ close }: { close: () => void }) {
  const { mode, midi, usable, running, canToggle } = usePianoTransport()
  const { practice, rampOn, limits, metronome } = usePianoToolbar()
  const { restart, seekFromControl, nudgePlayback } = usePlayback()
  const store = useStore.getState()
  useCurrentTempoTrust()
  useEffect(() => () => {
    if (useStore.getState().tapSession) cancelTap()
  }, [])
  const bpm = useStore(s => s.bpm)
  const originalBpm = useStore(s => s.originalBpm)
  // Speed up gradually counts in percent: the tempo shows as a speed while it's on
  const asPercent = useStore(s => s.tempoDisplay === 'percent') || rampOn
  const detectedKey = useStore(s => s.detectedKey)
  const noteNaming = useStore(s => s.noteNaming)
  const accidentals = useStore(s => s.accidentals)
  const loopStart = useStore(s => s.loopStart)
  const loopEnd = useStore(s => s.loopEnd)
  // ── Tempo: where you are in the song (it may change along the way), at your speed
  const pct = speedPercent()
  const fileBpm = useStore(s => playbackEventAt(
    (s.midi as { _tempoMap?: { bpm: number; time: number }[] } | null)?._tempoMap, s.currentTime,
  )?.bpm ?? (s.originalBpm || s.bpm))
  const liveBpm = Math.round(fileBpm * tempoRatio(bpm, originalBpm))
  const lim = practice ? limits : { min: 0, max: Infinity }
  const fixedTempo = lim.min === lim.max
  const setBpmWithin = (next: number) => {
    if (!practice) return useStore.getState().setBpm(next)
    const o = useStore.getState().originalBpm
    useStore.getState().setBpm(Math.max(o * lim.min / 100, Math.min(o * lim.max / 100, next)))
  }
  const stepTempo = (dir: 1 | -1) => {
    const s = useStore.getState()
    if (asPercent) {
      if (practice) PianoEngine.setSpeed(speedPercent() + dir)
      else s.setBpm(stepSpeed(s.bpm, s.originalBpm, dir))
      return
    }
    setBpmWithin(stepDisplayedBpm(s.bpm, s.originalBpm, fileBpm, dir))
  }
  const transpose = detectedKey?.transpose ?? 0
  const displayKey = detectedKey ? formatKey(detectedKey, noteNaming, accidentals) : '—'
  const hasLoop = loopStart !== null && loopEnd !== null && loopEnd > loopStart
  const signature = useStore(s => playbackEventAt(
    (s.midi as { _timeSigMap?: { num: number; den: number; time: number }[] } | null)?._timeSigMap, s.currentTime,
  ))
  const timeSig = signature ?? { num: midi?.timeSignatureNumerator ?? 4, den: midi?.timeSignatureDenominator ?? 4 }

  const changeKey = (step: number) => {
    if (detectedKey) useStore.setState({ detectedKey: transposeDetectedKey(detectedKey, step) })
  }
  return <div className="player-playback" data-playback-controls={mode.name}>
    {midi && <>
      <div className="player-playback-row">
        <button disabled={!usable} onClick={restart}>{t`Start`}</button>
        {!practice && <button disabled={!usable} onClick={() => nudgePlayback(-5)}>−5 s</button>}
        <button disabled={!canToggle} onClick={PianoEngine.togglePlayback}>{running ? t`Pause` : t`Play`}</button>
        {practice ? <button disabled={!usable} onClick={() => { close(); PianoEngine.stopPlayback() }}>{t`Stop`}</button> : <>
          <button disabled={!usable} onClick={() => nudgePlayback(5)}>+5 s</button>
          <button disabled={!usable} onClick={() => seekFromControl(midi.duration, false)}>{t`End`}</button>
        </>}
      </div>
      {practice ? <SongTicks hasLoop={hasLoop} /> : <PlaybackTimeline />}
      <div className="player-playback-row">
        {practice ? <LoopBars /> : <LoopButton />}
        {!practice && <BarCounter />}
        <ToolbarTimeSignature signature={timeSig} />
      </div>
      <NoteSteps />
      {practice && <PracticeChords />}
      <div className="player-playback-row">
        <strong>{t`Key`} {displayKey}</strong>
        <button aria-label={t`Transpose down`} disabled={!detectedKey || transpose <= -12} onClick={() => changeKey(-1)}>−</button>
        <button aria-label={t`Transpose up`} disabled={!detectedKey || transpose >= 12} onClick={() => changeKey(1)}>+</button>
        <button disabled={!transpose} onClick={() => changeKey(-transpose)}>{t`Reset key`}</button>
      </div>
      <div className="player-playback-row" data-ui={practice ? 'practice-tempo' : 'tempo'}>
        <select aria-label={t`Tempo display`} disabled={rampOn} value={asPercent ? 'percent' : 'bpm'}
          onChange={e => store.setTempoDisplay(e.target.value === 'percent' ? 'percent' : 'bpm')}>
          <option value="bpm">BPM</option><option value="percent">%</option>
        </select>
        <button aria-label={t`Slower`} disabled={fixedTempo || pct <= lim.min} onClick={() => stepTempo(-1)}>−</button>
        <BpmValue shown={String(asPercent ? pct : liveBpm)} label={asPercent ? t`Speed in percent` : t`Tempo in BPM`}
          changed={bpm !== originalBpm} disabled={fixedTempo} editOnClick
          onType={text => {
            const next = asPercent ? typedSpeed(text, originalBpm) : typedBpm(text, originalBpm, fileBpm)
            if (next !== null) setBpmWithin(next)
          }} />
        <button aria-label={t`Faster`} disabled={fixedTempo || pct >= lim.max} onClick={() => stepTempo(1)}>+</button>
        <button disabled={fixedTempo || bpm === originalBpm} onClick={() => practice ? PianoEngine.setSpeed(100) : store.resetBpm()}>{t`Reset tempo`}</button>
        {!practice && !isAndroidApp && <TapTempoPad />}
      </div>
    </>}
    <div className="player-playback-row">
      <ToolbarMetronome unavailable={metronome ? undefined : t`Unavailable in this mode`} />
      <ClickOptions />
    </div>
    {midi && !practice && <PlaybackOptions />}
  </div>
}

function PlaybackOptions() {
  const precise = useStore(s => s.showPreciseScrubTime)
  const mode = useStore(s => s.tapTempoMode)
  const tapping = useStore(s => !!s.tapSession)
  return <div className="player-playback-row">
    <label><input type="checkbox" checked={precise}
      onChange={e => useStore.getState().setShowPreciseScrubTime(e.target.checked)} />{t`Show precise scrub time`}</label>
    {!isAndroidApp && <label>{t`Tap Tempo`}
      <select disabled={tapping} value={mode} onChange={e => useStore.getState().setTapTempoMode(e.target.value === 'beat' ? 'beat' : 'bar')}>
        <option value="beat">{t`Every beat`}</option>
        <option value="bar">{t`First beat of each bar`}</option>
      </select>
    </label>}
  </div>
}

function ClickOptions() {
  const count = useStore(s => s.countInEnabled)
  const bars = useStore(s => s.countInBars)
  const volume = useStore(s => s.metronomeVolume)
  const store = useStore.getState()
  return <details>
    <summary>{t`Metronome options`}</summary>
    <label>{t`Metronome volume`}<input type="range" min="0" max="1.5" step=".05" value={volume}
      onChange={e => store.setMetronomeVolume(e.target.valueAsNumber)} /></label>
    <div className="player-playback-row"><label><input type="checkbox" checked={count} onChange={e => store.setCountInEnabled(e.target.checked)} />{t`Count-in`}</label>
      <select disabled={!count} aria-label={t`Count-in bars`} value={bars} onChange={e => store.setCountInBars(Number(e.target.value))}>
        {[1,2,3,4].map(n => <option key={n}>{n}</option>)}
      </select>
    </div>
  </details>
}

function SongTicks({ hasLoop }: { hasLoop: boolean }) {
  const { midi, time: currentTime, start, move, finish, seekFromControl } = useSongScrub()
  const loopStart = useStore(s => s.loopStart)
  const loopEnd = useStore(s => s.loopEnd)
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  const clipId = useId()
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(Math.round(el.getBoundingClientRect().width)))
    ro.observe(el)
    setW(Math.round(el.getBoundingClientRect().width))
    return () => ro.disconnect()
  }, [])
  const dur = midi?.duration ?? 0
  const { d, unit } = useMemo(() => tickPath(dur, w), [dur, w])
  const H = 14
  const timeAt = (x: number) => {
    const r = ref.current!.getBoundingClientRect()
    return Math.max(0, Math.min(dur, ((x - r.left) / r.width) * dur))
  }
  const played = dur ? Math.min(1, currentTime / dur) : 0
  const tip = unit < 1
    ? t`One tick every half second, every tenth taller.\nClick or drag to move through the song.`
    : t`One tick every ${unit} seconds, every tenth taller.\nClick or drag to move through the song.`
  return (
    <Tooltip title={t`Timeline`} description={tip} placement="bottom" wrapperStyle={{ display: 'block' }}>
      <div ref={ref} className="app-no-drag" role="slider" aria-label={t`Song position`} aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.min(Math.round(dur), Math.round(currentTime))} tabIndex={dur ? 0 : -1}
        aria-valuetext={t`${formatTime(currentTime)} of ${formatTime(dur)}`}
        onKeyDown={e => {
          const time = useStore.getState().currentTime
          const positions: Record<string, number> = { ArrowLeft: time - 5, ArrowDown: time - 5, ArrowRight: time + 5, ArrowUp: time + 5, Home: 0, End: dur }
          if (!(e.key in positions)) return
          e.preventDefault()
          e.stopPropagation()
          seekFromControl(positions[e.key])
        }}
        onPointerDown={e => { if (dur) start(e, timeAt(e.clientX)) }}
        onPointerMove={e => { if (e.buttons) move(e, timeAt(e.clientX)) }}
        onPointerUp={e => finish(e, timeAt(e.clientX))}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        style={{ position: 'relative', height: dur ? H : 14, margin: '0 0 4px', cursor: dur ? 'pointer' : 'default', transition: 'height .3s', touchAction: 'none' }}>
        {dur > 0 && hasLoop && (
          <div style={{ position: 'absolute', top: 0, bottom: 0, left: `${(loopStart! / dur) * 100}%`, width: `${((loopEnd! - loopStart!) / dur) * 100}%`, background: 'var(--accent-amber-subtle)' }} />
        )}
        {dur > 0 && w > 0 && (
          <svg width={w} height="100%" viewBox={`0 0 ${w} 100`} preserveAspectRatio="none" aria-hidden
            style={{ position: 'absolute', inset: 0, display: 'block', overflow: 'visible' }}>
            <defs><clipPath id={clipId}><rect x={0} y={0} width={Math.round(played * w)} height={100} /></clipPath></defs>
            <path d={d} stroke="var(--text-active)" strokeWidth={1} vectorEffect="non-scaling-stroke" shapeRendering="crispEdges" fill="none" />
            <path d={d} stroke="var(--text-amber)" strokeWidth={1} vectorEffect="non-scaling-stroke" shapeRendering="crispEdges" fill="none" clipPath={`url(#${clipId})`} />
          </svg>
        )}
      </div>
    </Tooltip>
  )
}
