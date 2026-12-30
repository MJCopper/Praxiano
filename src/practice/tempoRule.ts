import { RAMP_WAIT_SEC_OK, RAMP_WAITS_OK, type TakeRecord } from './take'
export const preset={start:50,target:100,threshold:90,increase:5,rounds:2,failures:2,decrease:0,floor:25}
export type TempoRule=typeof preset
export function validRule(rule:TempoRule|undefined|null):rule is TempoRule {
  if(!rule)return false
  return (Object.keys(preset) as (keyof TempoRule)[]).every(k=>Number.isInteger(rule[k])) &&
    rule.floor>=25 && rule.floor<=rule.start && rule.start<=rule.target && rule.target<=100 &&
    rule.threshold>=50 && rule.threshold<=100 && rule.increase>=1 && rule.increase<=25 &&
    rule.rounds>=1 && rule.rounds<=5 && rule.failures>=2 && rule.failures<=5 && rule.decrease>=0 && rule.decrease<=25
}
export function evaluateTempo(rule:TempoRule,take:TakeRecord,streak:number,failures:number){
  const {hit,missed,extra}=take.counts
  const total=hit+missed+extra
  const idle={speed:take.speed,streak:0,failures:0,ready:false}
  if(!take.ramp||take.way!=='practise'||take.input==='mic'||take.assisted||take.unstable ||
    !take.coverage?.complete||!take.coverage.expected||hit+missed<take.coverage.expected||
    !take.passage||take.passage.kind==='section'||take.from>take.passage.from+1e-6||
    take.end!==(take.passage.kind==='loop'?'loop':'end')||!total)return {...idle,outcome:'ineligible' as const}
  const delayed=take.wait&&((take.delayedCues??take.waits)>RAMP_WAITS_OK||(take.delayedCueSeconds??take.waitSec)>RAMP_WAIT_SEC_OK)
  if(delayed||hit*100<rule.threshold*total){
    if(rule.decrease && failures+1>=rule.failures && take.speed>rule.floor)
      return {...idle,speed:Math.max(rule.floor,take.speed-rule.decrease),outcome:'slower' as const}
    return {...idle,failures:failures+1,outcome:delayed?'delay' as const:'below' as const}
  }
  if(streak+1<rule.rounds)return {...idle,streak:streak+1,outcome:'qualified' as const}
  if(take.speed>=rule.target)return {...idle,streak:rule.rounds,ready:true,outcome:'qualified' as const}
  return {...idle,speed:Math.min(rule.target,take.speed+rule.increase),outcome:'raised' as const}
}
