export type PageCue={bar:number;page:number}
export type PageNote={page:number;x:number;y:number;text:string}
export type SheetState={
  continuous?:boolean; partialPedal?:boolean; review?:boolean; link?:string|null; revision?:string; page:number; zoom:number; fit:'width'|'page'
  follow:boolean; lead:number; cues:PageCue[]; notes:PageNote[]
}
export const emptySheet:SheetState={page:1,zoom:1,fit:'page',follow:false,lead:0,cues:[],notes:[]}
export const maxSheetBytes=40*1024*1024
export function siblingPdf(song:string,names:string[]) {
  const stem=song.split(/[\\/]/).pop()!.replace(/\.[^.]+$/,'')
  const matches=names.filter(n=>/\.pdf$/i.test(n)&&n.slice(0,-4).toLowerCase()===stem.toLowerCase())
  const exact=matches.filter(n=>n.slice(0,-4)===stem)
  const pool=exact.length?exact:matches
  if (pool.length>1) throw Error('ambiguous')
  return pool[0]
}
export function pageAt(cues:PageCue[],starts:number[],time:number) {
  let lo=0,hi=cues.length
  while(lo<hi){
    const mid=(lo+hi)>>>1
    if ((starts[cues[mid].bar-1]??Infinity)<=time+1e-6) lo=mid+1
    else hi=mid
  }
  return lo?cues[lo-1].page:1
}
export function checkedSheet(value:unknown):SheetState {
  const s=value as SheetState
  if (!s || !Array.isArray(s.cues)||!Array.isArray(s.notes)||typeof s.follow!=='boolean'||
      !Number.isInteger(s.page)||s.page<1||!(s.zoom>=.5&&s.zoom<=3)||!(s.lead>=0&&s.lead<=3)||
      (s.link!=null&&!/^[a-f0-9]{64}$/.test(s.link))||
      !s.cues.every(c=>Number.isInteger(c.bar)&&c.bar>0&&Number.isInteger(c.page)&&c.page>0)||
      !s.notes.every(n=>Number.isInteger(n.page)&&typeof n.text==='string'&&n.x>=0&&n.x<=1&&n.y>=0&&n.y<=1)) return emptySheet
  return s
}

// Blank means all pages. Reject partial parses and avoid duplicate sheets.
export function printPages(range:string,count:number):number[]|null{
  const selected=new Set<number>()
  if(!Number.isInteger(count)||count<1)return null
  for(const part of (range.trim()||'1-'+count).split(',')){
    const match=/^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(part)
    if(!match)return null
    const from=+match[1],to=+(match[2]??match[1])
    if(from<1||to>count||to<from)return null
    for(let n=from;n<=to;n++)selected.add(n)
  }
  return [...selected]
}
