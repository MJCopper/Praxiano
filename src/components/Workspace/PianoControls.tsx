import { PracticeToggles } from './PracticeToggles'
import { controlPanel } from '../../piano/mode'
import AdvancedToolbar from '../Transport/AdvancedToolbar'
import PracticeStrip from '../Practice/PracticeStrip'
import type { ReactNode } from 'react'
import { usePianoHands, usePianoToolbar, usePianoTransport } from '../../piano/usePianoTransport'
import { usePlayerView } from './ViewPicker'
import { selectView } from './playerViews'
import { ToolbarLabel } from '../Transport/ToolbarLabel'
import { PianoEngine } from '../../piano/PianoEngine'
import { FreePlayButton } from './FreePlayButton'
import { PianoMenu } from '../Keyboard/KeyboardControls'
import PraxianoLogo from '../PraxianoLogo'
import { useState } from 'react'
import {
  Play,
  Pause,
  SkipBack,
  Maximize2,
  Minimize2,
  Repeat,
  PanelTop,
} from 'lucide-react'
import { useStore } from '../../store'
import { usePlayback } from '../../hooks/usePlayback'
import {
  choosePracticeHand,
  editLessonFromPractice,
} from '../../practice/practiceMode'
import { SongPosition } from './SongPosition'
import { CoachSlot } from './CoachSlot'
import LoopBars from '../Practice/LoopBars'
import { t } from '../../utils/i18n'
import { ToolbarMetronome } from '../Transport/TopBar'
import { PracticeModes } from '../Practice/PracticeModes'
import { toggleSession } from '../Practice/SessionPanel'
import { PlayerActions } from './PlayerActions'
import { PianoSpeed } from './PianoSpeed'
import { IconAction } from './Controls'
import { usePianoLayout } from './pianoLayout'
import './pianoControls.css'

function Hands() {
  const { disabled, hand } = usePianoHands()
  return (
    <select
      aria-label={t`Practice hand`}
      value={hand}
      disabled={disabled}
      onChange={(e) => choosePracticeHand(e.target.value as typeof hand)}
    >
      <option value="B">{t`Both hands`}</option>
      <option value="L">{t`Left hand`}</option>
      <option value="R">{t`Right hand`}</option>
    </select>
  )
}
type MobileSlots = { leading: ReactNode; trailing: ReactNode; onClosed: () => void }

function MobileViewAction({ usable }: { usable: boolean }) {
  const { current, views } = usePlayerView()
  const nextView = current === 'roll' ? 'score' : 'roll'
  const { icon: ViewIcon, name: viewName } = views[nextView]
  const { trial } = usePianoToolbar()
  return <>
    {usable && !trial && (
      <button aria-label={viewName} onClick={() => selectView(nextView)}>
        <ViewIcon size={19} /><ToolbarLabel>{viewName}</ToolbarLabel>
      </button>
    )}
  </>
}

export function PianoBar({ chordSlotRef, mobile }: {
  chordSlotRef: (node: HTMLDivElement | null) => void
  mobile?: MobileSlots
}) {
  const { restart, toggleLoop } = usePlayback()
  const { midi, practice, usable, running, canToggle } = usePianoTransport()
  const loop = useStore(s => s.loopRegionActive)
  const focus = usePianoLayout(s => !mobile && s.focus)
  const full = !mobile && !focus
  const chord = !practice && !focus && <div className="pf-chord" ref={chordSlotRef} />
  const actions = <>
    {mobile ? mobile.leading : <>
      <span className="pf-logo">
        <PraxianoLogo scale={0.86} />
      </span>
      {practice && <CoachSlot />}
      <strong title={midi?.fileName}>{midi?.fileName || (practice ? t`Practice` : t`Free play`)}</strong>
    </>}
    <FreePlayButton onClosed={mobile?.onClosed} />
    {full && !practice && <>{chord}<PianoMenu /></>}
    {!mobile && usable && (
      <IconAction
        label={t`Restart`}
        onClick={restart}
      >
        <SkipBack />
      </IconAction>
    )}
    {(usable || (mobile && midi)) && (
      <IconAction label={running ? t`Pause` : t`Play`} aria-label={running ? t`Pause` : t`Play`}
        disabled={!canToggle} onClick={PianoEngine.togglePlayback}>
        {running ? <Pause size={mobile ? 21 : 24} /> : <Play size={mobile ? 21 : 24} />}
      </IconAction>
    )}
    {full && usable && <>
      <SongPosition />
      <div className="pf-speed"><PianoSpeed /><span>%</span></div>
    </>}
    {practice && !focus && (mobile || usable) && (
      <PracticeToggles placement={mobile ? 'mobile' : 'compact'} />
    )}
    {mobile ? <>
      <MobileViewAction usable={usable} />
      {!practice && <><PianoMenu mobile />{chord}</>}
      {mobile.trailing}
    </> : <>
      {!focus && usable && (practice ? <><Hands /><LoopBars /></> : (
        <IconAction
          label={t`Loop`}
          aria-pressed={loop}
          onClick={toggleLoop}
        >
          <Repeat />
        </IconAction>
      ))}
      {!focus && <PlayerActions compact />}
      <IconAction
        label={focus ? t`Restore` : t`Focus`}
        aria-pressed={focus}
        onClick={() => usePianoLayout.setState({ focus: !focus })}
      >
        {focus ? <Minimize2 /> : <Maximize2 />}
      </IconAction>
    </>}
  </>
  return mobile ? (
    <div className="android-transport">
      <div className="android-transport-actions">{actions}</div>
      {midi && <SongPosition mobile key={midi.fileName} />}
    </div>
  ) : (
    <div className="pf-bar" data-free={!practice && !midi || undefined} data-focus={focus}>{actions}</div>
  )
}

export function PianoControlPanel({ openTracks }: { openTracks?: () => void }) {
  const { mode, practice, usable: ready, midi } = usePianoTransport()
  const mobile = !!openTracks
  const { initial, tabs } = controlPanel(mode, !!midi, mobile)
  const [choice, choose] = useState<{ mode: string; tab: typeof tabs[number] }>()
  const tab = choice?.mode === mode.name && tabs.includes(choice.tab) ? choice.tab : initial
  const labels = { play: t`Playback`, practice: t`Practice`, editor: t`Editor` }
  const advanced = mobile && (practice ? tab === 'practice' || !midi : tab === 'play')
  const close = () => useStore.getState().closeSettingsWindow()
  const tracks = () => {
    close()
    if (openTracks) openTracks()
    else useStore.getState().setTrackPanelOpen(true)
  }
  const volume = useStore((s) => s.masterVolume)
  const { metronome } = usePianoToolbar()
  const s = useStore.getState()
  return (
    <aside className={advanced ? 'pf-touch-controls' : 'pf-dock'} aria-label={t`Playback controls`}>
      {!!tabs.length && (
        <div className="pf-tabs">
          {tabs.map(id => (
            <button key={id} aria-pressed={tab === id} onClick={() => choose({ mode: mode.name, tab: id })}>
              {labels[id]}
            </button>
          ))}
        </div>
      )}
      {advanced && <AdvancedToolbar openTracks={tracks} />}
      {tab === 'play' && !advanced && (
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
              <PianoSpeed />
              <button onClick={tracks}>{t`Tracks`}</button>
              {!mobile && <button onClick={() => { close(); s.setMixerOpen(true) }}>{t`Mixer`}</button>}
            </>
          )}
        </>
      )}
      {advanced && practice && <PracticeStrip mobileControls onStepStart={close} />}
      {!advanced && midi && tab === 'practice' &&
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
          <button onClick={tracks}>{t`Tracks`}</button>
        </>
      )}
      {!advanced && midi && (
        <ToolbarMetronome
          unavailable={!metronome ? t`Unavailable in this mode` : undefined}
        />
      )}

      {!mobile && <button
        onClick={() => {
          close()
          usePianoLayout.setState({ advanced: true })
        }}
      >
        <PanelTop />
        {t`Full toolbar`}
      </button>}
    </aside>
  )
}
