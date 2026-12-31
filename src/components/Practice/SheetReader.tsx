import { PageControls, ScoreZoom } from './ScoreControls'
import { X, SlidersHorizontal } from 'lucide-react'
import {SheetPrint} from "./SheetPrint"
import ContinuousScore from './ContinuousScore'
import { useEffect, useRef, useState } from 'react'
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import {useCompactAndroidLayout} from '../../platform/android/runtime'
import { useSheet } from './SheetPanel'
import { checkedSheet, emptySheet, maxSheetBytes, pageAt, type SheetState } from '../../practice/sheets'
import { useStore } from '../../store'
import { useWaiting } from '../../practice/listen'
import { barOf } from '../../utils/debugTimestamp'
import { isTextEntry } from '../../utils/keyTarget'
import { t } from '../../utils/i18n'

GlobalWorkerOptions.workerSrc=worker
const api=window.electronAPI
export default function SheetReader({path,reference}:{path:string;reference:boolean}){
  const [state,set]=useState(emptySheet)
  const [doc,setDoc]=useState<PDFDocumentProxy>()
  const [review,requireReview]=useState(false)
  const [status,message]=useState('')
  const [busy,setBusy]=useState(true)
  const [tools,expand]=useState(false)
  const [draft,write]=useState('')
  const [history,undo]=useState<SheetState[]>([])
  const [reload,refresh]=useState(0)
  const [paused,pause]=useState(false)
  const [size,resize]=useState([1,1])
  const panel=useRef<HTMLDivElement>(null)
  const canvas=useRef<HTMLCanvasElement>(null)
  const current=useRef(state)
  const live=useRef(true)
  const sheet=useSheet()
  const compact=useCompactAndroidLayout()
  const [bar,setBar]=useState(1)
  function change(patch:Partial<SheetState>,remember=false){
    const prev=current.current
    if (remember) undo(h=>[...h.slice(-19),prev])
    const next={...prev,...patch}
    current.current=next
    set(next)
    if(path) void api.saveSheet(path,next).catch(()=>message(t`Document settings could not be saved.`))
  }
  useEffect(()=>{live.current=true;return ()=>{live.current=false}},[])
  useEffect(()=>{
    let active=true
    let job:ReturnType<typeof getDocument>|undefined
    setBusy(true)
    setDoc(undefined)
    requireReview(false)
    pause(false)
    write('')
    undo([])
    message('')
    async function load(){
      const stored=path?await api.sheetState(path):undefined
      if(!active)return
      const initial=stored?checkedSheet(JSON.parse(stored)):current.current
      set(initial)
      current.current=initial
      if(initial.link===null || (!path && !initial.link))return
      const bytes=await api.sheetBytes(path,initial.link)
      if(!active)return
      if(!bytes){message(t`No matching PDF. Link a private copy to this song.`);return}
      const hash=await crypto.subtle.digest('SHA-256',new Uint8Array(bytes))
      if(!active)return
      const revision=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')
      job=getDocument({data:new Uint8Array(bytes),isEvalSupported:false, useWasm:false, useSystemFonts:true})
      const pdf=await job.promise
      if(!active)return
      if(initial.revision && initial.revision!==revision){
        message(t`The PDF changed. Review its page cues and notes before following.`)
        requireReview(true)
        change({revision,page:1,follow:false,review:true})
      }else if(initial.revision!==revision || initial.page>pdf.numPages){
        change({revision,page:Math.min(initial.page,pdf.numPages)})
      }
      if(initial.review)requireReview(true)
      setDoc(pdf)
    }
    void load().catch(error=>{
      if(active)message(String(error).includes('ambiguous')?t`Multiple matching scores. Choose a PDF manually.`:t`Could not open this score. Choose an accessible, unlocked PDF up to 40 MB.`)
    }).finally(()=>{if(active)setBusy(false)})
    return ()=>{active=false;void job?.destroy().catch(()=>{})}
  },[path,reload])
  async function attach(file:File) {
    if(file.size>maxSheetBytes){message(t`Choose a PDF up to 40 MB.`);return}
    if(busy)return
    setBusy(true)
    try{
      const bytes=new Uint8Array(await file.arrayBuffer())
      const job=getDocument({data:bytes.slice(),isEvalSupported:false,useWasm:false})
      try{await job.promise}finally{await job.destroy()}
      if(!live.current)return
      const link=await api.importSheet(bytes)
      if(!live.current)return
      const next={...current.current,link}
      if(path)await api.saveSheet(path,next)
      current.current=next
      refresh(n=>n+1)
    }catch{message(t`Could not link this PDF. Check the file and available storage.`);setBusy(false)}
  }
  useEffect(()=>{
    const el=panel.current
    if(!el)return
    const observer=new ResizeObserver(()=>resize([el.clientWidth,el.clientHeight]))
    observer.observe(el)
    return ()=>observer.disconnect()
  },[])
  // Adapted from HOAI-droid/Pianooo SheetView.tsx (3c09a3a, GPL-3.0),
  // 2026-12-29. Page cues define the working set instead of scroll observers.
  const continuous=!!state.continuous
  const drawn=useRef(new Map<number,HTMLCanvasElement>())
  useEffect(()=>{
    const cache=drawn.current
    return ()=>{
      for(const c of cache.values())c.width=c.height=0
      cache.clear()
    }
  },[doc,state.fit,state.zoom,size,continuous])
  useEffect(()=>{
    const el=canvas.current
    if(continuous||!doc||!el||size[0]<2||size[1]<2)return
    const cache=drawn.current
    const visible=state.page
    const wanted=new Set([visible,visible+1,visible-1].filter(n=>n>0&&n<=doc.numPages))
    let cancelled=false
    let cancel=()=>{}
    const release=(n:number)=>{
      const c=cache.get(n)
      if(!c)return
      c.width=c.height=0
      cache.delete(n)
    }
    for(const n of cache.keys())if(!wanted.has(n))release(n)
    el.style.visibility='hidden'
    async function render(n:number){
      const page=await doc!.getPage(n)
      if(cancelled)return
      const target=el!.ownerDocument.createElement('canvas')
      try{
        const base=page.getViewport({scale:1})
        const width=(size[0]-8)/base.width
        const scale=Math.max(.01,state.zoom*(state.fit==='page'?Math.min(width,(size[1]-8)/base.height):width))
        const view=page.getViewport({scale})
        const ratio=Math.min(devicePixelRatio,Math.sqrt(4000000/(view.width*view.height)),4096/Math.max(view.width,view.height))
        const viewport=page.getViewport({scale:scale*ratio})
        const w=Math.ceil(viewport.width),h=Math.ceil(viewport.height)
        // Keep the total of both prefetched canvases within one full page.
        if(n!==visible){
          let pixels=w*h
          for(const c of cache.values())pixels+=c.width*c.height
          if(pixels>4010000)return
        }
        target.width=w
        target.height=h
        target.style.width=view.width+'px'
        target.style.height=view.height+'px'
        const task=page.render({canvas:target,viewport})
        cancel=()=>task.cancel()
        await task.promise
        if(!cancelled)cache.set(n,target)
      }finally{
        if(cache.get(n)!==target)target.width=target.height=0
        page.cleanup()
      }
    }
    async function pump(){
      for(const n of wanted){
        if(cancelled)return
        if(!cache.has(n)){
          try{await render(n)}
          catch{
            if(n!==visible)continue
            if(!cancelled)message(t`Page rendering failed. Try another PDF.`)
            return
          }
        }
        if(cancelled)return
        if(n===visible){
          const target=cache.get(n)!
          el!.width=target.width
          el!.height=target.height
          el!.style.width=target.style.width
          el!.style.height=target.style.height
          el!.getContext('2d')!.drawImage(target,0,0)
          el!.style.visibility='visible'
          release(n)
        }
      }
    }
    void pump()
    return ()=>{cancelled=true;cancel()}
  },[doc,state.page,state.fit,state.zoom,size,continuous])
  useEffect(()=>{if(!continuous)panel.current?.scrollTo(0,0)},[state.page,continuous])
  function pedal(n:number){
    const el=panel.current
    if(!el||!current.current.partialPedal){turn(n);return}
    pause(true)
    const limit=el.scrollHeight-el.clientHeight
    if(!current.current.continuous&&(n>0?el.scrollTop>=limit-1:el.scrollTop<=1)){
      turn(n)
      return
    }
    el.scrollBy({top:n*Math.max(1,el.clientHeight-Math.min(60,el.clientHeight*.2)),behavior:'smooth'})
  }
  function turn(n:number){
    if(!doc)return
    pause(true)
    const page=Math.min(doc.numPages,Math.max(1,current.current.page+n))
    if(page!==current.current.page)change({page})
  }
  useEffect(()=>{
    const win=panel.current?.ownerDocument.defaultView
    const key=(e:KeyboardEvent)=>{
      if(e.defaultPrevented||(e.target instanceof Element && e.target.closest('select,[contenteditable=true]'))||isTextEntry(e.target)||e.ctrlKey||e.altKey||e.metaKey)return
      if(e.key==='PageDown'||e.key==='PageUp'){
        e.preventDefault()
        e.stopPropagation()
        pedal(e.key==='PageDown'?1:-1)
      }
    }
    if(doc)win?.addEventListener('keydown',key,true)
    return ()=>win?.removeEventListener('keydown',key,true)
  },[doc])
  useEffect(()=>{
    if(!doc)return
    function sync(){
      const s=useStore.getState()
      const wait=useWaiting.getState()
      const time=wait.at??s.currentTime
      setBar(barOf(time,s.barStarts)??1)
      const cfg=current.current
      if(cfg.review||!cfg.follow||paused||!cfg.cues.length)return
      const lead=wait.holding||s.playbackState!=='playing'?0:cfg.lead*s.bpm/(s.originalBpm||s.bpm||1)
      const page=pageAt(cfg.cues,s.barStarts,time+lead)
      if(page!==cfg.page && page<=doc!.numPages)change({page})
    }
    sync()
    const off=useStore.subscribe((s,p)=>{if(s.currentTime!==p.currentTime||s.playbackState!==p.playbackState)sync()})
    const offWait=useWaiting.subscribe(sync)
    return ()=>{off();offWait()}
  },[doc,paused,state.follow,state.cues,state.lead])
  const page=state.page
  function tap(n:number,x:number,y:number){
    if(draft.trim()){change({notes:[...state.notes,{page:n,x,y,text:draft.trim()}]},true);write('');return}
    if(x<.2||x>.8)pedal(x<.2?-1:1)
  }
  const annotations=(n:number)=>!review&&state.notes.filter(note=>note.page===n).map((note,i)=>
    <button key={i} data-hint={t`Remove annotation`} disabled={!tools}
      style={{position:'absolute',top:note.y*100+'%',left:note.x*100+'%',transform:note.x>.5?'translateX(-100%)':'',background:'#ffeb95',color:'#27211b',maxWidth:'50%',whiteSpace:'normal'}}
      onClick={()=>change({notes:state.notes.filter(v=>v!==note)},true)}>{note.text}{tools?' ×':''}</button>)
  return <section data-sheet-reader style={{display:'flex',flexDirection:'column',background:'var(--bg-panel,#15171b)',color:'var(--text-default)',height:'100%',minHeight:0,flex:1,overflow:'hidden',fontSize:12}}>
    <div className="score-controls">
      {doc&&<button aria-label={t`PDF tools`} data-hint={t`PDF tools`} aria-expanded={tools} onClick={()=>expand(!tools)}><SlidersHorizontal size={17}/></button>}
      {!doc&&<strong>{t`Sheet music`}</strong>}
      {doc&&<PageControls page={page} total={doc.numPages} turn={turn}/>}
      {doc&&<ScoreZoom pdf value={state.zoom} change={zoom=>change({zoom})}/>}
      {!reference&&<button className="score-close" aria-label={t`Close`} onClick={()=>useSheet.setState({open:false})}><X size={18}/></button>}
    </div>
    <div hidden={!!doc&&!tools} className="score-tools" style={{maxHeight:doc?'45%':'90%'}}>
      {doc&&<>
        <button onClick={()=>change({fit:state.fit==='width'?'page':'width',zoom:1})}>{state.fit==='width'?t`Fit page`:t`Fit width`}</button>
        <SheetPrint doc={doc} page={page}/>
        <button aria-pressed={continuous} onClick={()=>change({continuous:!continuous,partialPedal:!continuous})}>{t`Continuous scroll`}</button>
        <button aria-pressed={!!state.partialPedal} onClick={()=>change({partialPedal:!state.partialPedal})}>{t`Overlapping pedal turns`}</button>
        {!review&&!!state.cues.length&&<button aria-pressed={state.follow&&!paused} onClick={()=>{change({follow:paused||!state.follow});pause(false)}}>{paused?t`Resume follow`:t`Follow`}</button>}
      </>}
      {!reference&&<>
        {!compact&&<button aria-pressed={sheet.split} onClick={()=>useSheet.setState({split:!sheet.split})}>{t`Split`}</button>}
        {!compact&&sheet.split&&<input aria-label={t`Sheet height`} type="range" min="25" max="75" value={sheet.height} onChange={e=>useSheet.setState({height:+e.target.value})}/>}
      </>}
      {busy?t`Opening…`:<>
        <label>{t`Link a private PDF copy`} <input type="file" accept=".pdf,application/pdf" onChange={e=>{const file=e.target.files?.[0];if(file)void attach(file);e.target.value=''}}/></label>
        <button onClick={()=>{change({link:null});refresh(n=>n+1)}}>{t`Unlink`}</button>
        <button onClick={()=>{change({link:undefined});refresh(n=>n+1)}}>{t`Find matching PDF`}</button>
      </>}
      {doc&&<>
        <button onClick={()=>change({cues:[...state.cues.filter(c=>c.bar!==bar),{bar,page}].sort((a,b)=>a.bar-b.bar)},true)}>{t`Map bar ${bar} to page ${page}`}</button>
        <label>{t`Lead (s)`} <input type="number" style={{width:55}} min={0} max={3} step={.1} value={state.lead} onChange={e=>change({lead:Math.max(0,Math.min(3,+e.target.value))})}/></label>
        {state.cues.map(c=><button key={c.bar} data-hint={t`Remove cue`} onClick={()=>change({cues:state.cues.filter(x=>x!==c)},true)}>{c.bar} → {c.page} ×</button>)}
        <input aria-label={t`Annotation`} placeholder={t`Type a note, then tap the page`} maxLength={240} value={draft} onChange={e=>write(e.target.value)}/>
        <button disabled={!history.length} onClick={()=>{const old=history.at(-1)!;change({notes:old.notes,cues:old.cues});undo(history.slice(0,-1))}}>{t`Undo`}</button>
      </>}
    </div>
    {review&&doc&&<div className="score-tools">
      {t`This document changed. Keep the previous page cues and annotations?`}
      <button onClick={()=>{change({review:false,cues:state.cues.filter(c=>c.page<=doc.numPages),notes:state.notes.filter(n=>n.page<=doc.numPages)});requireReview(false);message('')}}>{t`Keep`}</button>
      <button onClick={()=>{change({review:false,cues:[],notes:[]},true);requireReview(false);message('')}}>{t`Clear`}</button>
    </div>}
    {status&&<small role="status">{status}</small>}
    <div ref={panel} onWheel={()=>pause(true)} onTouchMove={()=>pause(true)} style={{overflow:'auto',flex:1,minHeight:0,touchAction:'pan-x pan-y',overscrollBehavior:'contain'}}>
      {doc&&(continuous?<ContinuousScore doc={doc} panel={panel} page={page} size={size} fit={state.fit} zoom={state.zoom}
        onScrollPage={n=>{pause(true);change({page:n})}} onTap={tap} overlay={annotations}/>:
        <div style={{position:'relative',width:'max-content',margin:'auto'}}>
          <canvas ref={canvas} style={{display:'block'}} onClick={e=>{
            const r=e.currentTarget.getBoundingClientRect()
            tap(page,(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height)
          }}/>
          {annotations(page)}
        </div>)}
    </div>
  </section>
}
