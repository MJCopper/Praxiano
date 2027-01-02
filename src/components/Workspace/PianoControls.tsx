import { withoutMidiExtension } from '../../utils/songTitle'
import { fullscreenLocked } from './fullscreen'
import { FullscreenButton } from './FullscreenButton'
import type { ReactNode } from 'react'
import { usePianoTransport } from '../../piano/usePianoTransport'
import { PianoEngine } from '../../piano/PianoEngine'
import { FreePlayButton } from './FreePlayButton'
import PraxianoLogo from '../PraxianoLogo'
import {
  Play,
  Pause,
  SkipBack,
  Repeat,
} from 'lucide-react'
import { useStore } from '../../store'
import { usePlayback } from '../../hooks/usePlayback'
import { SongPosition } from './SongPosition'
import LoopBars from '../Practice/LoopBars'
import { t } from '../../utils/i18n'
import { PlayerMenu } from './PlayerMenu'
import { PianoSpeed } from './PianoSpeed'
import { IconAction } from './Controls'
import './pianoControls.css'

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
      <IconAction data-ui={practice ? 'practice-transport' : 'transport'} label={running ? t`Pause` : t`Play`} aria-label={running ? t`Pause` : t`Play`}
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
          data-ui="loop" label={t`Loop`} hint={loop ? t`Turn off looping` : t`Repeat the song or selected section`}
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
