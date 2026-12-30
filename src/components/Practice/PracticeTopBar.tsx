import { PlayerActions } from '../Workspace/PlayerActions'
import { ToolbarLabel } from '../Transport/ToolbarLabel'
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Square, SlidersVertical, ChevronUp, ChevronDown, WandSparkles, UserRoundStar } from 'lucide-react'
import { useStore } from '../../store'
import { usePlayback } from '../../hooks/usePlayback'
import { formatTime, playbackEventAt } from '../../utils/midiParser'
import { formatKey, transposeDetectedKey } from '../../utils/keyDetection'
import { stepDisplayedBpm, typedBpm, typedSpeed } from '../../utils/bpmStep'
import { isCountingIn, cancelCountIn } from '../../utils/countInRunner'
import { t } from '../../utils/i18n'
import { useWaiting } from '../../practice/listen'
import { levelName } from '../../practice/levelNames'
import { endHold } from '../../practice/waiting'
import { reviewing } from '../../practice/reviewState'
import { togglePassage } from '../../practice/review'
import Tooltip from '../Tooltip'
import { PracticeMixer, mixName } from './PracticeMixer'
import PraxianoLogo from '../PraxianoLogo'
import VolumeKnob from '../VolumeKnob'
import { QueueButton } from '../Transport/QueueButton'
import { TransportGroup, TBtn, BpmValue, TempoDisplayMenu, ArrowBtn, LongPressArrow, ToolbarTimeSignature, ToolbarMetronome, ToolbarReset, useTitlebarOverlayInset } from '../Transport/TopBar'
import { AMBER, BarPop, Reserve, useCompact } from './practiceBar'
import { useSession, toggleCard } from '../../practice/session'
import { useSessionOpen, toggleSession } from './SessionPanel'
import { tickPath } from '../../practice/songTicks'
import { songTitle, versionWords } from '../../utils/songTitle'
import LoopBars from './LoopBars'
import {
  usePractice, tempoLimits, metronomeAllowed, speedPercent, setSpeedPercent,
  fixHandsFromPractice, editLessonFromPractice, bandPreset, setTrialCard } from '../../practice/practiceMode'

// The practice toolbar keeps its transport centered and uses the standard
// player controls alongside the practice-specific actions.
const TITLE_H = 40          // the window's buttons' row
const ROW_H = 74


const bigValue: CSSProperties = { color: 'var(--text-active)', fontFamily: 'var(--font-mono)', fontSize: 20, fontWeight: 700, lineHeight: 1, whiteSpace: 'nowrap' }
/** The small "70 % of the song" / "92 BPM" note beside the tempo */
const songShare: CSSProperties = { fontFamily: 'var(--font-ui)', fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap', marginBottom: 2 }

function PracticeTopBar({ mobileControls = false }: { mobileControls?: boolean } = {}) {
  const overlayInset = useTitlebarOverlayInset()
  const midi = useStore(s => s.midi)
  const fileName = useStore(s => s.midi?.fileName)
  const tracks = useStore(s => s.tracks)
  const playbackState = useStore(s => s.playbackState)
  const bpm = useStore(s => s.bpm)
  const originalBpm = useStore(s => s.originalBpm)
  // Speed up gradually counts in percent: the tempo shows as a speed while it's on
  const rampOn = usePractice(s => s.ramp && s.way === 'practise')
  const asPercent = useStore(s => s.tempoDisplay === 'percent') || rampOn
  const detectedKey = useStore(s => s.detectedKey)
  const noteNaming = useStore(s => s.noteNaming)
  const accidentals = useStore(s => s.accidentals)
  const loopStart = useStore(s => s.loopStart)
  const loopEnd = useStore(s => s.loopEnd)
  const loopActive = useStore(s => s.loopRegionActive)
  const way = usePractice(s => s.way)
  const level = usePractice(s => s.level)
  const songReady = usePractice(s => s.songReady)
  const lessonOpen = usePractice(s => s.songReady && !s.trial)
  const trial = usePractice(s => s.trial)
  const card = useSession(s => s.card)
  const cardNew = useSession(s => s.cardNew)
  const logOpen = useSessionOpen()
  // dimmed only while the song has nothing in its log yet (never played)
  const hasLog = useSession(s => s.hasLog)
  usePractice(s => s.hand)   // the hand rows follow your choice
  const { play, pause, seek, seekAndPlay } = usePlayback()
  const [open, setOpen] = useState<'' | 'tracks'>('')
  const [tempoMenu, setTempoMenu] = useState<{ x: number; y: number } | null>(null)
  const tracksBtn = useRef<HTMLButtonElement>(null)

  // the song waiting for your notes is still the song playing, to you
  const holding = useWaiting(s => s.holding)
  const playing = playbackState === 'playing' || holding
  // the header keeps its full size all the time: growing and shrinking with
  // play and pause was a distraction (25. 11., the user)
  const rowH = ROW_H

  const preset = bandPreset(tracks)

  // ── Tempo: where you are in the song (it may change along the way), at your speed
  const pct = speedPercent()
  const fileBpm = useStore(s => playbackEventAt(
    (s.midi as { _tempoMap?: { bpm: number; time: number }[] } | null)?._tempoMap, s.currentTime,
  )?.bpm ?? (s.originalBpm || s.bpm))
  const liveBpm = Math.round(fileBpm * (originalBpm > 0 ? bpm / originalBpm : 1))
  const lim = tempoLimits()
  const fixedTempo = lim.min === lim.max
  const setBpmWithin = (next: number) => {
    const o = useStore.getState().originalBpm
    useStore.getState().setBpm(Math.max(o * lim.min / 100, Math.min(o * lim.max / 100, next)))
  }
  const stepTempo = (dir: 1 | -1) => {
    if (asPercent) { setSpeedPercent(speedPercent() + dir); return }
    const s = useStore.getState()
    setBpmWithin(stepDisplayedBpm(s.bpm, s.originalBpm, fileBpm, dir))
  }
  const levelRule = way === 'wait'
    ? t`Wait for me always plays at the song's own tempo: the waiting takes care of your pace.`
    : way === 'perform' && level === 3 ? t`${levelName(3)} plays at the song's own tempo.`
    : way === 'perform' && level === 2 ? t`${levelName(2)}: at most 20 % slower than the song.`
    : t`Any tempo you like. Right-click to show it in BPM or as a speed in percent.`

  const transpose = detectedKey?.transpose ?? 0
  const displayKey = detectedKey ? formatKey(detectedKey, noteNaming, accidentals) : '—'
  const keyNames = ['—', ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].flatMap(semitone => [false, true].map(isMinor => formatKey({ semitone, isMinor, transpose: 0 }, noteNaming, accidentals)))]
  const metronomeUnavailable = metronomeAllowed() ? undefined : way === 'wait'
    ? t`No metronome in Wait for me: the song waits for you, so there is no beat to keep.`
    : t`No metronome at this level.`

  const hasLoop = loopStart !== null && loopEnd !== null && loopEnd > loopStart
  const signature = useStore(s => playbackEventAt(
    (s.midi as { _timeSigMap?: { num: number; den: number; time: number }[] } | null)?._timeSigMap, s.currentTime,
  ))
  const timeSig = signature ?? { num: midi?.timeSignatureNumerator ?? 4, den: midi?.timeSignatureDenominator ?? 4 }

  const playPause = () => {
    if (isCountingIn()) { cancelCountIn(); return }
    if (holding) { endHold(false); return }
    if (reviewing()) { togglePassage(); return }   // the review: its bars go round
    if (playing) pause(); else play()
  }
  const back = () => {
    const to = hasLoop && loopActive ? loopStart! : 0
    if (playing) seekAndPlay(to); else seek(to)
  }
  // Stop, the way a pianist means it (5. 12. review): the run ends, back to the
  // start (of the loop), and how it went opens. Pause stays "I'll be right back".
  const stop = () => {
    if (isCountingIn()) cancelCountIn()
    if (holding) endHold(false)
    if (playing) pause()
    const to = hasLoop && loopActive ? loopStart! : 0
    // the run's words are written a moment after it stops (practice/session.ts);
    // opened only when this stop wrote some (never an old card instead)
    const before = useSession.getState().card
    setTimeout(() => { seek(to); if (useSession.getState().card !== before) { useSession.setState({ lastTab: 'overview' }); toggleCard(true) } }, 260)
  }

  // a narrow window: first the note beside the tempo goes, then the labels, then PLAYLIST's word
  const [leftRef, compact] = useCompact([midi, preset, asPercent], 3)

  return (
    <div data-mobile-practice-controls={mobileControls || undefined} className="app-drag-region" style={{ flexShrink: 0, position: 'relative', zIndex: 20, background: 'var(--bg-deep)', borderBottom: '1px solid var(--state-hover-bg)' }}>
      {/* ── The top line, beside the window's own buttons ── */}
      <div data-practice-title style={{ height: TITLE_H, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ color: AMBER }}><ToolbarLabel>{t`Practice mode`}</ToolbarLabel></span>
      </div>

      <div data-practice-tools-row className="practice-toolbar" style={{ minHeight: rowH }}>
        <div ref={leftRef} data-practice-tools-left className="topbar-scroll practice-toolbar-left" style={{ gap: compact > 1 ? 6 : 10 }}>
          <PraxianoLogo scale={compact > 1 ? 1 : 1.2} />
          <div className="app-no-drag"><QueueButton practice /></div>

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

          <div data-tour="practice-key" className="app-no-drag" style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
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
          </div>

          <div data-tour="practice-tempo" className="app-no-drag" style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <Tooltip title={compact && pct !== 100 ? t`Tempo: ${liveBpm} BPM, ${pct} % of the song` : asPercent ? t`Speed: ${pct} %` : t`Tempo: ${liveBpm} BPM`} description={levelRule} placement="bottom" disabled={!!tempoMenu}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}
                onContextMenu={e => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setTempoMenu({ x: r.left, y: r.bottom + 6 }) }}>
                <div style={{ display: 'grid', gap: 1, color: 'var(--text-muted)' }}>
                  <ToolbarLabel>{asPercent ? t`SPEED %` : t`BPM`}</ToolbarLabel>
                  <ToolbarLabel>{t`TEMPO`}</ToolbarLabel>
                </div>
                  <BpmValue shown={String(asPercent ? pct : liveBpm)} label={asPercent ? t`Speed in percent` : t`Tempo in BPM`}
                    changed={pct !== 100} disabled={!midi || fixedTempo} editOnClick={mobileControls}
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
            <ToolbarReset shown={!fixedTempo && pct !== 100} title={t`Back to the song's own tempo`} onClick={() => setSpeedPercent(100)} />
            {/* the other way of saying it, once you've changed it: "70 % of the song" (5. 12. review).
                Last in the row, its room always kept, so changing the tempo moves nothing;
                in a narrow window it's in the tempo's tooltip instead */}
            {!compact && (
              <span style={{ visibility: pct !== 100 ? 'visible' : 'hidden', display: 'flex' }}>
                <Reserve options={[t`${liveBpm} BPM`, t`${100} % of the song`].map((x, i) => <span key={i} style={songShare}>{x}</span>)}>
                  <span style={songShare}>{asPercent ? t`${liveBpm} BPM` : t`${pct} % of the song`}</span>
                </Reserve>
              </span>
            )}
            {tempoMenu && <TempoDisplayMenu x={tempoMenu.x} y={tempoMenu.y} onClose={() => setTempoMenu(null)} />}
          </div>
        </div>

        <div data-practice-tools-center className="practice-toolbar-center app-no-drag">
          <div className="practice-toolbar-song-row">
          <span className="practice-toolbar-song">
            {fileName ? songTitle(fileName) : ''}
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
          {!mobileControls && <span className="practice-toolbar-time">
              <span style={{ color: 'var(--text-active)' }}><ElapsedTime /></span> / {formatTime(midi?.duration ?? 0)}
            </span>}
          </div>
          <TransportGroup practice mobile={mobileControls} ready={songReady} playing={playing}
            start={back} toggle={playPause} startTitle={hasLoop && loopActive ? t`Back to the loop's start` : t`Go to start`}
            before={
              <TBtn label={t`Stop`} onClick={stop} disabled={!songReady} title={t`Stop`} description={t`Ends the run, goes back to the start and shows how it went.`}><Square size={14} fill="currentColor" strokeWidth={0} /></TBtn>
            }>
              <LoopBars disabled={!songReady} />
              <TBtn tour="practice-session" label={t`Session`} onClick={toggleSession} disabled={!songReady} active={logOpen} pressed={logOpen}
                title={t`Session`} description={card || hasLog ? t`How it went, what to do next, a review note by note, and your progress.` : t`Open the progress for this song.`}>
                <UserRoundStar size={16} strokeWidth={1.5} className={cardNew ? 'praxiano-soft-pulse' : undefined} />
              </TBtn>
          </TransportGroup>
        </div>

        <div data-practice-tools-right className="practice-toolbar-right app-no-drag" style={{ paddingInlineEnd: mobileControls ? 0 : Math.max(overlayInset - 20, 0) }}>
          <div className="topbar-scroll practice-toolbar-right-scroll">
            <VolumeKnob />
            <ToolbarTimeSignature signature={midi ? timeSig : undefined} />
            <ToolbarMetronome unavailable={metronomeUnavailable} />
            {!mobileControls && <>
              <TBtn tour="practice-fix" label={t`Editor`} title={t`Note & Lesson editor`} disabled={!midi}
                description={lessonOpen ? t`Fix notes and hands at the bars you were playing, or change the lesson's tempo and key. Save the lesson and you're back here.`
                  : t`Fix notes and hands at the bars you were playing. You're back here when you close it.`}
                onClick={() => (lessonOpen ? editLessonFromPractice() : fixHandsFromPractice())}>
                <WandSparkles size={20} strokeWidth={1.5} />
              </TBtn>
              <PlayerActions compact />
            </>}
          </div>
        </div>
      </div>

      {!mobileControls && <SongTicks hasLoop={hasLoop} />}
    </div>
  )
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
  const midi = useStore(s => s.midi)
  const currentTime = useStore(s => s.playbackState === 'playing' ? Math.floor(s.currentTime * 10) / 10 : s.currentTime)
  const loopStart = useStore(s => s.loopStart)
  const loopEnd = useStore(s => s.loopEnd)
  const { pause, seekFromControl } = usePlayback()
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ wasPlaying: boolean } | null>(null)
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
        onPointerDown={e => {
          if (!dur) return
          e.currentTarget.setPointerCapture(e.pointerId)
          const s = useStore.getState()
          if (useWaiting.getState().holding) endHold(false)
          drag.current = { wasPlaying: s.playbackState === 'playing' }
          if (drag.current.wasPlaying) pause()
          useStore.setState({ currentTime: timeAt(e.clientX) })
        }}
        onPointerMove={e => { if (drag.current) useStore.setState({ currentTime: timeAt(e.clientX) }) }}
        onPointerUp={e => {
          if (!drag.current) return
          const to = timeAt(e.clientX)
          seekFromControl(to, drag.current.wasPlaying)
          drag.current = null
        }}
        onPointerCancel={() => { if (drag.current) seekFromControl(useStore.getState().currentTime, drag.current.wasPlaying); drag.current = null }}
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

export default memo(PracticeTopBar)
