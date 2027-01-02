import { chooseKeyboardSize } from '../../Keyboard/keyboardPreference'
import { useControllerRange } from '../../../hooks/useControllerRange'
import { Piano, Binary, CaseSensitive, Lightbulb } from 'lucide-react'
import { useStore } from '../../../store'
import { KEYBOARD_SIZES } from '../../../utils/keyLayout'
import { getNoteLabel } from '../../../utils/noteNames'
import { OptionBtn, Switch, ButtonRow } from '../controls'
import type { SettingDef } from '../types'
import { t } from '../../../utils/i18n'


function KeyRangeControl() {
  const { low, high } = useControllerRange()
  const size = useStore(s => s.keyboardSize)
  const names = useStore(s => s.noteNaming)
  const accidentals = useStore(s => s.accidentals)
  const label = (note: number) => getNoteLabel(note, names === 'hidden' ? 'english' : names, accidentals)
  return (
    <>
      <ButtonRow>
        {KEYBOARD_SIZES.map(n => <OptionBtn key={n} active={size === n} onClick={() => chooseKeyboardSize(n)}>{n}</OptionBtn>)}
      </ButtonRow>
      <div className="settings-range">{t`Playing range`} · {label(low)}–{label(high)}</div>
    </>
  )
}

export const KEYBOARD_DEFS: SettingDef[] = [
  { id: 'keyRange', icon: Piano, kind: 'choice', Control: KeyRangeControl },
  {
    id: 'showOctaves', icon: Binary, kind: 'switch',
    Control: () => { const v = useStore(s => s.showOctaveLabels); return <Switch value={v} onChange={useStore.getState().setShowOctaveLabels} label={t`Show octaves`} /> },
  },
  {
    id: 'showNoteNames', icon: CaseSensitive, kind: 'switch',
    Control: () => { const v = useStore(s => s.showNoteNamesOnKeyboard); return <Switch value={v} onChange={useStore.getState().setShowNoteNamesOnKeyboard} label={t`Show note names`} /> },
  },
  {
    id: 'reflectPianoRoll', icon: Lightbulb, kind: 'switch',
    Control: () => { const v = useStore(s => s.reflectPianoRollOnKeyboard); return <Switch value={v} onChange={useStore.getState().setReflectPianoRollOnKeyboard} label={t`Reflect piano roll on keyboard`} /> },
  },
]
