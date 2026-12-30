import { Midi } from '@tonejs/midi'
import { useMemo, useState } from 'react'
import { nameHandFromSuffix } from '../../utils/handMetadata'
import { t } from '../../utils/i18n'
import { compareNotes } from '../../practice/transcriptionMetrics'

export function pianoNotes(midi:Midi) {
  return midi.tracks.filter(track=>track.channel!==9).flatMap(track=>{
    const hand = nameHandFromSuffix(track.name) ?? undefined
    return track.notes.map(n=>({midi:n.midi,time:n.time,duration:n.duration,velocity:n.velocity,hand}))
  }).sort((a,b)=>a.time-b.time)
}

export function ReferenceMidi({notes}:{notes:Parameters<typeof compareNotes>[1]}) {
  const [reference,setReference] = useState<ReturnType<typeof pianoNotes>>([])
  const [offset,setOffset] = useState(0)
  const [status,setStatus] = useState('')
  const [busy,setBusy] = useState(false)
  const result = useMemo(()=>reference.length ? compareNotes(reference,notes,offset) : null,[notes,reference,offset])
  return <details>
    <summary>{t`Compare with reference MIDI`}</summary>
    <p>{t`Choose the same passage. Each pitch must start within 100 ms. Shift the reference to align its start. Hand errors use labelled tracks only.`}</p>
    <input type="file" accept=".mid,.midi" disabled={busy} onChange={async e=>{
      const file=e.target.files?.[0]
      if (!file) return
      setBusy(true)
      setReference([])
      setOffset(0)
      setStatus('')
      try {
        const rows=pianoNotes(new Midi(await file.arrayBuffer()))
        if (!rows.length) throw Error()
        setReference(rows)
      } catch { setStatus(t`No readable pitched notes in this MIDI file.`) }
      finally { setBusy(false) }
    }}/>
    <span role="status">{status}</span>
    {result && <>
      <label>{t`Reference shift (s)`} <input type="number" step=".01" value={offset} onChange={e=>setOffset(+e.target.value)}/></label>
      <button onClick={()=>setOffset(notes.reduce((min,n)=>Math.min(min,n.time),Infinity)-reference[0].time)}>{t`Align first notes`}</button>
      <p>{t`Matched`} {result.hits} · {t`Missed`} {result.missed} · {t`Extra`} {result.extra} · {t`Precision`} {Math.round(100*result.hits/notes.length)}% · {t`Recall`} {Math.round(100*result.hits/reference.length)}%</p>
      <p>{t`Mean absolute error (ms)`} · {t`Onset`} {result.onset??'—'} · {t`Duration`} {result.duration??'—'} · {t`Interval between attacks`} {result.rhythm??'—'} · {t`Wrong hand`} {result.hands ? result.wrongHand+'/'+result.hands : '—'}</p>
    </>}
  </details>
}
