import { usePracticing } from '../../piano/usePianoTransport'
import { useSongScrub } from '../../piano/useSongScrub'
import { formatTime } from '../../utils/midiParser'
import { t } from '../../utils/i18n'
import { CoachSlot } from './CoachSlot'
export function SongPosition({ mobile = false }: { mobile?: boolean } = {}) {
  const { midi, time, range } = useSongScrub()
  const practice = usePracticing()
  const fileName = midi?.fileName
  if (!midi) return null
  return (
    <div className={mobile ? 'android-song-position' : 'pf-time'}>
      {mobile && practice && <CoachSlot />}
      {mobile ? (
        <span className="android-song-label" title={fileName}>
          {fileName?.replace(/\.(mid|midi|kar)$/i, '')}
        </span>
      ) : (
        <span>{formatTime(time)}</span>
      )}
      <input
        aria-label={t`Song position`}
        aria-valuetext={t`${formatTime(time)} of ${formatTime(midi.duration)}`}
        {...range}
      />
      {!mobile && <span>{formatTime(midi.duration)}</span>}
    </div>
  )
}
