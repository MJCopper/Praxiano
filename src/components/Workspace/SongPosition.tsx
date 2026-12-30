import { useState, useRef } from 'react'
import { useStore } from '../../store'
import { usePractice } from '../../practice/practiceMode'
import { usePlayback } from '../../hooks/usePlayback'
import { formatTime } from '../../utils/midiParser'
import { t } from '../../utils/i18n'
import { CoachSlot } from './CoachSlot'
export function SongPosition({ mobile = false }: { mobile?: boolean } = {}) {
  const midi = useStore((s) => s.midi)
  const fileName = useStore((s) => s.midi?.fileName)
  const time = useStore(s => s.playbackState === 'playing' ? Math.floor(s.currentTime * 10) / 10 : s.currentTime)
  const { pause, seekFromControl } = usePlayback()
  const [scrubTime, setScrubTime] = useState<number | null>(null)
  const scrub = useRef<{ song: typeof midi; resume: boolean; time: number } | null>(null)
  const finishScrub = () => {
    const drag = scrub.current
    if (!drag) return
    scrub.current = null
    setScrubTime(null)
    if (drag.song === useStore.getState().midi) seekFromControl(drag.time, drag.resume)
  }
  const practice = usePractice((s) => s.active)
  if (!midi) return null
  return (
    <div className={mobile ? 'android-song-position' : 'pf-time'}>
      {mobile && practice && <CoachSlot />}
      {mobile ? (
        <span className="android-song-label" title={fileName}>
          {fileName?.replace(/\.(mid|midi|kar)$/i, '')}
        </span>
      ) : (
        <span>{formatTime(scrubTime ?? time)}</span>
      )}
      <input
        aria-label={t`Song position`}
        aria-valuetext={t`${formatTime(scrubTime ?? time)} of ${formatTime(midi.duration)}`}
        type="range"
        min={0}
        max={midi.duration}
        step={0.01}
        value={Math.min(scrubTime ?? time, midi.duration)}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          const snapshot = useStore.getState()
          const playing = snapshot.playbackState === 'playing'
          scrub.current = { song: midi, resume: playing, time: snapshot.currentTime }
          event.currentTarget.setPointerCapture(event.pointerId)
          if (playing) pause()
        }}
        onPointerUp={finishScrub}
        onPointerCancel={finishScrub}
        onLostPointerCapture={finishScrub}
        onChange={(event) => {
          const next = Number(event.target.value)
          if (scrub.current) {
            scrub.current.time = next
            setScrubTime(next)
          } else seekFromControl(next)
        }}
      />
      {!mobile && <span>{formatTime(midi.duration)}</span>}
    </div>
  )
}
