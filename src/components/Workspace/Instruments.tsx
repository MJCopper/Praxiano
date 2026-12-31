import { useLiveKeys } from '../../store/liveKeys'
import { InstrumentButton } from './PlayerActions'
import { useState } from 'react'
import { Star, Volume2 } from 'lucide-react'
import { GM_GROUPS, GM_NAMES, getGMGroup } from '../../utils/gmInstruments'
import { useInstrument, chooseProgram } from '../../audio/liveInstrument'
import { playBackNote } from '../../hooks/useMidiInput'
import { useStore } from '../../store'
import { useMidiSettings } from '../../store/midiSettings'
import { t } from '../../utils/i18n'

export function Instruments() {
  const [query, search] = useState('')
  const [group, filter] = useState('all')
  const { program, recent, favourites } = useInstrument()
  const audio = useStore((s) => s.audioEngine)
  const external = audio === 'external'
  const vst = useMidiSettings((s) => s.vstMode)
  const gmDevice = useMidiSettings((s) => s.gmOutput)
  const held = useLiveKeys(s => s.midiHeldKeys.size > 0)
  const busy = useStore(s => s.playbackState === 'playing') || held
  const pedal = useMidiSettings((s) => s.sustainDown || !!(s.auxPedals & 2))
  const source =
    group === 'recent'
      ? recent
      : group === 'stars'
        ? favourites
        : GM_NAMES.map((_, i) => i).filter((i) => group === 'all' || getGMGroup(i, false) === group)
  const visible = source.filter((i) => GM_NAMES[i].toLowerCase().includes(query.trim().toLowerCase()))
  const routed = external || (audio === 'gm' && !!gmDevice)
  return (
    <details className="course-card pf-instruments">
      <summary>
        {t`Live instrument`} · {routed ? (external && vst ? 'VST3' : 'MIDI') : GM_NAMES[program]}
      </summary>
      {routed ? (
        <div className="training-row"><InstrumentButton/>
        <button
          onClick={() => useStore.getState().openSettingsWindow('audio')}
        >{t`Output settings`}</button></div>
      ) : (
        <>
          <p>{t`Choose the sound for your keyboard. Song tracks keep their instruments. Sounds depend on your sound bank.`}</p>
          <div className="training-row">
            <input
              type="search"
              aria-label={t`Search instruments`}
              placeholder={t`Search instruments`}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <select aria-label={t`Instrument group`} value={group} onChange={(e) => filter(e.target.value)}>
              <option value="all">{t`All instruments`}</option>
              <option value="stars">{t`Favourites`}</option>
              <option value="recent">{t`Recent`}</option>
              {Object.entries(GM_GROUPS)
                .filter(([k]) => k !== 'drums')
                .map(([k, g]) => (
                  <option key={k} value={k}>
                    {g.label}
                  </option>
                ))}
            </select>
          </div>
          {(busy || pedal) && <small>{t`Pause and release held notes and pedals to switch sounds.`}</small>}
          <div className="pf-programs">
            {!visible.length && <p>{t`No instruments found`}</p>}
            {visible.map((n) => (
              <div key={n}>
                <button
                  aria-pressed={program === n}
                  disabled={busy || pedal}
                  onClick={() => chooseProgram(n)}
                >
                  {GM_NAMES[n]} {program === n && '✓'}
                </button>
                <button
                  disabled={busy || pedal}
                  aria-label={t`Select and audition` + ' ' + GM_NAMES[n]}
                  data-hint={t`Select and audition`}
                  onClick={() => {
                    chooseProgram(n)
                    playBackNote(60, 84, 440)
                  }}
                >
                  <Volume2 size={17} />
                </button>
                <button
                  aria-label={t`Favourite` + ' ' + GM_NAMES[n]}
                  aria-pressed={favourites.includes(n)}
                  onClick={() => chooseProgram(n, true)}
                >
                  <Star size={17} fill={favourites.includes(n) ? "currentColor" : "none"} />
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </details>
  )
}
