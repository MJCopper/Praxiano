// Run with scripts/check-workspace.sh --waterfall. Readback deliberately
// synchronizes each sample. These timings are comparative, not device FPS.
import { build } from 'esbuild'
const stage = process.env.PRAXIANO_TEST_STAGE
if (!stage || stage !== process.env.TMPDIR) throw Error('Use scripts/check-workspace.sh --waterfall')
const { chromium } = await import(stage + '/node_modules/playwright-core/index.mjs')
const browser = await chromium.launch({
  executablePath: process.env.PRAXIANO_BROWSER || '/usr/bin/brave-browser',
  args: ['--disable-gpu', '--disable-background-networking'],
})
try {
  const page = await browser.newPage()
  page.on('console', m => { if (m.type() === 'error') console.error(m.text()) })
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), contents: `
      import {Application} from 'pixi.js'
      import {RollLabels} from './src/components/PianoRoll/RollLabels'
      import {BarSprites} from './src/components/PianoRoll/BarSprites'
      import {GpuWaterfall} from './src/components/PianoRoll/GpuWaterfall'
      import {StrikeLight} from './src/components/PianoRoll/StrikeLight'
      import {HitEffectsRenderer} from './src/components/PianoRoll/HitEffects'
      window.fixture = {Application,RollLabels,BarSprites,GpuWaterfall,StrikeLight,HitEffectsRenderer}
    ` },
    bundle: true, write: false, format: 'iife', platform: 'browser',
  })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  console.table(await page.evaluate(async () => {
    const {Application,RollLabels,BarSprites,GpuWaterfall,StrikeLight,HitEffectsRenderer} = window.fixture
    const results = []
    // Give the cached renderer a fully warmed opacity cache. Exclude worker
    // start-up and CPU mist generation from its timed samples.
    const opacity = []
    const source = new window.fixture.Application()
    const warm = new StrikeLight(source.stage, 0)
    warm.show(720,300,0xff7700,0x318aff,true,true)
    for (let i=0;i<33;i++) {
      warm.update(i*1000/30 + 1)
      opacity[i] = warm.haze.pixels.data.filter((_, j) => j%4 === 3)
    }
    warm.destroy()
    for (const version of [1,2]) {
      const app = new Application()
      await app.init({width:720, height:320, backgroundAlpha:0, preferWebGLVersion:version, autoStart:false, antialias:false})
      const gl = app.renderer.gl
      const draws = { drawElements: 0, drawElementsInstanced: 0 }
      const original = {}
      if (version === 2) for (const name of Object.keys(draws)) {
        original[name] = gl[name]
        gl[name] = function (...args) {
          if (gl.getParameter(gl.FRAMEBUFFER_BINDING) || app.canvas.isConnected) throw Error('Expected detached screen buffer')
          draws[name]++
          return original[name].apply(this, args)
        }
      }
      const gpu = GpuWaterfall.create(app.renderer)
      Object.assign(gl, original)
      if (gpu) {
        if (Object.values(draws).some(count => count < 4))
          throw Error('Incomplete screen buffer warm-up: '+JSON.stringify(draws))
        const startup = new Uint8Array(64*64*4)
        gl.readPixels(0,gl.drawingBufferHeight-64,64,64,gl.RGBA,gl.UNSIGNED_BYTE,startup)
        if (startup.some(value=>value)) throw Error('Startup graphics left on canvas')
        if (gpu.count || gpu.animating || gpu.moving || gl.getError() ||
            [gpu.whiteGlow,gpu.blackGlow,gpu.white,gpu.black,gpu.keys,gpu.effects].some(mesh => mesh.parent || mesh.visible || mesh.geometry.instanceCount))
          throw Error('Warm-up left live graphics')
      }
      if (!!gpu !== (version === 2)) throw Error('Wrong renderer for WebGL ' + version)
      const bars = new BarSprites()
      const line = new StrikeLight(app.stage, 0)
      app.stage.addChild(bars.whiteGlow, bars.blackGlow, bars.white, bars.black)
      const hits = new HitEffectsRenderer(app.stage)
      line.frames = opacity
      if (gpu) app.stage.addChild(gpu.line,gpu.whiteGlow,gpu.blackGlow,gpu.white,gpu.black,gpu.effects,gpu.keys)
      const pixel = new Uint8Array(4)
      const read = (x,y) => gl.readPixels(x,319-y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
      // A standard halo fades out over five pixels on all four sides.
      // An adjacent black note's light must stay below the white note.
      const drawPair = (adjacent, shift = 0) => {
        bars.begin()
        gpu?.begin(720,320,0,100,320,true)
        for (const black of adjacent ? [false,true] : [false]) {
          const x = (black ? 61 : 40) + shift, rgb = black ? 0xff6000 : 0x318aff
          if (gpu) gpu.draw(black,x,2.4,20,.4,rgb,rgb,false,2,1)
          else bars.draw(black,x,40,20,40,rgb,rgb,true,false,2,1,1)
        }
        bars.end()
        gpu?.end()
        app.render()
      }
      drawPair(false)
      for (const [x,y,dx,dy] of [[39,60,-1,0],[60,60,1,0],[50,39,0,-1],[50,80,0,1]]) {
        const fade = Array.from({length:6},(_,i) => { read(x+i*dx,y+i*dy); return pixel[3] })
        if (fade[0]<30 || fade[4]<1 || fade[4]>5 || fade[5] || fade.some((v,i)=>i && v>fade[i-1]))
          throw Error('Unexpected five-pixel falloff '+version+' '+fade)
      }
      read(59,60)
      const rim = pixel.slice()
      read(58,60)
      if (rim[3]!==255 || pixel[2]-rim[2]<95) throw Error('Weak bar rim '+version+' '+rim+' '+pixel)
      // Real keyboard layouts place most bars between pixel boundaries.
      drawPair(false,.45)
      read(59,60)
      if (pixel.some((v,i)=>Math.abs(v-rim[i])>1)) throw Error('Fractional bar softened edge '+version)
      read(40,60)
      if (pixel[3]!==255) throw Error('Fractional left edge translucent '+version)
      drawPair(true)
      read(59,60)
      // Allow a single 8-bit rounding step at the antialiased boundary.
      if (pixel.some((v,i)=>Math.abs(v-rim[i])>1)) throw Error('Neighbour halo tinted bar '+version+' '+rim+' to '+pixel)
      bars.begin()
      bars.end()
      gpu?.begin(720,320,0,100,320,true)
      gpu?.end()
      const approach = strength => {
        bars.begin()
        bars.draw(false,40,40,20,40,0x318aff,0x318aff,true,false,2,strength,1)
        bars.end()
      }
      approach(.55)
      const face = bars.white.children[0].texture
      const glow = bars.whiteGlow.children[0].texture
      const initialAlpha = bars.whiteGlow.children[0].alpha
      approach(1)
      if (bars.white.children[0].texture !== face || bars.whiteGlow.children[0].texture !== glow ||
          bars.whiteGlow.children[0].alpha <= initialAlpha || bars.white.children[0].alpha !== 1)
        throw Error('Approach must brighten only the cached halo')
      bars.begin()
      bars.end()
      const atlas = new RollLabels()
      app.stage.addChild(atlas.layer)
      for (const dpr of [1,2,3]) {
        atlas.resize(dpr)
        atlas.begin(720,200,true)
        atlas.draw('8',100,50,'bold 12px monospace','#fff','#ff0000')
        atlas.draw('8',100,195,'bold 12px monospace','#fff','#ff0000')
        atlas.draw('G',200,60,'bold 12px monospace','#fff')
        atlas.finish()
        app.render()
        read(102,55)
        if (pixel[0]<150) throw Error('Missing atlas bar '+version+' '+dpr)
        read(102,205)
        if (pixel[0]>30) throw Error('Labels painted over keyboard')
        const bright = y => {
          const pixels=new Uint8Array(20*20*4)
          gl.readPixels(190,320-y-10,20,20,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
          return pixels.some((v,i)=>i%4===1&&v>100)
        }
        if(!bright(60))throw Error('Missing note stamp')
        atlas.scroll(40)
        atlas.finish()
        app.render()
        if(bright(60)||!bright(100))throw Error('Atlas did not scroll')
      }
      atlas.destroy()
      const base = performance.now()
      for (const effects of [false,true]) {
        for (const cached of gpu ? [false,true,true,false] : [true]) {
          const times = [], total = []
          const light = cached ? line : gpu
          const strikes = cached ? hits : gpu
          if (effects) light.show(720,300,0xff7700,0x318aff,true,true)
          for (let frame=0; frame<65; frame++) {
            const start = performance.now()
            const now = base + 16*frame
            bars.begin()
            gpu?.begin(720,320,(frame%4)/100,100,320,true)
            for (let i=0;i<144;i++) {
              const x=i%24*30+4, y=Math.floor(i/24)*50
              if (cached) bars.draw(false,x,y+frame%4,20,38,0x318aff,0x318aff,true,false,2,.55,1)
              else gpu.draw(false,x,(320-y-38)/100,20,.38,0x318aff,0x318aff,false,2,1)
            }
            bars.end()
            gpu?.end()
            if (effects) {
              if (cached) line.update(frame*16)
              else gpu.drift(frame*16)
              if (frame%12===0) for (const x of [180,280,380,480])
                strikes.spawn('neonMist',x,300,0x318aff,now,20)
              strikes.update(now)
            }
            app.render()
            if (frame>=15) times.push(performance.now()-start)
            read(14,15)
            if (frame>=15) total.push(performance.now()-start)
            if (pixel[2]<60 || pixel[2]<=pixel[0]) throw Error('Missing blue bar')
            if (frame===0 || frame===3) {
              read(14,0)
              // The dark outline is opaque even when its blue channel is faint.
              if ((pixel[3]>200) !== (frame===0)) throw Error('Bar did not scroll '+pixel)
            }
          }
          if (gl.getError()) throw Error('WebGL draw failed')
          light.hide()
          strikes.clear()
          total.sort((a,b)=>a-b)
          times.sort((a,b)=>a-b)
          results.push({version,cached,effects,submitMs:times[25],medianMs:total[25],p95Ms:total[47]})
        }
      }
      if (gpu) {
        bars.begin()
        bars.end()
        gpu.begin(720,320,0,100,320,true)
        gpu.end()
        // Two white keys straddle the black key centred at x=200.
        // Both rims should light below its tip but leave its face clear.
        const whites = [.3,.5].map(x => ({ x, width:.2, black:false, rgb:0x318aff,
          left:-.2/3.1*2, right:.2/3.1*2 }))
        const black = { x:.4, width:.12, black:true, rgb:0xff6000, left:-1, right:1 }
        const keys = lights => {
          gpu.keyBatch(720,320,100,160,0,500,lights)
          app.render()
          read(200,135)
          return pixel.slice()
        }
        for (const lights of [[whites[0]], whites]) {
          if (keys(lights)[3]) throw Error('White glow crossed raised black key')
          read(200,210)
          if (!pixel[3]) throw Error('White glow missing below raised key')
        }
        const alone = keys([black])
        if (!alone[3] || keys([...whites,black]).some((c,i)=>c!==alone[i]))
          throw Error('White chord altered black key illumination')
        keys([])
        gpu.begin(720,320,0,100,320,true)
        for (let i=0; i<512; i++) gpu.draw(false,4,2.82,20,.38,0x318aff,0x318aff,false,0,1)
        gpu.draw(true,4,2.82,20,.38,0xff6000,0xff6000,false,0,1)
        gpu.end()
        app.render()
        read(14,15)
        if (pixel[2]>=pixel[0]) throw Error('Accidental must be on top')
        if (gpu.whiteGlow.visible || gpu.blackGlow.visible) throw Error('Empty glow pass submitted')
        for (let pass=0;pass<2;pass++) {
          gpu.begin(720,320,0,100,320,true)
          const first=gpu.draw(false,30,2.82,20,.38,0x318aff,0x318aff,false,2,1,'L')
          gpu.draw(false,60,2.82,20,.38,0x318aff,0x318aff,false,0,1,'R')
          gpu.end()
          if (!gpu.whiteGlow.visible) throw Error('Reused glow missing')
          if (pass===0) continue
          gpu.removeTrail(false,first)
          gpu.end()
          if (gpu.whiteGlow.visible || !gpu.white.visible) throw Error('Removed trail retained glow')
          gpu.updateNote(false,first,true,2)
          gpu.end()
          if (!gpu.whiteGlow.visible) throw Error('Missing glow on attack')
          gpu.releaseTrail(false,first,.5,false)
          gpu.end()
          if (gpu.whiteGlow.visible) throw Error('Release retained glow')
        }
        // A stationary Wait hit patches only opacity and halo on the second
        // instance. Preserve its hand marker and the neighbouring bar.
        gpu.begin(720,320,0,100,320,true)
        gpu.draw(false,30,2.82,20,.38,0x318aff,0x318aff,false,2,1)
        const offset=gpu.draw(false,90,2.82,20,.38,0x318aff,0x318aff,false,2,1,'L')
        gpu.end()
        app.render()
        read(40,15)
        const before = pixel.slice()
        read(85,15)
        const dark = pixel[2]
        gpu.updateNote(false,offset,true,2)
        gpu.end()
        app.render()
        read(85,15)
        if (pixel[2]<=dark) throw Error('Missing stationary hit')
        read(40,15)
        if (pixel.some((c,i)=>c!==before[i])) throw Error('Hit changed neighbouring bar')
        gpu.updateNote(false,offset,false,2)
        gpu.end()
        app.render()
        read(85,15)
        if (pixel[2]!==dark) throw Error('Stationary highlight stuck')
        // A song scroll moves the same instances without another begin/draw.
        gpu.advanceTime(.6)
        app.render()
        read(40,15)
        if (pixel[2]>30) throw Error('Falling bar left stale pixels')
        read(40,75)
        if (pixel[2]<70) throw Error('Falling bar did not scroll at play rate')
        // A reverse bar grows from the keys and then leaves them.
        gpu.begin(720,320,.5,100,320,true,true)
        const liveSlot=gpu.draw(false,30,0,20,1e9,0x318aff,0x318aff,true,2,1)
        gpu.draw(false,70,0,20,1e9,0x318aff,0x318aff,true,2,1)
        gpu.releaseTrail(false,liveSlot,.5,true)
        gpu.end()
        app.render()
        read(40,308)
        if (pixel[2]<70) throw Error('Missing reverse bar')
        gpu.advanceTime(.85)
        app.render()
        read(40,308)
        if (pixel[2]>30) throw Error('Reverse bar did not release')
        read(40,252)
        if (pixel[2]<70) throw Error('Reverse bar did not rise')
        gpu.removeTrail(false,liveSlot)
        gpu.end()
        app.render()
        read(80,308)
        if (pixel[2]<70) throw Error('Trail removal lost held note')
        gpu.clipAt(280)
        gpu.begin(720,320,0,100,320,true)
        gpu.draw(false,30,0,20,.6,0x318aff,0x318aff,true,2,1)
        gpu.end()
        app.render()
        read(40,290)
        if (pixel[2]>30) throw Error('Waterfall leaked over docked keys')
        read(40,270)
        if (pixel[2]<70) throw Error('Waterfall clipped above keyboard')
        gpu.clipAt(0)
        // Empty the bars and exercise expiry, velocity response and sustained
        // feedback without leaving any stale sprites on the next idle frame.
        gpu.begin(720,320,0,100,300,true)
        gpu.end()
        const at = performance.now()
        for (const pattern of ['neonGlow','mist','neonMist','glowBloom','rippleRing',
          'particleBurst','smokePlume','colorAura','starburstNova','cometTrail']) {
          gpu.spawn(pattern,200,280,0x318aff,at,20)
          gpu.update(at+100)
          app.render()
          if (!gpu.count || gl.getError()) throw Error('Failed effect ' + pattern)
          gpu.update(at+1500)
          app.render()
          if (gpu.count || gpu.effects.visible) throw Error('Leaked strike ' + pattern)
        }
        // Expire the middle of an additive batch while another strike
        // arrives. Its surviving neighbours must stay in the same places.
        gpu.spawn('colorAura',100,200,0x318aff,at,20)
        gpu.spawn('glowBloom',250,200,0x318aff,at,20)
        gpu.spawn('colorAura',400,200,0x318aff,at,20)
        gpu.update(at+20)
        app.render()
        gpu.spawn('colorAura',550,200,0x318aff,at+300,20)
        gpu.update(at+310)
        app.render()
        if (gpu.count!==3) throw Error('Mixed strike expiry failed')
        for (const x of [100,250,400,550]) {
          read(x,200)
          if ((pixel[2]>20) !== (x!==250)) throw Error('Wrong strike survived at '+x)
        }
        gpu.update(at+710)
        app.render()
        read(550,200)
        if (gpu.count!==1 || pixel[2]<20) throw Error('New strike dropped after compaction')
        gpu.update(at+1010)
        if (gpu.count || gpu.effects.visible) throw Error('Final strike did not expire')
        const brightness = velocity => {
          gpu.clear()
          gpu.spawn('glowBloom',200,280,0x318aff,at,20,false,velocity)
          gpu.update(at+130)
          app.render()
          read(200,279)
          return pixel[2]
        }
        if (brightness(15) >= brightness(120)) throw Error('Strike velocity ignored')
        gpu.clear()
        gpu.show(720,300,0xff7700,0x318aff,true,true)
        const haze = ms => {
          gpu.drift(ms)
          app.render()
          const pixels = new Uint8Array(720*12*4)
          gl.readPixels(0,40,720,12,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
          return pixels
        }
        const initial = haze(0), next = haze(1000/120), moving = haze(3000), looped = haze(15000)
        if (!initial.some((v,i)=>v!==next[i])) throw Error('Mist skipped a 120 Hz display frame')
        if (!initial.some((v,i)=>v!==moving[i]) || initial.some((v,i)=>v!==looped[i]))
          throw Error('Mist must move and return to its start after 15 seconds')
        // Keep the same renderer and texture through portrait, landscape
        // and a docked keyboard resize. Sample mist without the neon line.
        for (const [w,h,y,dpr] of [[360,780,550,2],[1600,720,380,1],[780,360,180,2],[844,390,165,1.5],[360,780,550,2]]) {
          app.renderer.resize(w,h,dpr)
          gpu.begin(w,h,0,100,y,false)
          gpu.end()
          gpu.clipAt(y)
          gpu.show(w,y,0xff7700,0x318aff,false,true)
          gpu.drift(3000)
          app.render()
          const strip = new Uint8Array(w*dpr*12*4)
          gl.readPixels(0,(h-y)*dpr+8,w*dpr,12,gl.RGBA,gl.UNSIGNED_BYTE,strip)
          const lit = Array(6).fill(0)
          for(let i=0;i<strip.length;i+=4)
            if(Math.max(strip[i],strip[i+1],strip[i+2])>3)lit[Math.floor((i/4%(w*dpr))*6/(w*dpr))]++
          if(lit.some(n=>!n))throw Error('Mist coverage '+w+'x'+h+' '+JSON.stringify(lit))
        }
        gpu.destroy()
      }
      line.destroy()
      bars.destroy()
      hits.destroy()
      app.destroy()
    }
    return results
  }))
} finally { await browser.close() }
