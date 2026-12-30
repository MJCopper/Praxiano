// Optional shell fixture benchmark. Input enters at playTouchNote so these
// measurements exclude OS touch delivery, the audio driver and scanout.
export async function profileKeyboard(page, mode) {
  const session = await page.context().newCDPSession(page)
  const events = []
  session.on('Tracing.dataCollected', ({ value }) => {
    for (const e of value) if (e.name === 'MinorGC' || e.name === 'MajorGC') events.push(e)
  })
  try {
    await session.send('HeapProfiler.collectGarbage')
    const before = await session.send('Runtime.getHeapUsage')
    await session.send('Tracing.start', { categories: 'devtools.timeline,v8', transferMode: 'ReportEvents' })
    const result = await page.evaluate(async () => {
      const frames = [], press = [], release = [], handler = []
      const byKey = { white: [], black: [], chord: [] }
      const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve(performance.now())))
      const patterns = [[60],[61],[60,61,62],[63],[64],[60,64,67]]
      const stats = samples => {
        samples.sort((a,b)=>a-b)
        const value = q => +samples[Math.ceil(samples.length*q)-1].toFixed(2)
        return { median: value(.5), p95: value(.95), max: value(1) }
      }
      let last = await frame()
      for (let i=0; i<54; i++) {
        const keys = patterns[i%patterns.length]
        for (const down of [true,false]) {
          const start = performance.now()
          for (const key of keys) window.playTestNote(key, down)
          const cost = performance.now()-start
          const next = await frame()
          const follow = await frame()
          if (i>=6) {
            handler.push(cost)
            frames.push(next-last, follow-next)
            if (down) press.push(next-start)
            else {
              release.push(next-start)
              const kind = keys.length > 1 ? 'chord' : keys[0] === 61 || keys[0] === 63 ? 'black' : 'white'
              byKey[kind].push(next-start)
            }
          }
          last = follow
        }
      }
      if (window.liveKeys.getState().midiHeldKeys.size) throw Error('Stuck key in profile')
      const surface = document.querySelector('canvas[data-waterfall]')
      const bytes = surface.width*surface.height*4
      const rows = [...document.querySelectorAll('[data-white-key-row],[data-black-key-row]')]
      const rowBytes = rows.reduce((sum,row) => sum + row.clientWidth*row.clientHeight*devicePixelRatio**2*4,0)
      return { viewport:[innerWidth,innerHeight], frameMs:stats(frames), handlerMs:stats(handler),
        pressToCallbackMs:stats(press), releaseToCallbackMs:stats(release),
        releaseP95Ms: Object.fromEntries(Object.entries(byKey).map(([k,v]) => [k,stats(v).p95])),
        estimatedRGBABytes:{surface:bytes, rows:rowBytes} }
    })
    const after = await session.send('Runtime.getHeapUsage')
    const done = new Promise(resolve => session.once('Tracing.tracingComplete',resolve))
    await session.send('Tracing.end')
    await done
    await page.waitForTimeout(1100)
    await session.send('HeapProfiler.collectGarbage')
    const settled = await session.send('Runtime.getHeapUsage')
    console.log('Keyboard profile',JSON.stringify({mode,...result, heapDeltaBytes:after.usedSize-before.usedSize,
      settledDeltaBytes:settled.usedSize-before.usedSize, gcEvents:events.length,
      longestGcMs:Math.max(0,...events.map(e=>e.dur || 0))/1000}))
  } finally { await session.detach() }
}
