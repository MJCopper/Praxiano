import { usePianoMode, usePianoToolbar, usePianoTransport } from '../../piano/usePianoTransport'
import { useSongScrub } from '../../piano/useSongScrub'
import { TapTempoPad } from './TapTempoPad'
import { TempoWarning } from './TempoWarning'
import { tempoRatio } from '../../piano/mode'
import { PlayerActions } from '../Workspace/PlayerActions'
import { ToolbarLabel } from './ToolbarLabel'
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Square, SlidersVertical, ChevronUp, ChevronDown, WandSparkles, UserRoundStar } from 'lucide-react'
import { useStore } from '../../store'
import { PianoEngine } from '../../piano/PianoEngine'
import { formatTime, playbackEventAt } from '../../utils/midiParser'
import { formatKey, transposeDetectedKey } from '../../utils/keyDetection'
import { stepSpeed, stepDisplayedBpm, typedBpm, typedSpeed } from '../../utils/bpmStep'
import { t } from '../../utils/i18n'
import { levelName } from '../../practice/levelNames'
import Tooltip from '../Tooltip'
import { PracticeMixer, mixName } from '../Practice/PracticeMixer'
import PraxianoLogo from '../PraxianoLogo'
import VolumeKnob from '../VolumeKnob'
import { QueueButton } from './QueueButton'
import {
  PlaybackFiles, PlaybackTimeline, BarCounter, TransportGroup, TBtn, BpmValue, TempoDisplayMenu,
  ArrowBtn, LongPressArrow, ToolbarTimeSignature, ToolbarMetronome, ToolbarReset,
} from './TopBar'
import { AMBER, BarPop, Reserve, useCompact } from '../Practice/practiceBar'
import { useSession } from '../../practice/session'
import { useSessionOpen, toggleSession } from '../Practice/SessionPanel'
import { tickPath } from '../../practice/songTicks'
import { songTitle, versionWords } from '../../utils/songTitle'
import LoopBars from '../Practice/LoopBars'
import {
  speedPercent,
  fixHandsFromPractice, editLessonFromPractice, bandPreset, setTrialCard } from '../../practice/practiceMode'

// Desktop header and mobile settings share one set of transport controls.
const TITLE_H = 40          // the window's buttons' row
const ROW_H = 74


const bigValue: CSSProperties = { color: 'var(--text-active)', fontFamily: 'var(--font-mono)', fontSize: 20, fontWeight: 700, lineHeight: 1, whiteSpace: 'nowrap' }
/** The small "70 % of the song" / "92 BPM" note beside the tempo */
const songShare: CSSProperties = { fontFamily: 'var(--font-ui)', fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap', marginBottom: 2 }

function AdvancedToolbar({ openTracks, onCompact }: {
  openTracks?: () => void
  onCompact?: () => void
}) {
  const mobileControls = !!openTracks
  const mode = usePianoMode()
  const { practice, trial, lessonOpen, way, level, rampOn, limits, metronome } = usePianoToolbar()
  const queue = useStore(s => s.queueEnabled)
  const midi = useStore(s => s.midi)
  const fileName = midi?.fileName
  const tracks = useStore(s => practice ? s.tracks : null)
  const bpm = useStore(s => s.bpm)
  const originalBpm = useStore(s => s.originalBpm)
  // Speed up gradually counts in percent: the tempo shows as a speed while it's on
  const asPercent = useStore(s => s.tempoDisplay === 'percent') || rampOn
  const detectedKey = useStore(s => s.detectedKey)
  const noteNaming = useStore(s => s.noteNaming)
  const accidentals = useStore(s => s.accidentals)
  const loopStart = useStore(s => s.loopStart)
  const loopEnd = useStore(s => s.loopEnd)
  const [open, setOpen] = useState<'' | 'tracks'>('')
  const [tempoMenu, setTempoMenu] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => {
    setOpen('')
    setTempoMenu(null)
  }, [practice, midi])
  const tracksBtn = useRef<HTMLButtonElement>(null)

  const preset = tracks ? bandPreset(tracks) : null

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
  const levelRule = !practice ? t`Double-click to type a tempo. Right-click to switch between BPM and percent.`
    : way === 'wait'
    ? t`Wait for me always plays at the song's own tempo: the waiting takes care of your pace.`
    : way === 'perform' && level === 3 ? t`${levelName(3)} plays at the song's own tempo.`
    : way === 'perform' && level === 2 ? t`${levelName(2)}: at most 20 % slower than the song.`
    : t`Any tempo you like. Right-click to show it in BPM or as a speed in percent.`

  const transpose = detectedKey?.transpose ?? 0
  const displayKey = detectedKey ? formatKey(detectedKey, noteNaming, accidentals) : '—'
  const keyNames = useMemo(() => ['—', ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].flatMap(semitone => [false, true].map(isMinor => formatKey({ semitone, isMinor, transpose: 0 }, noteNaming, accidentals)))], [noteNaming, accidentals])
  const metronomeUnavailable = metronome ? undefined : way === 'wait'
    ? t`No metronome in Wait for me: the song waits for you, so there is no beat to keep.`
    : t`No metronome at this level.`

  const hasLoop = loopStart !== null && loopEnd !== null && loopEnd > loopStart
  const signature = useStore(s => playbackEventAt(
    (s.midi as { _timeSigMap?: { num: number; den: number; time: number }[] } | null)?._timeSigMap, s.currentTime,
  ))
  const timeSig = signature ?? { num: midi?.timeSignatureNumerator ?? 4, den: midi?.timeSignatureDenominator ?? 4 }

  const [leftRef, compact] = useCompact([midi, practice, preset, asPercent], 3)

  return (
    <div data-advanced-toolbar={mode.name} data-mobile-practice-controls={mobileControls || undefined} className="app-drag-region" style={{ flexShrink: 0, position: 'relative', zIndex: 20, background: 'var(--bg-deep)', borderBottom: '1px solid var(--state-hover-bg)' }}>
      {/* ── The top line, beside the window's own buttons ── */}
      <div data-practice-title style={{ height: TITLE_H, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {onCompact && <button className="pf-compact app-no-drag" onClick={onCompact}>{t`Compact toolbar`}</button>}
        <span style={{ color: AMBER }}><ToolbarLabel>{practice ? t`Practice mode` : midi ? t`Play` : t`Free play`}</ToolbarLabel></span>
      </div>

      <div data-practice-tools-row className="practice-toolbar" style={{ minHeight: ROW_H }}>
        <div ref={leftRef} data-practice-tools-left className="topbar-scroll practice-toolbar-left" style={{ gap: compact > 1 ? 6 : 10 }}>
          {practice ? <>
          <PraxianoLogo scale={compact > 1 ? 1 : 1.2} />
          <div className="app-no-drag"><QueueButton /></div>

          <Tooltip title={t`What you hear`} description={t`The piano alone, Focus (the bass and drums too), or the whole band. Click to choose, or mute any track.`} placement="bottom" disabled={open === 'tracks'}>
            <button ref={tracksBtn} data-tour="practice-band" className="toolbar-icon-action app-no-drag"
              onClick={() => setOpen(o => (o === 'tracks' ? '' : 'tracks'))} aria-label={t`What you hear`} aria-expanded={open === 'tracks'}>
              <SlidersVertical size={20} strokeWidth={1.5} />
              <ToolbarLabel>{mixName(preset)}</ToolbarLabel>
            </button>
          </Tooltip>
          {open === 'tracks' && (
            <BarPop anchor={tracksBtn.current} width={340} onClose={() => setOpen('')} label={t`What you hear`}>
              <PracticeMixer />
            </BarPop>
          )}

          </> : !mobileControls && <PlaybackFiles />}
          <div data-tour={practice ? 'practice-key' : 'key'} className="app-no-drag" style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <Tooltip title={t`Key: `} titleValue={`${displayKey}${transpose !== 0 ? t` (semitones: ${transpose > 0 ? '+' : ''}${transpose})` : ''}`}
              description={t`The song's key. The arrows move it up or down a semitone.`} placement="bottom">
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <ToolbarLabel>{t`KEY`}</ToolbarLabel>
                <Reserve options={keyNames.map((k, i) => <span key={i} style={bigValue}>{k}</span>)}>
                  <span style={{ ...bigValue, color: transpose ? AMBER : 'var(--text-active)' }}>{displayKey}</span>
                </Reserve>
              </span>
            </Tooltip>
            <div className="toolbar-step-group">
              <ArrowBtn title={t`Transpose up`} disabled={!detectedKey || transpose >= 12}
                onClick={() => detectedKey && useStore.setState({ detectedKey: transposeDetectedKey(detectedKey, 1) })}><ChevronUp size={10} /></ArrowBtn>
              <ArrowBtn title={t`Transpose down`} disabled={!detectedKey || transpose <= -12}
                onClick={() => detectedKey && useStore.setState({ detectedKey: transposeDetectedKey(detectedKey, -1) })}><ChevronDown size={10} /></ArrowBtn>
            </div>
            <ToolbarReset shown={transpose !== 0} title={t`Back to the song's own key`}
              onClick={() => detectedKey && useStore.setState({ detectedKey: { ...detectedKey, transpose: 0 } })} />
            {!practice && !mobileControls && <TempoWarning anchor="key" />}
          </div>

          <div data-tour={practice ? 'practice-tempo' : 'tempo'} className="app-no-drag" style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <Tooltip title={compact && pct !== 100 ? t`Tempo: ${liveBpm} BPM, ${pct} % of the song` : asPercent ? t`Speed: ${pct} %` : t`Tempo: ${liveBpm} BPM`} description={levelRule} placement="bottom" disabled={!!tempoMenu}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}
                onContextMenu={e => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setTempoMenu({ x: r.left, y: r.bottom + 6 }) }}>
                <div style={{ display: 'grid', gap: 1, color: 'var(--text-muted)' }}>
                  <ToolbarLabel>{asPercent ? t`SPEED %` : t`BPM`}</ToolbarLabel>
                  <ToolbarLabel>{t`TEMPO`}</ToolbarLabel>
                </div>
                  <BpmValue shown={midi ? String(asPercent ? pct : liveBpm) : '—'} label={asPercent ? t`Speed in percent` : t`Tempo in BPM`}
                    changed={!!midi && bpm !== originalBpm} disabled={!midi || fixedTempo} editOnClick={mobileControls}
                    onType={text => {
                      const s = useStore.getState()
                      const next = asPercent ? typedSpeed(text, s.originalBpm) : typedBpm(text, s.originalBpm, fileBpm)
                      if (next !== null) setBpmWithin(next)
                    }} />
              </span>
            </Tooltip>
            <div className="toolbar-step-group">
              <LongPressArrow title={asPercent ? t`Speed +1 %` : t`BPM +1`}
                disabled={!midi || fixedTempo || pct >= lim.max} onStep={() => stepTempo(1)}><ChevronUp size={10} /></LongPressArrow>
              <LongPressArrow title={asPercent ? t`Speed -1 %` : t`BPM -1`}
                disabled={!midi || fixedTempo || pct <= lim.min} onStep={() => stepTempo(-1)}><ChevronDown size={10} /></LongPressArrow>
            </div>
            <ToolbarReset shown={!!midi && !fixedTempo && bpm !== originalBpm} title={t`Back to the song's own tempo`} onClick={() => practice ? PianoEngine.setSpeed(100) : useStore.getState().resetBpm()} />
            {!practice && !mobileControls && <TapTempoPad />}
            {/* the other way of saying it, once you've changed it: "70 % of the song" (5. 12. review).
                Last in the row, its room always kept, so changing the tempo moves nothing;
                in a narrow window it's in the tempo's tooltip instead */}
            {practice && !compact && (
              <span style={{ visibility: pct !== 100 ? 'visible' : 'hidden', display: 'flex' }}>
                <Reserve options={[t`${liveBpm} BPM`, t`${100} % of the song`].map((x, i) => <span key={i} style={songShare}>{x}</span>)}>
                  <span style={songShare}>{asPercent ? t`${liveBpm} BPM` : t`${pct} % of the song`}</span>
                </Reserve>
              </span>
            )}
            {tempoMenu && <TempoDisplayMenu x={tempoMenu.x} y={tempoMenu.y} onClose={() => setTempoMenu(null)} />}
          </div>
          {!practice && queue && !mobileControls && <div className="app-no-drag"><QueueButton /></div>}
        </div>

        <div data-practice-tools-center className="practice-toolbar-center app-no-drag">
          <div className="practice-toolbar-song-row">
          <span className="practice-toolbar-song" title={fileName}>
            {fileName ? songTitle(fileName) : t`No file open`}
            {midi && versionWords(fileName ?? '', midi?._arranged) && <span style={{ color: 'var(--text-dim)' }}> · {versionWords(fileName ?? '', midi?._arranged)}</span>}
            {trial && (
              <Tooltip title={t`Not a lesson`} description={t`This song isn't a lesson yet. Click to see why, and what makes it one.`} placement="bottom">
                <button data-tour="practice-trial" className="app-no-drag" onClick={() => setTrialCard(true)} style={{
                  marginLeft: 10, padding: 0, border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'var(--font-ui)',
                  fontSize: 10, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: AMBER,
                }}>{t`Not a lesson`}</button>
              </Tooltip>
            )}
          </span>
          {practice && !mobileControls && <span className="practice-toolbar-time">
              <span style={{ color: 'var(--text-active)' }}><ElapsedTime /></span> / {formatTime(midi?.duration ?? 0)}
            </span>}
          </div>
          <TransportGroup openTracks={openTracks}
            practiceBefore={<PracticeStop />}
            practiceAfter={<PracticeActions />}
          />
          {!practice && !mobileControls && <PlaybackTimeline />}
        </div>

        <div data-practice-tools-right className="practice-toolbar-right app-no-drag">
          <div className="topbar-scroll practice-toolbar-right-scroll">
            <VolumeKnob />
            {!practice && !mobileControls && <BarCounter />}
            <ToolbarTimeSignature signature={midi ? timeSig : undefined} />
            <ToolbarMetronome unavailable={metronomeUnavailable} />
            {!mobileControls && <>
              {practice && <TBtn tour="practice-fix" label={t`Editor`} title={t`Note & Lesson editor`} disabled={!midi}
                description={lessonOpen ? t`Fix notes and hands at the bars you were playing, or change the lesson's tempo and key. Save the lesson and you're back here.`
                  : t`Fix notes and hands at the bars you were playing. You're back here when you close it.`}
                onClick={() => (lessonOpen ? editLessonFromPractice() : fixHandsFromPractice())}>
                <WandSparkles size={20} strokeWidth={1.5} />
              </TBtn>}
              <PlayerActions compact />
            </>}
          </div>
        </div>
      </div>

      {practice && !mobileControls && <SongTicks hasLoop={hasLoop} />}
    </div>
  )
}

function PracticeStop() {
  const { usable } = usePianoTransport()
  return <TBtn label={t`Stop`} onClick={PianoEngine.stopPlayback} disabled={!usable} title={t`Stop`}
    description={t`Ends the run, goes back to the start and shows how it went.`}>
    <Square size={14} fill="currentColor" strokeWidth={0} />
  </TBtn>
}

function PracticeActions() {
  const { usable: songReady } = usePianoTransport()
  const card = useSession(s => s.card)
  const cardNew = useSession(s => s.cardNew)
  const logOpen = useSessionOpen()
  // dimmed only while the song has nothing in its log yet (never played)
  const hasLog = useSession(s => s.hasLog)
  return <>
    <LoopBars disabled={!songReady} />
    <TBtn tour="practice-session" label={t`Session`} onClick={toggleSession} disabled={!songReady} active={logOpen} pressed={logOpen}
      title={t`Session`} description={card || hasLog ? t`How it went, what to do next, a review note by note, and your progress.` : t`Open the progress for this song.`}>
      <UserRoundStar size={16} strokeWidth={1.5} className={cardNew ? 'praxiano-soft-pulse' : undefined} />
    </TBtn>
  </>
}

// ── The song as a line of ticks: one every half second (fewer when the song
// is long for the width, so they never crowd), every tenth taller. Not played
// yet: white; played: amber. Each tick sits on a whole pixel, worked out from
// the bar's real width, so the tall ones never drift into the short ones (a
// repeating background sized in % rounded each pattern on its own and did).
// Click or drag anywhere on it to move through the song. ────────────────────
function ElapsedTime() {
  return <>{formatTime(useStore(s => Math.floor(s.currentTime)))}</>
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
      <div ref={ref} data-tour="practice-ticks" className="app-no-drag" role="slider" aria-label={t`Song position`} aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.min(Math.round(dur), Math.round(currentTime))} tabIndex={dur ? 0 : -1}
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

export default memo(AdvancedToolbar)
