import { create } from 'zustand'
type Mic={preview:boolean; result:string; enabled:boolean; headphones:boolean; tuning:number; sensitivity:number; status:string; level:number; calibrate:boolean}
export const useMic=create<Mic>(()=>({preview:false,result:"",enabled:false,headphones:false,tuning:440,sensitivity:1,status:'',level:0,calibrate:false}))
export const acoustic=()=>useMic.getState().enabled

// FFT magnitudes in dB. Track every key, including keys outside the cue,
// so a ringing note cannot be counted again when the next cue arrives.
export class AttackDetector {
  // Adapted from HOAI-droid/Pianooo micInput.ts (3c09a3a, GPL-3.0),
  // 2026-12-29. Keep Praxiano's dB attack thresholds and room calibration.
  private previous=new Float32Array(128).fill(-120)
  private noise=new Float32Array(128).fill(-100)
  private last=new Float64Array(128).fill(-Infinity)
  private levels=new Float32Array(128)
  private ratios=Float64Array.from({length:128},(_,n)=>2**((n-69)/12))
  constructor(private hz:number){}
  frame(bins:Float32Array,ms:number,expected:Set<number>,a4:number,sensitivity:number,quiet:boolean){
    const peak=(hz:number)=>{
      const i=Math.round(hz/this.hz)
      return i>0&&i+1<bins.length?Math.max(-120,bins[i],bins[i-1]-4,bins[i+1]-4):-120
    }
    for(let n=21;n<=108;n++){
      const f=a4*this.ratios[n]
      const base=peak(f)
      const harmonics=(peak(2*f)+peak(3*f))/2
      this.levels[n]=Math.max(base,Math.min(base+12,harmonics-3))
      if(quiet)this.noise[n]=Math.max(this.noise[n],this.levels[n])
    }
    // Compare partials in linear amplitude, allowing for stretched tuning.
    const partial=(f:number)=>{
      if(f<=20||f>=bins.length*this.hz*.95)return 0
      const center=f/this.hz
      const span=Math.max(1,center*(2**(30/1200)-1))
      let db=-120
      for(let i=Math.max(1,Math.ceil(center-span));i<=Math.min(bins.length-1,Math.floor(center+span));i++)
        db=Math.max(db,bins[i])
      return 10**(db/20)
    }
    const hits:number[]=[]
    for(let n=21;n<=108;n++){
      const level=this.levels[n]
      const old=this.previous[n]
      this.previous[n]=quiet?level:Math.max(level,old-1.8)
      if(quiet||!expected.has(n)||ms-this.last[n]<125)continue
      if(level<Math.max(-75,this.noise[n]+[20,14,9][sensitivity])||level-old<[8,5,3][sensitivity])continue
      if((n>21&&!expected.has(n-1)&&this.levels[n-1]>level+1)||(n<108&&!expected.has(n+1)&&this.levels[n+1]>level+1))continue
      if([12,19,24].some(i=>n-i>=21&&this.levels[n-i]>level+7&&!expected.has(n-i)))continue
      // Reject broad attacks and unresolved neighbouring pitches.
      const f=a4*this.ratios[n]
      if(f>=110 && !this.independent(n,f,expected,partial,bins.length*this.hz,10**((this.noise[n]+[20,14,9][sensitivity])/20)))continue
      if(![1,2,3,4,5,6,7,8].some(h=>{
        const freq=f*h
        if(freq*.055<this.hz)return false
        const db=peak(freq)
        return db>level-18 && db>peak(freq*2**(-1/12))+2 && db>peak(freq*2**(1/12))+2
      }))continue
      this.last[n]=ms
      hits.push(n)
    }
    return hits
  }
  // Pianooo accept(): test partials that a lower fundamental would add.
  // At low frequencies overlapping FFT bins cannot distinguish these reliably.
  private independent(m:number,f0:number,expected:Set<number>,peak:(f:number)=>number,nyquist:number,threshold:number){
    const own = peak(f0)
    // Only the overtone of a lower note (an octave or a twelfth below)?
    for (const [kk, low] of [[2, m - 12], [3, m - 19]] as const) {
      if (expected.has(low)) continue
      let ev = 0, cnt = 0
      for (let n = 1; n <= 2 * kk; n++) if (n % kk) { ev += peak(f0 * n / kk); cnt++ }
      ev /= cnt
      if (ev > threshold && ev > own * 0.6) return false
    }
    // The octave above played instead: our odd partials would be missing
    if (!expected.has(m + 12) && f0 * 4 < nyquist * 0.95) {
      const odd = own + peak(f0 * 3), even = peak(f0 * 2) + peak(f0 * 4)
      if (odd < even * 0.25) return false
    }
    return true
  }

  tune(bins:Float32Array){
    // Pianooo calibFrame(), adapted for dB bins and an A4 reference in Hz.
    let best=-Infinity,bestI=-1,bestBase=440
    for(const base of [220,440,880]){
      const lo=Math.max(1,Math.floor(base*420/440/this.hz))
      const hi=Math.min(bins.length-2,Math.ceil(base*460/440/this.hz))
      for(let i=lo;i<=hi;i++)if(bins[i]>best){
        best=bins[i]
        bestI=i
        bestBase=base
      }
    }
    if(bestI<1||best<=-58)return null
    // Reject broadband sound before interpolating a calibration peak.
    let noise=0,count=0
    for(let i=1;i<bins.length&&i*this.hz<=4000;i+=3){
      if(Math.abs(i-bestI)<=3)continue
      noise+=10**(bins[i]/20)
      count++
    }
    if(!count||10**(best/20)<8*noise/count)return null
    const a=bins[bestI-1],b=bins[bestI],c=bins[bestI+1]
    const d=a-2*b+c
    const offset=Number.isFinite(d)&&d<0 ? .5*(a-c)/d:0
    const f=(bestI+Math.max(-.5,Math.min(.5,offset)))*this.hz*440/bestBase
    return f>=420&&f<=460?Math.round(f*10)/10:null
  }
}
