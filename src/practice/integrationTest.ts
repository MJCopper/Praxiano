import {AttackDetector} from './acoustic'
import {pageAt,siblingPdf,checkedSheet,emptySheet} from './sheets'
import {evaluateTempo,preset,validRule} from './tempoRule'
import {progressAfterTake,type LessonProgress} from './lessonProgress'
import type {TakeRecord} from './take'

export function runIntegrationTest(){
  let failed=0,total=0
  function check(ok:boolean,label:string){
    total++
    if(!ok){failed++;console.error(label)}
  }
  for(const rate of [44100,48000]){
    const hz=rate/8192
    const d=new AttackDetector(hz)
    const bins=new Float32Array(4096).fill(-105)
    const expected=new Set([69,76])
    const read=(time:number,quiet=false)=>d.frame(bins,time,expected,440,1,quiet)
    const tone=(f:number,db:number)=>{bins[Math.round(f/hz)]=db}
    check(!read(0,true).length&&!read(1500).length,'silent room')
    tone(466,-28)
    check(!read(1600).length,'neighbouring key')
    bins.fill(-105)
    tone(440,-28)
    check(read(1800).join()==='69','first chord member')
    check(!read(2000).length,'sustained note')
    tone(659.25,-28)
    check(read(2200).join()==='76','second chord member')
    bins.fill(-105)
    for(let i=0;i<25;i++)read(2300+i*16)
    tone(440,-26)
    check(read(2800).join()==='69','fresh strike')
    check(Math.abs((d.tune(bins)??0)-440)<4,'A4 calibration')
    const harmonic=new AttackDetector(hz)
    tone(220,-12)
    check(!harmonic.frame(bins,0,expected,440,1,false).length,'octave overtone')
    bins.fill(-105)
    check(d.tune(new Float32Array(4096).fill(-35))===null,'reject broadband tuning noise')
    tone(880,-18)
    check(Math.abs((d.tune(bins)??0)-440)<2,'calibrate from dominant second harmonic')
    tone(440,-38)
    const strike=()=>new AttackDetector(hz).frame(bins,0,new Set([69]),440,1,false)
    check(!strike().length,'octave above with weak fundamental leakage')
    bins.fill(-105)
    tone(440,-25)
    tone(220,-27)
    tone(660,-26)
    check(!strike().length,'lower note with strong second partial')
    check(new AttackDetector(hz).frame(bins,0,new Set([57,69]),440,1,false).includes(69),'expected octave chord')
  }
  const cues=[{bar:2,page:3},{bar:4,page:2}]
  const starts=[0,.5,2,5]
  check([0,1,5,2].map(time=>pageAt(cues,starts,time)).join()==='1,3,2,3','cue seeks and repeats')
  check(siblingPdf('Song.mid',['song.pdf','Song.PDF'])==='Song.PDF','exact match')
  check(siblingPdf('Song.mid',['SONG.pdf'])==='SONG.pdf','unique folded match')
  let ambiguous=false
  try{siblingPdf('Song.mid',['SONG.pdf','song.pdf'])}catch{ambiguous=true}
  check(ambiguous,'ambiguous siblings')
  check(checkedSheet({...emptySheet,link:'../bad'})===emptySheet,'invalid managed link')
  const take={from:0,to:8,end:'end',hand:'R',way:'practise',wait:false,ramp:true,speed:50,
    passage:{kind:'song',from:0,to:8},counts:{hit:9,missed:1,extra:0},coverage:{expected:10,unreachable:5,complete:true}} as TakeRecord
  check(validRule(preset)&&!validRule({...preset,floor:75}),'validate speed limits')
  const next=(changes:Partial<TakeRecord>)=>evaluateTempo(preset,{...take,...changes},1,0)
  check(next({}).speed===55,'exact threshold')
  check(next({speed:98}).speed===100,'cap')
  check(next({counts:{hit:9,missed:1,extra:1}}).speed===50,'extra presses')
  for(const changes of [{input:'mic' as const},{assisted:true},{unstable:true},{from:2},{wait:true,waits:4},{end:'jump' as const}])
    check(next(changes).speed===50,'no invalid promotion')
  check(evaluateTempo({...preset,decrease:5},{...take,speed:27,counts:{hit:1,missed:9,extra:0}},0,1).speed===25,'lower bound')
  const lesson:LessonProgress={step:'ramp',revision:'test',streak:1,start:0,end:8,loop:false,cue:0,speed:50,ready:false,tempoRule:preset}
  const updated=progressAfterTake(lesson,take,'a')
  check(updated.speed===55&&updated.streak===0&&!updated.ready,'checkpoint includes increased speed')
  check(progressAfterTake(updated,take,'a')===updated,'duplicate event')
  console.log('Integration checks',total-failed,'passed',failed,'failed')
  return failed
}
