import { useEffect, useRef, useState } from 'react'
import { Midi } from '@tonejs/midi'
import { convertForeignFileToMidiBuffer } from '../../utils/foreignFormatImport'
import { useStore } from '../../store'
import { openSongByPath } from '../../utils/queueControl'
import { t } from '../../utils/i18n'

type Mode = 'letters' | 'score' | 'piano' | 'mixed'
interface Result { bytes: Uint8Array; name: string; notes: number; duration: number }

export function RecognitionImport({ onText,onReview }: { onReview?:(midi:Midi)=>void; onText?: (text:string) => void }) {
  const api = window.electronAPI.recognition
  const [available,setAvailable] = useState<Record<Mode,boolean>>()
  const [busy,setBusy] = useState(false)
  const [pages,setPages] = useState('')
  const [results,setResults] = useState<Result[]>([])
  const [message,setMessage] = useState('')
  const active = useRef(0)
  useEffect(() => {
    if (!api) return
    let live = true
    void api.available().then(found => { if (live) setAvailable(found) }).catch(console.error)
    return () => { live = false; active.current++; api.cancel() }
  },[api])
  if (!api || !available || (onText ? !available.letters : !available.score && !available.piano)) return null
  async function run(mode: Mode) {
    if (busy || !api) return
    const id = ++active.current
    setBusy(true)
    setMessage('')
    setResults([])
    try {
      const files = await api.open(mode,pages)
      if (id !== active.current || !files?.length) return
      if (mode === 'letters') {
        onText?.(new TextDecoder().decode(files[0].bytes))
        return
      }
      const converted: Result[] = []
      for (const file of files) {
        const bytes = mode === 'score' ? new Uint8Array(await convertForeignFileToMidiBuffer(file.bytes,'musicxml')) : file.bytes
        if (id !== active.current) return
        const midi = new Midi(bytes)
        const notes = midi.tracks.reduce((total,track) => total+track.notes.length,0)
        if (notes) converted.push({bytes,name:file.name,notes,duration:midi.duration})
      }
      setResults(converted)
      if (!converted.length) setMessage(t`No notes detected.`)
    } catch {
      if (id === active.current) setMessage(t`Local recognition failed. Check the file format and installed tool.`)
    } finally { if (id === active.current) setBusy(false) }
  }
  async function save(result: Result) {
    setBusy(true)
    try {
      const path = await window.electronAPI.saveExport('',useStore.getState().libraryFolder,'Transcription-' + Date.now() + '.mid',result.bytes)
      setMessage(path)
      const opened=await openSongByPath(path,false)
      if (opened==='failed') setMessage(t`Saved to ${path}. Could not open the new file.`)
    } catch { setMessage(t`Could not save or open the result.`) }
    finally { setBusy(false) }
  }
  return <>
    <div className="training-row">
      {busy ? <button onClick={() => { active.current++; api.cancel(); setBusy(false) }}>{t`Cancel importing`}</button>
        : onText ? <button onClick={() => run('letters')}>{t`Read image with Tesseract`}</button> : <>
          {available.score && <>
            <input aria-label={t`PDF pages`} style={{width:130}} placeholder={t`All pages or 1-3`} value={pages} onChange={e => setPages(e.target.value.trim())} />
            <button disabled={!!pages && !/^[1-9]\d{0,3}(-[1-9]\d{0,3})?$/.test(pages)} onClick={() => run('score')}>{t`PDF or scan · Audiveris`}</button>
          </>}
          {available.mixed && <button onClick={()=>run('mixed')}>{t`Isolate piano · Demucs + Basic Pitch`}</button>}
          {available.piano && <button onClick={() => run('piano')}>{t`Polyphonic audio · Basic Pitch`}</button>}
        </>}
    </div>
    {results.length > 0 && <small>{t`Save a copy and review it in the note editor before practising.`}</small>}
    {results.map(item => <div className="training-row" key={item.name}><button disabled={busy} onClick={() => save(item)}>
      {item.name} · {t`${item.notes} notes · ${Math.round(item.duration)} s · Save and open`}
    </button>{onReview && <button disabled={busy} onClick={()=>onReview(new Midi(item.bytes))}>{t`Review as piano notes`}</button>}</div>)}
    <span role="status">{message}</span>
  </>
}
