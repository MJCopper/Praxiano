import { withoutMidiExtension } from '../../utils/songTitle'
import { fullscreenLocked } from './fullscreen'
import { FullscreenButton } from './FullscreenButton'
import { controlPanel } from '../../piano/mode'
import PlaybackControls, { MasterVolume } from '../Transport/PlaybackControls'
import PracticeStrip from '../Practice/PracticeStrip'
import type { ReactNode } from 'react'
import { usePianoHands, usePianoToolbar, usePianoTransport } from '../../piano/usePianoTransport'
import { PianoEngine } from '../../piano/PianoEngine'
import { FreePlayButton } from './FreePlayButton'
import PraxianoLogo from '../PraxianoLogo'
import { useState } from 'react'
import {
  Play,
  Pause,
  SkipBack,
  Repeat,
} from 'lucide-react'
import { useStore } from '../../store'
import { usePlayback } from '../../hooks/usePlayback'
import {
  choosePracticeHand,
  editLessonFromPractice,
} from '../../practice/practiceMode'
import { SongPosition } from './SongPosition'
import LoopBars from '../Practice/LoopBars'
import { t } from '../../utils/i18n'
import { ToolbarMetronome } from '../Transport/TopBar'
import { PracticeModes } from '../Practice/PracticeModes'
import { toggleSession } from '../Practice/SessionPanel'
import { PlayerMenu } from './PlayerMenu'
import { PianoSpeed } from './PianoSpeed'
import { IconAction } from './Controls'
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
type MobileSlots = { leading: ReactNode; onClosed: () => void }


export function PianoBar({ mobile }: {
  mobile?: MobileSlots
}) {
  const { restart, toggleLoop } = usePlayback()
  const { midi, practice, usable, running, canToggle } = usePianoTransport()
  const loop = useStore(s => s.loopRegionActive)
  const title = midi?.fileName ? withoutMidiExtension(midi.fileName) : undefined
  const full = !mobile
  const actions = <>
    {mobile ? mobile.leading : <>
      <PlayerMenu />
      <span className="pf-logo" data-hint="Praxiano">
        <PraxianoLogo scale={0.86} />
      </span>
      <strong data-hint={title || (practice ? t`Practice` : t`Free play`)}>{title || (practice ? t`Practice` : t`Free play`)}</strong>
    </>}
    <FreePlayButton onClosed={mobile?.onClosed} />
    {!mobile && usable && (
      <IconAction
        label={t`Restart`} hint={loop ? t`Restart the loop` : t`Restart the song`}
        onClick={restart}
      >
        <SkipBack />
      </IconAction>
    )}
    {(usable || (mobile && midi)) && (
      <IconAction data-tour={practice ? 'practice-transport' : 'transport'} label={running ? t`Pause` : t`Play`} aria-label={running ? t`Pause` : t`Play`}
        hint={running ? t`Pause (Space)` : t`Play (Space)`} disabled={!canToggle} onClick={PianoEngine.togglePlayback}>
        {running ? <Pause size={mobile ? 21 : 24} /> : <Play size={mobile ? 21 : 24} />}
      </IconAction>
    )}
    {full && usable && <>
      <SongPosition />
      <div className="pf-speed"><PianoSpeed toolbar /><span data-hint={t`Playback speed as a percentage of the original tempo`}>%</span></div>
    </>}
    {!mobile && usable && (practice ? <LoopBars /> : (
        <IconAction
          data-tour="loop" label={t`Loop`} hint={loop ? t`Turn off looping` : t`Repeat the song or selected section`}
          aria-pressed={loop}
          onClick={toggleLoop}
        >
          <Repeat />
        </IconAction>
    ))}
    {!fullscreenLocked() && <FullscreenButton />}
  </>
  return mobile ? (
    <div className="android-transport">
      <div className="android-transport-actions">{actions}</div>
      {midi && <SongPosition mobile key={midi.fileName} />}
    </div>
  ) : (
    <div className="pf-bar" data-free={!practice && !midi || undefined}>{actions}</div>
  )
}

export function PianoControlPanel({ openTracks }: { openTracks?: () => void }) {
  const { mode, practice, usable: ready, midi } = usePianoTransport()
  const mobile = !!openTracks
  const { initial, tabs } = controlPanel(mode, !!midi, mobile)
  const [choice, choose] = useState<{ mode: string; tab: typeof tabs[number] }>()
  const tab = choice?.mode === mode.name && tabs.includes(choice.tab) ? choice.tab : initial
  const labels = { play: t`Playback`, practice: t`Practice`, editor: t`Editor` }
  const touchPanel = mobile && (practice ? tab === 'practice' || !midi : tab === 'play')
  const close = () => useStore.getState().closeSettingsWindow()
  const tracks = () => {
    close()
    if (openTracks) openTracks()
    else useStore.getState().setTrackPanelOpen(true)
  }
  const { metronome } = usePianoToolbar()
  const s = useStore.getState()
  return (
    <aside className={touchPanel ? 'pf-touch-controls' : 'pf-dock'} aria-label={t`Playback controls`}>
      {!!tabs.length && (
        <div className="pf-tabs">
          {tabs.map(id => (
            <button key={id} aria-pressed={tab === id} onClick={() => choose({ mode: mode.name, tab: id })}>
              {labels[id]}
            </button>
          ))}
        </div>
      )}
      {touchPanel && <PlaybackControls openTracks={tracks} close={close} />}
      {tab === 'play' && !touchPanel && (
        <>
          <MasterVolume />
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
      {touchPanel && practice && <PracticeStrip mobileControls onStepStart={close} />}
      {!touchPanel && midi && tab === 'practice' &&
        (practice && ready ? (
          <>
            <Hands />
            <PracticeModes />
            <button
              onClick={() => {
                close()
                toggleSession()
              }}
            >{t`Practice Review`}</button>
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
      {!touchPanel && midi && (
        <ToolbarMetronome
          unavailable={!metronome ? t`Unavailable in this mode` : undefined}
        />
      )}

    </aside>
  )
}
