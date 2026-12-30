import { t } from '../../utils/i18n'
import { X } from 'lucide-react'
import { useStore } from '../../store'
import { useAndroidWindow } from './window'

export default function AndroidTracks() {
  const open = useAndroidWindow(s => s.panel === 'tracks')
  const tracks = useStore(s => s.tracks)
  if (!open) return null
  return (
    <section className="android-library android-tracks" aria-label={t`Tracks`}>
      <div className="android-library-header">
        <strong>{t`Tracks`}</strong>
        <button aria-label={t`Close tracks`} onClick={() => useAndroidWindow.setState({ panel: null })}><X size={20} /></button>
      </div>
      <div className="android-library-list">
        {tracks.map(track => (
          <div className="android-song-row" key={track.index}>
            <span className="android-song-title">{track.trackName || track.name || track.gmName}</span>
            <button aria-pressed={track.muted} onClick={() => useStore.getState().setTrackMuted(track.index, !track.muted)}>{t`Mute`}</button>
            <button aria-pressed={track.solo} onClick={() => useStore.getState().updateTrack(track.index, { solo: !track.solo })}>{t`Solo`}</button>
          </div>
        ))}
      </div>
    </section>
  )
}
