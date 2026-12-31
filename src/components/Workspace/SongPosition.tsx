import { withoutMidiExtension } from '../../utils/songTitle'
import { useSongScrub } from '../../piano/useSongScrub'
import { formatTime } from '../../utils/midiParser'
import { t } from '../../utils/i18n'
export function SongPosition({ mobile = false }: { mobile?: boolean } = {}) {
  const { midi, time, range } = useSongScrub()
  if (!midi) return null
  const title = mobile && midi.fileName ? withoutMidiExtension(midi.fileName) : undefined
  return (
    <div className={mobile ? 'android-song-position' : 'pf-time'}>
      {mobile ? (
        <span className="android-song-label" data-hint={title}>
          {title}
        </span>
      ) : (
        <span data-hint={t`Elapsed time`}>{formatTime(time)}</span>
      )}
      <input
        data-hint={t`Drag to move through the song`} aria-label={t`Song position`}
        aria-valuetext={t`${formatTime(time)} of ${formatTime(midi.duration)}`}
        {...range}
      />
      {!mobile && <span data-hint={t`Song duration`}>{formatTime(midi.duration)}</span>}
    </div>
  )
}
