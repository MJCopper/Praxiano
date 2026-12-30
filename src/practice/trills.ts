import { create } from 'zustand'
import { useEffect } from 'react'
import { useStore } from '../store'

export const useTrills=create<{song:string;bars:number[];error:boolean}>(()=>({song:'',bars:[],error:false}))
export function useLoadTrills() {
  const song=useStore(s=>s.songKey)
  useEffect(()=>{
    let live=true
    useTrills.setState({song:'',bars:[],error:false})
    if (!song) return
    const key='practice.trills.'+song
    void window.electronAPI.getPrefs([key]).then(data=>{
      if (live) useTrills.setState({song,bars:Array.isArray(data[key]) ? data[key].filter(Number.isInteger) : []})
    }).catch(()=>{if(live) useTrills.setState({error:true})})
    return ()=>{live=false}
  },[song])
}
export function toggleTrill(bar:number) {
  const {song,bars}=useTrills.getState()
  if (!song || song!==useStore.getState().songKey) return
  const next=bars.includes(bar)?bars.filter(n=>n!==bar):[...bars,bar]
  useTrills.setState({bars:next})
  void window.electronAPI.setPrefs({['practice.trills.'+song]:next}).catch(()=>{
    if (useTrills.getState().bars===next) useTrills.setState({bars,error:true})
  })
}
