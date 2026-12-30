import { useLayoutEffect, type RefObject, type Dispatch, type SetStateAction } from 'react'

// Preserve the lower edge when a panel grows. A dragged panel remains
// draggable and keeps its new anchor until the next size change.
export function useKeepBottomOnScreen(
  ref: RefObject<HTMLElement | null>,
  setPos: Dispatch<SetStateAction<{ x: number; y: number }>>,
  enabled: boolean,
  minY: number,
) {
  useLayoutEffect(()=>{
    const panel=ref.current
    if(!enabled||!panel)return
    let previous=0
    const keys=document.querySelector<HTMLElement>('[data-keyboard-keys]')
    const root=document.getElementById('root')
    const adjust=()=>{
      const {width,height}=panel.getBoundingClientRect()
      if(!height||!width)return
      const safe=root?getComputedStyle(root):null
      const top=Math.max(minY,parseFloat(safe?.paddingTop||'0'))
      const left=parseFloat(safe?.paddingLeft||'0')
      const right=window.innerWidth-parseFloat(safe?.paddingRight||'0')
      const edge=window.innerHeight-parseFloat(safe?.paddingBottom||'0')
      const keyboard=keys?.getBoundingClientRect()
      const bottom=keyboard?.height&&keyboard.top>top+100?Math.min(edge,keyboard.top):edge
      const delta=previous?previous-height:0
      previous=height
      setPos(p=>{
        const x=Math.max(left,Math.min(right-width,p.x))
        const y=Math.max(top,Math.min(bottom-height,p.y+delta))
        return x===p.x&&y===p.y?p:{x,y}
      })
    }
    const observer=new ResizeObserver(adjust)
    observer.observe(panel)
    if(keys)observer.observe(keys)
    window.addEventListener('resize',adjust)
    document.addEventListener('fullscreenchange',adjust)
    return ()=>{
      observer.disconnect()
      window.removeEventListener('resize',adjust)
      document.removeEventListener('fullscreenchange',adjust)
    }
  },[ref,setPos,enabled,minY])
}
