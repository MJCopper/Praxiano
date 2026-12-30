import { useState } from 'react'
import { defaultLayout, homeRowLayout, useComputerPiano } from '../../store/computerPiano'
import { getNoteName } from '../../utils/noteNames'
import { t } from '../../utils/i18n'

export function ComputerLayout() {
  const [pads,setPads]=useState<Gamepad[]>([])
  const [key,setKey]=useState('')
  const { dynamics,smartKey,layout, velocity, shiftLayer,analogId,curve,pressure } = useComputerPiano()
  const [draft, setDraft] = useState(layout)
  const pad=pads.find(p=>p.id===analogId)
  const letter=layout.includes(key)&&key?key:layout[0]
  const valid = draft.length === 22 && new Set(draft).size === 22 && [...draft].every(k => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789[]\\-='.includes(k))
  return <details>
    <summary>{t`Edit computer keyboard`}</summary>
    <p>{t`Enter 22 different letters, digits or punctuation keys in chromatic order, starting at C.`}</p>
    <input aria-label={t`Keyboard layout`} value={draft} maxLength={22} onChange={e => setDraft(e.target.value.toUpperCase())} />
    <button disabled={!valid} onClick={() => useComputerPiano.setState({ layout: draft })}>{t`Apply`}</button>
    <button onClick={() => { setDraft(defaultLayout); useComputerPiano.setState({ layout: defaultLayout }) }}>{t`Restore layout`}</button>
    <p>{t`If your keyboard blocks a number key while two letters are held, try A S D F G H J K L for the black keys. White keys stay the same.`}</p>
    <button onClick={() => setDraft(homeRowLayout)}>{t`Preview home-row black keys`}</button>
    {!valid && <p role="alert">{t`Use 22 unique keys from A–Z, 0–9, brackets, backslash, minus or equals.`}</p>}
    <p>{[...draft].map((k,i) => getNoteName(i,'english','sharp') + ' ' + k).join(' · ')}</p>
    <label><input type="checkbox" checked={shiftLayer} onChange={() => useComputerPiano.setState({ shiftLayer: !shiftLayer })} />{t`Shift plays one octave higher`}</label>
    <label>{t`Dynamics`} <select value={dynamics} onChange={e=>useComputerPiano.setState({dynamics:e.target.value as typeof dynamics})}><option value="fixed">{t`Fixed`}</option><option value="predictive">{t`Predictive`}</option><option value="random">{t`Randomised`}</option></select></label>
    <label>{t`Smart transpose shortcut`} <select value={smartKey} onChange={e=>useComputerPiano.setState({smartKey:e.target.value})}>{['Tab','Backquote','Insert'].map(k=><option key={k}>{k}</option>)}</select></label>
    <label>{t`Velocity`} {velocity} <input type="range" min="1" max="127" value={velocity}
      onChange={e => useComputerPiano.setState({ velocity: Number(e.target.value) })} /></label>
    {typeof navigator.getGamepads==='function' && <details>
      <summary>{t`Analog key pressure`}</summary>
      <p>{t`For keyboards that also expose gamepad axes or buttons. Press a key, refresh, then map its pressure source. Unavailable readings use fixed velocity.`}</p>
      <button onClick={()=>setPads(Array.from(navigator.getGamepads()).filter((p):p is Gamepad=>!!p))}>{t`Refresh devices`}</button>
      <select aria-label={t`Pressure device`} style={{maxWidth:'100%'}} value={analogId} onChange={e=>useComputerPiano.setState({analogId:e.target.value,pressure:{}})}>
        <option value="">{t`Fixed velocity`}</option>
        {analogId&&!pad&&<option value={analogId}>{analogId}</option>}
        {pads.map(p=><option key={p.index} value={p.id}>{p.id}</option>)}
      </select>
      {pad && <>
        <select aria-label={t`Physical key`} value={letter} onChange={e=>setKey(e.target.value)}>
          {[...layout].map(k=><option key={k}>{k}</option>)}
        </select>
        <select aria-label={t`Pressure source`} value={pressure[letter]??''} onChange={e=>useComputerPiano.setState({pressure:{...pressure,[letter]:e.target.value}})}>
          <option value="">{t`Fixed`}</option>
          {pad.buttons.map((_,i)=><option key={i} value={'b'+i}>{t`Button ${i+1}`}</option>)}
          {pad.axes.flatMap((_,i)=>['+','-'].map(sign=><option key={sign+i} value={sign+i}>{t`Axis ${i+1}`} {sign}</option>))}
        </select>
        <label>{t`Velocity curve`} <input type="range" min={.3} max={3} step={.1} value={curve} onChange={e=>useComputerPiano.setState({curve:+e.target.value})}/>{curve}</label>
      </>}
    </details>}
  </details>
}
