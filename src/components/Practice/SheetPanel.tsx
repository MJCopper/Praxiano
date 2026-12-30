import { lazy, Suspense } from 'react'
import { create } from 'zustand'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'

export const useSheet=create(()=>({open:false,split:false,height:50}))
const Reader=lazy(()=>import('./SheetReader'))
export function SheetPanel({reference=false}:{reference?:boolean}){
  const path=useStore(s=>s.midi?._filePath)
  const key=useStore(s=>s.songKey)
  return <Suspense fallback={<span>{t`Loading reader…`}</span>}>
    <Reader key={JSON.stringify([path,key])} path={path||''} reference={reference}/>
  </Suspense>
}
