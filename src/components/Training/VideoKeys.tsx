import { keyTracker } from './keyTracking'
import { useEffect, useRef, useState } from 'react'
import { buildKeyLayoutRatios, PIANO_RANGES } from '../../utils/keyLayout'
import { isBlackKey } from '../../utils/midiParser'
import { t } from '../../utils/i18n'

type Hit = { midi:number; time:number; duration:number; confidence:number }

export function seekFrame(video:HTMLVideoElement, time:number, signal:AbortSignal) {
  return new Promise<void>((resolve,reject) => {
    if (signal.aborted) return reject()
    if (video.readyState >= 2 && !video.seeking && Math.abs(video.currentTime-time)<.0001) return resolve()
    const timer = setTimeout(fail,8000)
    function clear() {
      clearTimeout(timer)
      signal.removeEventListener('abort',fail)
      video.removeEventListener('seeked',done)
      video.removeEventListener('error',fail)
    }
    function done() { clear(); resolve() }
    function fail() { clear(); reject() }
    signal.addEventListener('abort',fail)
    video.addEventListener('error',fail)
    video.addEventListener('seeked',done)
    video.currentTime = time
  })
}

export function VideoKeys({onResult}:{onResult:(hits:Hit[])=>void}) {
  const ref = useRef<HTMLVideoElement>(null)
  const task = useRef<AbortController | null>(null)
  const [url,setUrl] = useState('')
  const [track,setTrack]=useState(false)
  const [physical,setPhysical]=useState(false)
  const [size,setSize] = useState(88)
  const [shift,setShift] = useState(0)
  const [config,setConfig] = useState([0,100,93,83,65])
  const [length,setLength] = useState(30)
  const [progress,setProgress] = useState<number>()
  const [message,setMessage] = useState('')
  useEffect(() => () => { task.current?.abort(); if (url) URL.revokeObjectURL(url) },[url])
  const { min,max } = PIANO_RANGES[size]
  const [left,right,white,black,threshold] = config
  const points = buildKeyLayoutRatios(min,max).map(({x,width},i) => ({
    x:left+(right-left)*(x+width/2), y:isBlackKey(i+min) ? black : white, midi:min+i+shift*12
  }))
  async function read() {
    const video = ref.current
    if (!video || !Number.isFinite(video.duration) || task.current) return
    video.pause()
    const start = video.currentTime
    const duration = Math.min(length,video.duration-start)
    const controller = task.current = new AbortController()
    const canvas = document.createElement('canvas')
    canvas.width = 960
    canvas.height = 540
    const ctx = canvas.getContext('2d',{willReadFrequently:true})
    const register=track ? keyTracker(left,right,black) : null
    const baseline=new Map<number,number[]>()
    const hits:Hit[] = []
    const active = new Map<number,Hit>()
    setProgress(0)
    setMessage('')
    try {
      if (!ctx) throw Error()
      for (let frame=0; frame/20 < duration; frame++) {
        const time = frame/20
        await seekFrame(video,start+time,controller.signal)
        if (controller.signal.aborted) return
        ctx.drawImage(video,0,0,960,540)
        if (register) {
          const transform=register(ctx)
          if (!transform || points.some(point=>{
            const p=transform.transformPoint({x:point.x*9.6,y:point.y*5.4})
            return p.x<1 || p.x>959 || p.y<2 || p.y>538
          })) {
            setMessage(t`Tracking lost at ${time} s. Keep both keyboard ends visible, align the black row with contrasting keys or try a shorter clip. Existing notes were kept.`)
            return
          }
          ctx.save()
          ctx.setTransform(transform.inverse())
          ctx.drawImage(video,0,0,960,540)
          ctx.restore()
        }
        for (const y of [white,black].filter((v,i,a)=>a.indexOf(v)===i)) {
          const pixels = ctx.getImageData(0,Math.max(0,Math.floor(y*5.4)-2),960,5).data
          for (const point of points) {
            if (point.y !== y) continue
            const index = 4*(1920+Math.min(958,Math.max(1,Math.floor(point.x*9.6))))
            const r=pixels[index],g=pixels[index+1],b=pixels[index+2]
            let contrast = Math.max(r,g,b)-Math.min(r,g,b)
            const midi = point.midi
            if (physical) {
              // Use a small patch around each target to reject compression noise.
              const sample:number[]=[]
              for (let dy=-2;dy<=2;dy++) for (let dx=-1;dx<=1;dx++) {
                const k=index+4*(960*dy+dx)
                sample.push(.299*pixels[k]+.587*pixels[k+1]+.114*pixels[k+2])
              }
              if (!frame) { baseline.set(midi,sample);continue }
              const reference=baseline.get(midi)!
              contrast=sample.map((v,i)=>Math.abs(v-reference[i])).sort((a,b)=>a-b)[7]
              if (active.has(midi)) contrast*=1.2
            }
            if (contrast < threshold) { active.delete(midi); continue }
            let hit = active.get(midi)
            if (!hit) {
              hit = {midi,time,duration:0,confidence:0}
              active.set(midi,hit)
              hits.push(hit)
            }
            hit.duration = Math.min(duration,time+.05)-hit.time
            hit.confidence = Math.min(1,Math.max(hit.confidence,contrast/255))
          }
        }
        setProgress(Math.floor(100*time/duration))
      }
      const result = hits.filter(n => n.duration>.075)
      onResult(result)
      setMessage(result.length ? t`Review below. Percentages indicate visual contrast.` : t`No highlights found. Check alignment and contrast.`)
    } catch {
      if (!controller.signal.aborted) setMessage(t`Could not read this video.`)
    } finally {
      task.current = null
      setProgress(undefined)
      if (Number.isFinite(video.duration)) video.currentTime=start
    }
  }
  return <details className="ws-tool-panel">
    <summary>{t`Keyboard video to MIDI · experimental`}</summary>
    <label><input type="checkbox" disabled={progress!==undefined} checked={physical} onChange={()=>setPhysical(!physical)}/>{t`Physical keyboard`}</label>
    <label><input type="checkbox" disabled={progress!==undefined} checked={track} onChange={()=>setTrack(!track)}/>{t`Track small camera movements · experimental`}</label>
    {physical?<p>{t`Start on a clear frame with every key released. Align dots near the key fronts. Shadows, moving hands and camera movement can produce false notes. Review each result.`}</p>:<p>{t`Use a straight keyboard with neutral keys and coloured highlights. Align dots with key centres. Pause at the first frame to read. Results replace the notes below.`}</p>}
    <input aria-label={t`Keyboard video`} type="file" accept="video/*" disabled={progress!==undefined} onChange={e=>{
      const file=e.target.files?.[0]
      if (file) { setUrl(URL.createObjectURL(file)); setMessage('') }
    }}/>
    {url && <>
      <div style={{position:'relative',maxWidth:860}}>
        <video ref={ref} src={url} muted playsInline controls={progress===undefined} style={{display:'block',width:'100%'}}/>
        {points.map(p=><i key={p.midi} style={{position:'absolute',pointerEvents:'none',left:p.x+'%',top:p.y+'%',width:4,height:4,transform:'translate(-50%,-50%)',background:'#ff2288',borderRadius:4}}/>)}
      </div>
      {progress===undefined ? <div className="training-row">
        <select aria-label={t`Keyboard size`} value={size} onChange={e=>{setSize(+e.target.value);setShift(0)}}>
          {Object.keys(PIANO_RANGES).map(n=><option key={n}>{n}</option>)}
        </select>
        <label>{t`Octave`} <input type="range" min={-Math.floor(min/12)} max={Math.floor((127-max)/12)} value={shift} onChange={e=>setShift(+e.target.value)}/>{shift}</label>
        {[t`Left edge`,t`Right edge`,t`White row`,t`Black row`,t`Contrast`].map((label,i)=><label key={i}>{label}
          <input type="range" min={i===1?left+1:i===4?1:0} max={i===0?right-1:i===1?100:i===4?255:99} value={config[i]}
            onChange={e=>setConfig(config.map((v,j)=>j===i?+e.target.value:v))}/></label>)}
        <select aria-label={t`Duration`} value={length} onChange={e=>setLength(+e.target.value)}>
          {[10,30,60,120,300].map(n=><option key={n} value={n}>{n} s</option>)}
        </select>
        <button onClick={read}>{t`Read keys`}</button>
      </div> : <button onClick={()=>task.current?.abort()}>{t`Cancel`} · {progress}%</button>}
    </>}
    <span role="status">{message}</span>
  </details>
}
