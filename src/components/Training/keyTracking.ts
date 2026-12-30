// Register two textured patches against the first frame, never against a
// previously resampled frame. Canvas coordinates are always 960 by 540.
export function keyTracker(left:number,right:number,row:number) {
  const y=Math.max(25,Math.min(514,Math.round(row*5.4)))
  const span=(right-left)*9.6
  const anchors=[.15,.85].map(f=>({
    x:Math.round(left*9.6+span*f), dx:0,dy:0, reference:[] as number[]
  }))
  return (ctx:CanvasRenderingContext2D) => {
    if (span<200) return null
    for (const a of anchors) {
      const x=a.x+a.dx, top=y+a.dy
      if (x<28 || x>931 || top<24 || top>515) return null
      const data=ctx.getImageData(x-28,top-24,57,49).data
      const sample=(i:number,j:number)=>data[4*((24+j)*57+28+i)+1]
      if (!a.reference.length) {
        for(let j=-16;j<=16;j+=2) for(let i=-20;i<=20;i+=2) a.reference.push(sample(i,j))
        if(Math.max(...a.reference)-Math.min(...a.reference)<50) return null
        continue
      }
      let best=Infinity,dx=0,dy=0
      for(let v=-8;v<=8;v++) for(let u=-8;u<=8;u++) {
        let error=0,k=0
        for(let j=-16;j<=16;j+=2) for(let i=-20;i<=20;i+=2)
          error+=Math.abs(a.reference[k++]-sample(i+u,j+v))
        const score=error/k+.35*Math.hypot(u,v)
        if(score<best) { best=score; dx=u; dy=v }
      }
      if(best>35) return null
      a.dx+=dx
      a.dy+=dy
    }
    const [l,r]=anchors
    const a=1+(r.dx-l.dx)/(r.x-l.x), b=(r.dy-l.dy)/(r.x-l.x)
    if(Math.abs(a-1)>.12 || Math.abs(b)>.12) return null
    return new DOMMatrix([a,b,-b,a,l.x+l.dx-a*l.x+b*y,y+l.dy-b*l.x-a*y])
  }
}
