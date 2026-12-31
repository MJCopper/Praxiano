import { useStore } from '../../store'
import { octaveRoute, useRangeCue, rangeModes, type RangeMode } from '../../practice/rangePlan'
import { useWaiting } from '../../practice/waitState'
import { t } from '../../utils/i18n'

const labels: Record<RangeMode, string> = {
  fold: t`Adapt to keyboard`,
  skip: t`Skip unreachable notes`,
  accompany: t`Automatic accompaniment`,
  auto: t`Automatic octave shift`,
  guided: t`Guided octave shift`,
}
const descriptions: Record<RangeMode, string> = {
  fold: t`Move individual notes by octaves until they fit your keyboard.`,
  skip: t`Leave unreachable notes out of Wait and scoring.`,
  accompany: t`Praxiano plays unreachable notes at their original pitch.`,
  auto: t`Keep your keyboard centred. Praxiano shifts octaves and plays unreachable notes at their original pitch with Wait on or off.`,
  guided: t`In Wait, start at the centre octave and follow the octave button prompts on your MIDI keyboard. Continuous play adapts individual notes.`,
}

export function RangeControl() {
  const selected = useStore(s => s.rangeMode)
  return <div style={{ display: 'grid', gap: 6, minWidth: 0, maxWidth: '100%' }}>
    <select className="range-choice" aria-label={t`Notes beyond your keyboard`} value={selected}
      onChange={e => useStore.getState().setRangeMode(e.target.value as RangeMode)}>
      {rangeModes.map(id => <option key={id} value={id}>{labels[id]}</option>)}
    </select>
    <small style={{ whiteSpace: 'normal', lineHeight: 1.4 }}>{descriptions[selected]}</small>
  </div>
}

const signed = (n: number) => n > 0 ? '+' + n : String(n)
export function OctavePrompt() {
  const cue = useRangeCue(s => s.cue)
  const holding = useWaiting(s => s.holding)
  const playing = useStore(s => s.playbackState === 'playing')
  if (!cue || !(holding && cue.mode === 'guided' || (holding || playing) && cue.mode === 'auto')) return null
  const { reset, steps } = octaveRoute(cue.previous, cue.octave, cue.base)
  const moving = cue.mode === 'guided' && (reset || steps !== 0)
  const direction = steps > 0 ? t`Octave up` : t`Octave down`
  const instruction = reset && steps ? t`Reset` + ' → ' + (steps > 0 ? '▲' : '▼') + ' ×' + Math.abs(steps)
    : reset ? t`Reset octave` : direction + ' ×' + Math.abs(steps)
  return <div className="practice-octave" role="status" aria-atomic="true">
    {moving && <strong>{instruction} · </strong>}OCT {signed(cue.octave)}
    {!moving && cue.upcoming !== undefined && <small> · {t`Next`} {signed(cue.upcoming)}</small>}
  </div>
}
