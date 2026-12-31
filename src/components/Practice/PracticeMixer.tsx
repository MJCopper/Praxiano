import { useState } from 'react'
import { Eye, EyeOff, Volume2, VolumeX } from 'lucide-react'
import { useStore } from '../../store'
import {
  bandPreset,
  practisedHand,
  setBandPreset,
  usePractice,
  type BandPreset,
} from '../../practice/practiceMode'
import { HAND_ASSIGN_GROUPS } from '../../utils/keyboardGroups'
import { t } from '../../utils/i18n'
import { HandMarks } from './practiceBar'
import './practiceMixer.css'

export const mixName = (preset: BandPreset | null) =>
  preset === 'piano' ? t`Piano` : preset === 'focus' ? t`Focus` : preset === 'band' ? t`Band` : t`Your mix`

export function PracticeMixer({ compact = false }: { compact?: boolean }) {
  if (!compact) return <div className="practice-mixer"><MixerControls /></div>
  return <CompactMixer />
}

function CompactMixer() {
  const tracks = useStore((s) => s.tracks)
  const [open, setOpen] = useState(false)
  const preset = tracks.some(tr => !tr.practicePart) ? mixName(bandPreset(tracks)) : null
  return (
    <details className="practice-mixer" data-compact="true" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>{t`Tracks`} · {tracks.length}{preset && ` · ${preset}`}</summary>
      {open && <MixerControls />}
    </details>
  )
}

function MixerControls() {
  const tracks = useStore((s) => s.tracks)
  useStore((s) => s.practiceAutoLeftHand)
  const hand = usePractice(() => practisedHand())
  const band = tracks.filter((tr) => !tr.practicePart)
  const hands = tracks
    .filter((tr) => tr.practicePart)
    .sort((a, b) => Number(b.practiceHand === 'L') - Number(a.practiceHand === 'L'))
  const preset = bandPreset(tracks)
  const rows = (
    <div className="mix-rows">
      {hands.map((tr) => {
        const mine = hand === 'B' || tr.practiceHand === hand
        return (
          <div key={tr.index} className="mix-hand">
            <HandMarks hand={tr.practiceHand === 'L' ? 'L' : 'R'} />
            <span>{tr.practiceHand === 'L' ? t`Left hand` : t`Right hand`}</span>
            <small>
              {mine ? (tr.muted ? t`Your part is silent` : t`Your part is heard`) : t`Plays along`}
            </small>
          </div>
        )
      })}
      {band.map((tr) => {
        const name = tr.trackName?.trim() || t`Track ${tr.index + 1}`
        const visible = !!tr.practiceOnRoll
        const rollLabel = visible ? t`Hide ${name} from the piano roll` : t`Show ${name} on the piano roll`
        return (
          <div key={tr.index} className="mix-track">
            <button
              className="mix-audio"
              data-hint={name}
              aria-label={tr.muted ? t`Unmute ${name}` : t`Mute ${name}`}
              data-muted={tr.muted}
              onClick={() => useStore.getState().setTrackMuted(tr.index, !tr.muted)}
            >
              <span className="mix-color" style={{ background: tr.color }} />
              <span>{name}</span>
              {tr.muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
            </button>
            {!tr.isDrum && HAND_ASSIGN_GROUPS.has(tr.group) && (
              <button
                data-hint={rollLabel}
                aria-label={rollLabel}
                aria-pressed={visible}
                onClick={() => useStore.getState().setPracticeOnRoll(tr.index, !visible)}
              >
                {visible ? <Eye size={17} /> : <EyeOff size={17} />}
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
  return (
    <>
      {band.length > 0 && (
        <>
          <div className="mix-heading">
            {t`Accompaniment`}
            <span>{preset === null ? t`Your mix` : null}</span>
          </div>
          <div className="mix-presets" role="group" aria-label={t`Accompaniment`}>
            {(['piano', 'focus', 'band'] as const).map((id) => (
              <button key={id} aria-pressed={preset === id} onClick={() => setBandPreset(id)}>
                {mixName(id)}
              </button>
            ))}
          </div>
          <small>{t`Focus keeps keyboards, bass and drums.`}</small>
        </>
      )}
      {rows}
    </>
  )
}
