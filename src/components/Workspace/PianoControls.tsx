import { FreePlayButton } from './FreePlayButton'
import { PianoMenu } from '../Keyboard/KeyboardControls'
import PraxianoLogo from '../PraxianoLogo'
import { useEffect, useState } from 'react'
import {
  Play,
  Pause,
  SkipBack,
  Maximize2,
  Minimize2,
  Hourglass,
  Repeat,
  PanelTop,
} from 'lucide-react'
import { useStore } from '../../store'
import { usePlayback } from '../../hooks/usePlayback'
import {
  usePractice,
  choosePracticeHand,
  practisedHand,
  setSpeedPercent,
  tempoLimits,
  editLessonFromPractice,
  metronomeAllowed,
} from '../../practice/practiceMode'
import { useWaiting } from '../../practice/listen'
import { endHold } from '../../practice/waiting'
import { reviewing } from '../../practice/reviewState'
import { togglePassage } from '../../practice/review'
import { cancelCountIn, isCountingIn } from '../../utils/countInRunner'
import { SongPosition } from './SongPosition'
import { CoachSlot } from './CoachSlot'
import LoopBars from '../Practice/LoopBars'
import { t } from '../../utils/i18n'
import { ToolbarMetronome } from '../Transport/TopBar'
import { PracticeModes } from '../Practice/PracticeModes'
import { toggleSession } from '../Practice/SessionPanel'
import { PlayerActions } from './PlayerActions'
import { IconAction, Stepper } from './Controls'
import { usePianoLayout } from './pianoLayout'
import './pianoControls.css'

function Hands() {
  const p = usePractice()
  useStore((s) => s.practiceAutoLeftHand)
  useStore((s) => s.tracks)
  const hand = practisedHand()
  return (
    <select
      aria-label={t`Practice hand`}
      value={hand}
      disabled={!p.songReady || !!p.onlyHand || p.trial}
      onChange={(e) => choosePracticeHand(e.target.value as typeof hand)}
    >
      <option value="B">{t`Both hands`}</option>
      <option value="L">{t`Left hand`}</option>
      <option value="R">{t`Right hand`}</option>
    </select>
  )
}
function Speed({ practice }: { practice: boolean }) {
  const value = useStore((s) => (s.originalBpm ? Math.round((s.bpm / s.originalBpm) * 100) : 100))
  usePractice((s) => s.level)
  usePractice((s) => s.way)
  return (
    <Stepper
      label={t`Speed (%)`}
      value={value}
      {...(practice ? tempoLimits() : { min: 25, max: 200 })}
      change={(pct) => {
        if (practice) setSpeedPercent(pct)
        else {
          const s = useStore.getState()
          if (s.originalBpm) s.setBpm((s.originalBpm * pct) / 100)
        }
      }}
    />
  )
}

export function PianoBar({ chordSlotRef }: { chordSlotRef: (node: HTMLDivElement | null) => void }) {
  const { play, pause, seekFromControl } = usePlayback()
  const midi = useStore((s) => s.midi)
  const playing = useStore((s) => s.playbackState === 'playing')
  const count = useStore((s) => !!s.countIn)
  const loop = useStore((s) => s.loopRegionActive)
  const practice = usePractice((s) => s.active)
  const ready = usePractice((s) => s.songReady)
  const wait = usePractice((s) => s.way === 'wait' || (s.way === 'practise' && s.waitOn))
  const holding = useWaiting((s) => s.holding)
  const focus = usePianoLayout((s) => s.focus)
  const running = playing || holding || count
  function toggle() {
    if (isCountingIn()) cancelCountIn()
    else if (practice && holding) endHold(false)
    else if (practice && reviewing()) togglePassage()
    else if (playing) pause()
    else void play()
  }
  const usable = midi && (!practice || ready)
  return (
    <div className="pf-bar" data-free={!practice && !midi || undefined} data-focus={focus}>
      <span className="pf-logo">
        <PraxianoLogo scale={0.86} />
      </span>
      {practice && <CoachSlot />}
      <strong title={midi?.fileName}>{midi?.fileName || (practice ? t`Practice` : t`Free play`)}</strong>
      <FreePlayButton />
      {!practice && !focus && <div className="pf-chord" ref={chordSlotRef} />}
      {!practice && !focus && <PianoMenu />}
      {usable && (
        <>
          <IconAction
            label={t`Restart`}
            onClick={() => {
              const s = useStore.getState()
              seekFromControl(s.loopRegionActive ? (s.loopStart ?? 0) : 0)
            }}
          >
            <SkipBack />
          </IconAction>
          <IconAction label={running ? t`Pause` : t`Play`} onClick={toggle}>
            {running ? <Pause /> : <Play />}
          </IconAction>
          {!focus && (
            <>
              <SongPosition />
              <div className="pf-speed">
                <Speed practice={practice} />
                <span>%</span>
              </div>
              {practice && (
                <>
                  <IconAction
                    label={t`Wait`}
                    aria-pressed={wait}
                    onClick={() =>
                      usePractice.setState({ way: 'practise', waitOn: !wait, lesson: null, guidedHand: null })
                    }
                  >
                    <Hourglass />
                  </IconAction>
                  <Hands />
                </>
              )}
              {practice ? (
                <LoopBars />
              ) : (
                <IconAction
                  label={t`Loop`}
                  aria-pressed={loop}
                  onClick={() => {
                    const s = useStore.getState()
                    s.setLoopRegionActive(!loop)
                    if (!loop && s.loopStart !== null) seekFromControl(s.loopStart)
                  }}
                >
                  <Repeat />
                </IconAction>
              )}
            </>
          )}
        </>
      )}
      {!focus && <PlayerActions compact />}
      <IconAction
        label={focus ? t`Restore` : t`Focus`}
        aria-pressed={focus}
        onClick={() => usePianoLayout.setState({ focus: !focus })}
      >
        {focus ? <Minimize2 /> : <Maximize2 />}
      </IconAction>
    </div>
  )
}

export function DesktopControls() {
  const practice = usePractice((s) => s.active)
  const ready = usePractice((s) => s.songReady)
  const midi = useStore((s) => !!s.midi)
  const volume = useStore((s) => s.masterVolume)
  usePractice((s) => s.level)
  usePractice((s) => s.way)
  const [tab, setTab] = useState(practice ? 'practice' : 'play')
  const close = () => useStore.getState().closeSettingsWindow()
  useEffect(() => {
    setTab(practice ? 'practice' : 'play')
  }, [practice])
  const s = useStore.getState()
  return (
    <aside className="pf-dock" aria-label={t`Playback controls`}>
      {midi && (
        <div className="pf-tabs">
          {(
            [
              ['play', t`Playback`],
              ['practice', t`Practice`],
              ['editor', t`Editor`],
            ] as const
          ).map(([id, label]) => (
            <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {(!midi || tab === 'play') && (
        <>
          <label>
            {t`Volume`}
            <input
              type="range"
              min="0"
              max="1"
              step=".01"
              value={volume}
              onChange={(e) => s.setMasterVolume(e.target.valueAsNumber)}
            />
          </label>
          {midi && (
            <>
              <SongPosition />
              <Speed practice={practice} />
              <button
                onClick={() => {
                  close()
                  s.setTrackPanelOpen(true)
                }}
              >{t`Tracks`}</button>
              <button onClick={() => { close(); s.setMixerOpen(true) }}>{t`Mixer`}</button>
            </>
          )}
        </>
      )}
      {midi &&
        tab === 'practice' &&
        (practice && ready ? (
          <>
            <Hands />
            <PracticeModes />
            <button
              onClick={() => {
                close()
                toggleSession()
              }}
            >{t`Session`}</button>
          </>
        ) : (
          <p>{t`Choose Practice in the navigation bar to start practising.`}</p>
        ))}
      {midi && tab === 'editor' && (
        <>
          <button
            disabled={practice && !ready}
            onClick={() => {
              close()
              if (practice) {
                if (!editLessonFromPractice()) s.setTrackPanelOpen(true)
              } else s.setMidiEditorOpen(true)
            }}
          >
            {practice ? t`Edit lesson` : t`Playback editor`}
          </button>
          <button
            onClick={() => {
              close()
              s.setTrackPanelOpen(true)
            }}
          >{t`Tracks`}</button>
        </>
      )}
      {midi && (
        <ToolbarMetronome
          unavailable={practice && !metronomeAllowed() ? t`Unavailable in this mode` : undefined}
        />
      )}

      <button
        onClick={() => {
          close()
          usePianoLayout.setState({ advanced: true })
        }}
      >
        <PanelTop />
        {t`Full toolbar`}
      </button>
    </aside>
  )
}
