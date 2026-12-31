import { usePracticing } from '../../piano/usePianoTransport'
import { PracticeMixer } from '../../components/Practice/PracticeMixer'
import { setChannelVolume } from '../../audio/engine'
import { t } from '../../utils/i18n'
import { X } from 'lucide-react'
import { useStore } from '../../store'
import { useAndroidWindow } from './window'

export default function AndroidTracks() {
  const practice = usePracticing()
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
        {practice ? <PracticeMixer /> : tracks.map(track => (
          <div className="android-song-row" key={track.index}>
            <span className="android-song-title">{track.trackName || track.name || track.gmName}</span>
            <input type="range" min={0} max={1} step={0.01} value={track.volume ?? 1}
              aria-label={t`Volume` + ' ' + (track.trackName || track.name || track.gmName)}
              onChange={event => {
                const volume = event.currentTarget.valueAsNumber
                const store = useStore.getState()
                const channel = store.midi?.tracks.find(item => item.index === track.index)?.channel
                store.updateTrack(track.index, { volume })
                if (channel != null) setChannelVolume(channel, volume)
              }} />
            <button aria-pressed={track.muted} onClick={() => useStore.getState().setTrackMuted(track.index, !track.muted)}>{t`Mute`}</button>
            <button aria-pressed={track.solo} onClick={() => useStore.getState().updateTrack(track.index, { solo: !track.solo })}>{t`Solo`}</button>
          </div>
        ))}
      </div>
    </section>
  )
}
