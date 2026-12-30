import {SheetPanel} from './SheetPanel'
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'

export function useScoreReference() {
  const edited=useRef(false)
  const key = useStore(s => s.songKey)
  const [text,setText] = useState('')
  const [status,setStatus] = useState('')
  const storage = 'score.notes.' + key
  useEffect(() => {
    let live = true
    edited.current=false
    setText('')
    setStatus('')
    if (key) void window.electronAPI.getPrefs([storage]).then(values => {
      if (live && !edited.current) setText(values[storage] ?? '')
    }).catch(() => { if (live) setStatus(t`Could not load notes.`) })
    return () => { live=false }
  },[storage,key])
  return {key,text,setText,status,setStatus,storage,edited}
}
export function ScoreReference({state}:{state:ReturnType<typeof useScoreReference>}) {
  const {key,text,setText,status,setStatus,storage,edited}=state
  return <aside style={{display:'flex',flexDirection:'column',width:'36%',minWidth:210,gap:6,padding:6,overflow:'auto',resize:'horizontal',maxWidth:'70%'}}>
    <SheetPanel reference/>
    <textarea aria-label={t`Song notes`} placeholder={t`Song notes`} value={text}
      style={{flex:1,minHeight:80}} onChange={e => {edited.current=true;setText(e.target.value);setStatus('')}}/>
    <button disabled={!key} onClick={() => {
      void window.electronAPI.setPrefs({[storage]:text}).then(() => setStatus(t`Saved`)).catch(() => setStatus(t`Could not save notes.`))
    }}>{t`Save notes`}</button>
    <small role="status">{status}</small>
  </aside>
}
