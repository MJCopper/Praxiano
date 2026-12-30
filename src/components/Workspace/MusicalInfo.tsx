import { formatKey } from '../../utils/keyDetection'
import { useWaitPulse } from '../../practice/practiceLights'
import { useEffect, useState } from 'react'
import { useStore } from '../../store'
import { useMidiSettings } from '../../store/midiSettings'
import { onPlayedKey } from '../../hooks/useMidiInput'
import { useFeedback } from '../../practice/roundFeedback'
import { noteAccuracy } from '../../practice/take'
import { usePractice } from '../../practice/practiceMode'
import { spell } from '../../notation/score'
import { t } from '../../utils/i18n'
import { changeLayout, useLayoutChoice } from './pianoLayout'

export function InfoOptions() {
  const layout = useLayoutChoice()
  return (
    <div className="pf-options">
      <label>
        {t`Keyboard information`}
        <select
          value={layout.info}
          onChange={(e) => changeLayout({ info: e.target.value as typeof layout.info })}
        >
          <option value="chords">{t`Chords`}</option>
          <option value="pedals">{t`Pedals`}</option>
          <option value="input">{t`Live input`}</option>
          <option value="practice">{t`Practice accuracy`}</option>
          <option value="none">{t`Hidden`}</option>
        </select>
      </label>
      <label>
        {t`Waterfall labels`}
        <select
          value={layout.labels}
          onChange={(e) => changeLayout({ labels: e.target.value as typeof layout.labels })}
        >
          <option value="none">{t`None`}</option>
          <option value="notes">{t`Note names`}</option>
          <option value="fingers">{t`Fingering`}</option>
          <option value="computer">{t`Computer keyboard`}</option>
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={layout.guides}
          onChange={(e) => changeLayout({ guides: e.target.checked })}
        />
        {t`Octave guides`}
      </label>
      <label>
        <input
          type="checkbox"
          checked={layout.staff}
          onChange={(e) => changeLayout({ staff: e.target.checked })}
        />
        {t`Live notation`}
      </label>
      <label>{t`Hide controls after`}
        <select value={layout.idleSeconds ?? 0} onChange={e => changeLayout({idleSeconds: Number(e.target.value)})}>
          <option value={0}>{t`Never`}</option>
          {[5,10,20,30].map(n => <option key={n} value={n}>{n} s</option>)}
        </select>
      </label>
      {layout.staff && <LiveStaff />}
      <button onClick={() => {
        changeLayout({}, true)
      }}>{t`Reset layout`}</button>
    </div>
  )
}
function Pedals() {
  const sustain = useMidiSettings((s) => s.sustainDown)
  const aux = useMidiSettings((s) => s.auxPedals)
  const detected = useMidiSettings((s) => s.detected)
  const controls = useMidiSettings((s) => s.controls)
  const items = [
    [t`Sustain`, sustain, detected.sustain && controls.sustain],
    [t`Soft`, !!(aux & 1), detected.soft && controls.soft],
    [t`Sostenuto`, !!(aux & 2), detected.sostenuto && controls.sostenuto],
  ] as const
  return (
    <>
      {items.map(([label, down, available]) =>
        available ? (
          <span key={label} data-down={down}>
            {label} {down ? t`Down` : t`Up`}
          </span>
        ) : null,
      )}
      {!items.some((i) => i[2]) && t`No pedal detected`}
    </>
  )
}
function Input() {
  const [last, set] = useState<{ device: string; vel: number }>()
  const held = useStore((s) => s.midiHeldKeys)
  const device = useMidiSettings((s) => s.devices.find((d) => d.key === last?.device)?.name)
  useEffect(
    () =>
      onPlayedKey((k) => {
        if (k.on) set(k)
      }),
    [],
  )
  return (
    <>
      <span>{device || last?.device || t`Live input`}</span>
      <span>
        {[...held]
          .sort((a, b) => a - b)
          .map(name)
          .join(' ') || '—'}
      </span>
      <span>
        {t`Velocity`} {last?.vel ?? '—'}
      </span>
    </>
  )
}
function Accuracy() {
  const live = useFeedback((s) => s.live)
  const accuracy = noteAccuracy(live)
  return (
    <>
      <span>
        {t`Accuracy`} {accuracy === null ? '—' : accuracy + '%'}
      </span>
      <span>
        {t`Streak`} {live.streak}
      </span>
      <span>
        {t`Errors`} {live.missed + live.extra}
      </span>
    </>
  )
}
export function InfoStrip() {
  const { info, staff } = useLayoutChoice()
  const active = usePractice((s) => s.active)
  const key = useStore(s => s.midi && s.detectedKey ? formatKey(s.detectedKey, s.noteNaming, s.accidentals) : null)
  const show = info !== 'none' && info !== 'chords' && (info !== 'practice' || active)
  if (!show && !staff) return null
  return (
    <div className="pf-info">
      {staff && <LiveStaff />}
      {staff && key && <span>{key}</span>}
      {show && (info === 'pedals' ? <Pedals /> : info === 'practice' ? <Accuracy /> : <Input />)}
    </div>
  )
}
function name(n: number) {
  return spell(n, 0).replace('/', '').toUpperCase()
}
// Diatonic steps relative to middle C. Draw ledger lines only for held pitches.
export function LiveStaff() {
  const held = useStore((s) => s.midiHeldKeys)
  const expected = useWaitPulse(s => s.keys)
  const notes = [...new Set([...held, ...expected.keys()])].sort((a, b) => a - b)
  return (
    <svg
      viewBox="0 -30 260 248"
      className="pf-staff"
      role="img"
      aria-label={t`Live notation` + ' ' + notes.map(name).join(' ')}
    >
      {[54, 114].map((y, i) => (
        <g key={y}>
          {[0, 1, 2, 3, 4].map((j) => (
            <path key={j} d={`M6 ${y + j * 8}h248`} stroke="currentColor" opacity=".5" />
          ))}
          <text x="8" y={y + (i ? 21 : 35)} fill="currentColor" fontSize="34">
            {i ? '𝄢' : '𝄞'}
          </text>
        </g>
      ))}
      {notes.map((n, i) => {
        const pitch = name(n)
        const step = 7 * (Math.floor(n / 12) - 5) + 'CDEFGAB'.indexOf(pitch[0])
        const y = (n >= 60 ? 94 : 106) - step * 4
        const x = 50 + ((i + 0.5) * 195) / notes.length
        const line = n === 60 ? 94 : y < 54 ? 54 : y > 146 ? 146 : 0
        return (
          <g key={n}>
            {line !== 0 &&
              Array.from({ length: n === 60 ? 1 : Math.floor(Math.abs(y - line) / 8) }, (_, j) => (
                <path
                  key={j}
                  stroke="currentColor"
                  d={`M${x - 8} ${n === 60 ? 94 : line + Math.sign(y - line) * 8 * (j + 1)}h16`}
                />
              ))}
            {pitch.includes('#') && (
              <text x={x - 14} y={y + 5} fill="currentColor">
                ♯
              </text>
            )}
            <ellipse cx={x} cy={y} rx="5.5" ry="4" fill={expected.has(n) ? 'none' : 'var(--text-amber)'} stroke={expected.get(n) ?? 'currentColor'} strokeWidth="2" />
          </g>
        )
      })}
    </svg>
  )
}
