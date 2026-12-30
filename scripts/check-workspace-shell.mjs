import { build } from 'vite'
import { readFileSync, readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import pkg from '@tonejs/midi'
const { Midi } = pkg
const tmp = process.env.PRAXIANO_TEST_STAGE
if (!tmp || tmp !== process.env.TMPDIR) throw Error('Use scripts/check-workspace.sh --shell')
const song = new Midi()
const tr = song.addTrack()
tr.addNote({ midi: 60, time: 0, duration: 0.6 })
const base64 = Buffer.from(song.toArray()).toString('base64')
const exercise = new Midi()
for (const [index, hand] of ['LH', 'RH'].entries()) {
  const track = exercise.addTrack()
  track.name = 'Piano ' + hand
  track.channel = index
  // Include sustained notes in previews to expose shading along the full bar.
  const sustained = process.env.PRAXIANO_PREVIEW
  for (let i = 0; i < 32; i += sustained && i >= 8 ? 8 : 1)
    for (const degree of sustained ? [0, 3, 7] : [0, 4, 7])
      track.addNote({ midi: 48 + index * 12 + degree, time: i * 0.25, duration: sustained && i >= 8 ? 1.96 : 0.21 })
}
const code = `
import '/src/index.css'
import React from 'react'
import {createRoot} from 'react-dom/client'
const android = location.hash === '#android'
if (android) {document.documentElement.classList.add('praxiano-android');await import('/src/platform/android/android.css')}
window.electronAPI=new Proxy({
syncLocal:async (action,input)=>action==='meta'&&input.key==='config'
 ? JSON.stringify({url:'https://sync.invalid',folder:'',paused:true,wifi:true,progressOnly:false}) : null,
nativeSoundfontPaths:async id=>[id],
connectNativeAudio:async()=>{
 const {port1,port2}=new MessageChannel()
 port1.onmessage=({data})=>{
  if(data.t==='start')window.testBank=data.soundfonts[0]
  if(data.t==='call'&&data.m==='setExclusive')window.testExclusive=data.a[0]
  if(data.t==='start')port1.postMessage({t:'started',status:{deviceName:'Test Windows Audio',mode:'shared',rate:48000,bufferFrames:256}})
  if(data.t==='stop')port1.postMessage({t:'stopped'})
 }
 window.postMessage('praxiano-audio-port','*',[port2])
 return {ok:true}
},
vst:android?undefined:{onLatency:()=>()=>{},onExit:()=>()=>{},available:async()=>true,open:()=>new Promise(resolve=>{window.finishOpening=()=>resolve('Test Piano')}),command:cmd=>{if(cmd==='editor')window.instrumentCommand=cmd},scan:async()=>[]}, i18nBoot:()=>null,getZoom:async()=>({percent:100,steps:[90,100,110],max:110}),getPrefs:async()=>({pianoLayout:{desktop:{open:true,pinned:false}},tours:{firstLaunch:true,firstSong:true,practice:true}}),getUpdateInfo:async()=>({mode:'manual'}),getSoundfontState:async()=>({extra:[]}),getAppVersion:()=> '2',getVersions:async()=>[],listSoundfonts:async()=>[],getPlatform:()=> android?'android':'win32',getSoundfonts:async()=>[],onOpenWithFile:()=>{},onSaveBeforeClose:()=>{},setPrefs:async()=>{},lessonCheckpoints:async paths=>Array.isArray(paths)&&paths.includes('Pop/Exercise - Easy.mid')?[{path:'Pop/Exercise - Easy.mid',progress:{step:'right',speed:75}}]:[],practiceDashboard:async()=>({takes:[],attempts:[]}),
listLibraryFolders:async()=>[],statFiles:async paths=>paths.map(path=>({path,mtime:1,size:10})),
loadMidiFromPath:async path=>({filePath:path,fileName:'test.mid',base64:'${base64}'}),
catalogue:async ({write})=>(write||[]).map((r,i)=>({...r,id:i,title:'A very long title that should wrap onto several lines if necessary',category:'Pop',level:r.path.endsWith('Easy.mid')?1:0,group:'one',progress:{count:0,passes:0}}))
},{get:(o,k)=>o[k]||(['vst','native','video','nativeAudio','nativeMidi','audio','updates','onboarding'].includes(k)?undefined:(()=>Promise.resolve(null)))})
const {useStore,libraryRestored}=await import('/src/store')
await libraryRestored
window.store=useStore
window.computer=await import('/src/store/computerPiano.ts')
const {parseMidiBuffer}=await import('/src/utils/midiParser')
const {enterPractice,leavePractice,usePractice}=await import('/src/practice/practiceMode')
window.testPractice=usePractice
const {useSoundfontState}=await import('/src/hooks/useSoundfonts')
window.testStudio=()=>useSoundfontState.setState({samplesStatus:'ready',extra:[
  {name:'Long imported concert piano sound set for stereo playback',id:'test.sf2',sizeMB:112,custom:true,downloaded:true},
  {name:'Sample library',id:'test2.sf2',sizeMB:78,downloaded:false}
]})
window.showTestSong=()=>{
 const source=Uint8Array.from(atob('${Buffer.from(exercise.toArray()).toString('base64')}'),c=>c.charCodeAt(0))
 const song=parseMidiBuffer(source.buffer,'A long test title for the two hand dense chord exercise.mid')
 song._handsApproved=true
 for(const [index,track] of song.tracks.entries())for(const note of track.notes)note.hand=index===0?'L':'R'
 useStore.setState({practiceModeEnabled:true,practiceWaitOnEntry:true,practiceAutoStartWait:false})
 useStore.getState().setMidi(song)
}
window.startTestPractice=()=>enterPractice(true)
window.endTestPractice=leavePractice
const {startWaiting}=await import('/src/practice/waiting')
const {currentMatcher,useWaiting}=await import('/src/practice/listen')
const {playTouchNote}=await import('/src/hooks/useMidiInput')
window.checkWaitScroll=async()=>{
 const s=useStore.getState()
 useStore.setState({bpm:s.originalBpm*0.5})
 if(!startWaiting())throw Error('Wait did not start')
 const wait=useWaiting.getState()
 const keys=[...new Set(wait.step.map(i=>currentMatcher().expected[i].midi))]
 const press=key=>{playTouchNote(key,true);playTouchNote(key,false)}
 if(keys.length<2)throw Error('Expected a chord, got '+keys)
 const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
 await frame();await frame()
 const cues=[...document.querySelectorAll('.praxiano-wait-pulse')]
 if(!cues.length || cues.some(el=>{
   const style=getComputedStyle(el)
   return style.pointerEvents!=='none'||style.boxShadow==='none'||!style.backgroundImage.includes('radial-gradient')
 }))throw Error('Missing Wait cue glow or glow intercepts input')
 if(window.capturePulse){
   const animations=cues.flatMap(el=>el.getAnimations())
   for(const animation of animations){animation.pause();animation.currentTime=750}
   await frame()
   await window.capturePulse()
   for(const animation of animations)animation.play()
 }
 const top=()=>document.querySelector('[data-loop-end]')?.getBoundingClientRect().top
 const first=top()
 if(!Number.isFinite(first))throw Error('Missing loop marker')
 const spawn=HitEffectsRenderer.prototype.spawn
 let sustained=0
 HitEffectsRenderer.prototype.spawn=function(...args){
   if(args[6]===true)sustained++
   return spawn.apply(this,args)
 }
 press(61)
 for(const key of keys.slice(0,-1))playTouchNote(key,true)
 await frame();await frame()
 await new Promise(resolve=>setTimeout(resolve,420))
 if(!sustained)throw Error('No sustained strike while holding a partial Wait chord')
 if(window.captureHeld)await window.captureHeld()
 for(const key of keys.slice(0,-1))playTouchNote(key,false)
 const atRelease=sustained
 await new Promise(resolve=>setTimeout(resolve,250))
 HitEffectsRenderer.prototype.spawn=spawn
 if(sustained!==atRelease)throw Error('Sustained strikes continued after release')
 await frame();await frame()
 if(useWaiting.getState().at!==wait.at||top()!==first)throw Error('Wrong key or partial chord advanced the roll')
 const start=performance.now()
 press(keys.at(-1))
 const next=useWaiting.getState().at
 if(!(next>wait.at))throw Error('Chord did not advance Wait: '+keys)
 const points=new Set()
 while(performance.now()-start<800){await frame(); points.add(top())}
 const last=top()
 if(points.size<4||!(last>first)||useWaiting.getState().at!==next)throw Error('Wait failed to scroll then hold '+JSON.stringify([first,last,[...points]]))
 await frame();await frame()
 if(top()!==last)throw Error('Waterfall moved past the next cue')
 return points.size
}
const {useMidiSettings}=await import('/src/store/midiSettings')
window.mockInstrument=(active,connected=active,loading=false)=>{
 useStore.setState({audioEngine:'external'})
 useMidiSettings.setState({vstMode:active,externalOutput:active?'vst3:test':'',externalConnected:connected,vstLoading:loading})
}
const {default:App}=await import('/src/App')
const {HitEffectsRenderer}=await import('/src/components/PianoRoll/HitEffects')
const {Container}=await import('pixi.js')
const {StrikeLight}=await import('/src/components/PianoRoll/StrikeLight')
window.effectsFixture={HitEffectsRenderer,Container,StrikeLight}
const {useTraining}=await import('/src/practice/training')
useStore.setState({settingsPanelOpen:!android,libraryFolder:android?null:'Pop',libraryFiles:['Simple','Easy'].map(name=>({path:'Pop/Exercise - '+name+'.mid',name}))})
useTraining.setState({open:true})
let mobile
if(android){
const {installTouchKeyboard}=await import('/src/platform/android/touchKeyboard')
installTouchKeyboard()
const {default:Transport,AndroidControls:Controls,AndroidOctaveControls:OctaveControls}=await import('/src/platform/android/AndroidTransport')
const {default:Library}=await import('/src/platform/android/AndroidLibrary')
const {default:Tracks}=await import('/src/platform/android/AndroidTracks')
mobile={Transport,Controls,OctaveControls,Library,Tracks,Lifecycle:()=>null}
}
createRoot(document.getElementById('root')).render(React.createElement(App,{mobile}))
`
await build({
  configFile: false,
  publicDir: false,
  esbuild: { jsx: 'automatic' },
  logLevel: 'error',
  worker: { rollupOptions: { output: { inlineDynamicImports: true } } },
  resolve: { alias: { path: process.cwd() + '/src/platform/android/path.ts' } },
  plugins: [
    {
      name: 'smoke',
      resolveId(id) {
        if (id === 'virtual:smoke') return process.cwd() + '/src/__test.tsx'
      },
      load(id) {
        if (id.endsWith('__test.tsx')) return code
      },
    },
  ],
  define: { __APP_VERSION__: '"2"', __NEXT_VERSION__: '"2"' },
  build: {
    minify: false,
    target: 'esnext',
    publicDir: false,
    outDir: tmp + '/web',
    rollupOptions: { input: 'virtual:smoke', output: { entryFileNames: 'index.js' } },
  },
})
const server = createServer((req, res) => {
  if (req.url === '/favicon.ico') {
    res.writeHead(204)
    res.end()
    return
  }
  if (req.url === '/') {
    res.setHeader('Content-Type', 'text/html')
    res.end(
      readdirSync(tmp + '/web/assets')
        .filter((f) => f.endsWith('.css'))
        .map((f) => '<link rel="stylesheet" href="/assets/' + f + '">')
        .join('') + '<div id="root"></div><script type="module" src="/index.js"></script>',
    )
    return
  }
  if (!/^\/(index\.js|assets\/[\w.-]+\.(css|js|woff2?|svg|png))$/.test(req.url)) {
    res.writeHead(404)
    res.end()
    return
  }
  try {
    res.setHeader(
      'Content-Type',
      req.url.endsWith('css') ? 'text/css' : req.url.endsWith('woff2') ? 'font/woff2' : 'text/javascript',
    )
    res.end(readFileSync(tmp + '/web' + req.url))
  } catch {
    res.writeHead(404)
    res.end()
  }
}).listen(0, '127.0.0.1')
server.unref()
const { chromium } = await import(tmp + '/node_modules/playwright-core/index.mjs')
const browser = await chromium.launch({
  executablePath: process.env.PRAXIANO_BROWSER || '/usr/bin/brave-browser',
  args: ['--disable-gpu', '--disable-background-networking'],
})
try {
  for (const android of [false, true]) {
    const page = await browser.newPage(
      android
        ? { hasTouch: true, viewport: { width: 812, height: 375 } }
        : {
            userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
            hasTouch: true,
            viewport: { width: 1440, height: 820 },
          },
    )
    const errors = []
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.stack?.slice(0, 500))
    })
    page.on('console', (m) => {
      if (m.type() === 'error') console.log(m.text().slice(0, 180))
    })
    await page.goto('http://127.0.0.1:' + server.address().port + (android ? '#android' : ''))
    page.setDefaultTimeout(10000)
    const click = async (name) =>
      page
        .locator('.ws-player-nav:visible, .training-panel')
        .getByRole('button', { name, exact: true })
        .first()
        .click()
    await page.locator('.ws-hero').waitFor()
    await page.locator('.sync-indicator:visible').first().click()
    const syncSettings = page.getByRole('dialog', { name: 'Settings', exact: true })
    await syncSettings.getByRole('button', { name: 'Resume sync' }).waitFor()
    await syncSettings.getByRole('button', { name: 'Close', exact: true }).click()
    await syncSettings.waitFor({ state: 'hidden' })
    await page.evaluate(() => {
      const { HitEffectsRenderer, Container } = window.effectsFixture
      const stage = new Container()
      const effects = new HitEffectsRenderer(stage)
      const layer = stage.children[0]
      const random = Math.random
      const check = (ok, label) => {
        if (!ok) throw Error(label)
      }
      try {
        const light = new window.effectsFixture.StrikeLight(stage, 1)
        for (const neon of [false, true]) {
          light.show(812, 200, 0x2288ff, 0xff8800, neon, true)
          const [, line, veil] = stage.children
          light.update(0)
          const canvas = veil.texture.source.resource
          const opacity = () => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.filter((_, i) => i % 4 === 3)
          const first = opacity()
          light.update(1000)
          const second = opacity()
          check(second.some((v, i) => v > first[i] + 5) && second.some((v, i) => v < first[i] - 5), 'Mist evolves locally')
          check(veil.x === 0 && veil.width === 812 && line.x === 0 && line.y === 200, 'Mist stays aligned')
          // After 300 ms the same wisps should be closer to their old
          // positions shifted upwards than to a downwards shift.
          let up = 0, down = 0
          const shift = 3 * canvas.width
          for (let t = 0; t < 15000; t += 1500) {
            light.update(t)
            const before = opacity()
            light.update(t + 300)
            const after = opacity()
            for (let i = shift; i < before.length - shift; i++) {
              up += Math.abs(before[i] - after[i - shift])
              down += Math.abs(before[i] - after[i + shift])
            }
          }
          check(up < down * 0.8, 'Mist must rise rather than oscillate in place')
          light.update(14999)
          const last = opacity()
          light.update(15000)
          check(opacity().every((v, i) => v === first[i]), 'Mist repeats at 15 seconds')
          check(last.every((v, i) => Math.abs(v - first[i]) < 16), 'Mist has no jump at loop boundary')
          light.hide()
          check(!light.moving && !veil.visible, 'Hidden mist stopped')
        }
        light.show(812, 200, 0x2288ff, 0xff8800, true, false)
        check(!light.moving && stage.children.length === 2, 'Neon alone has no mist')
        light.destroy()
        check(stage.children.length === 1, 'Strike cleanup')
        Math.random = () => 0.5
        for (const [pattern, count, end] of [
          ['neonGlow', 2, 430],
          ['mist', 3, 910],
          ['neonMist', 5, 910],
          ['glowBloom', 1, 280],
          ['rippleRing', 3, 610],
          ['particleBurst', 6, 450],
          ['smokePlume', 3, 995],
          ['colorAura', 1, 650],
          ['starburstNova', 1, 320],
          ['cometTrail', 1, 500],
        ]) {
          effects.spawn(pattern, 40, 80, 0x579fe4, 0)
          effects.update(0)
          const children = [...layer.children]
          check(layer.visible && children.length === count, pattern + ' initial strike')
          effects.update(140)
          if (pattern === 'particleBurst') {
            check(Math.abs(children[0].y - (80 - 85 * 0.14 + 110 * 0.14 ** 2)) < 0.001, 'Particle trajectory')
          }
          effects.update(end - 1)
          check(effects.animating, pattern + ' prematurely ended')
          effects.update(end)
          check(
            !effects.animating && !layer.visible && !layer.children.length,
            pattern + ' retained graphics',
          )
          check(
            children.every((g) => g.destroyed),
            pattern + ' leaked graphic',
          )
          for (let i = 0; i < 150; i++) effects.spawn(pattern, i, 80, 0x579fe4, 0)
          effects.update(10)
          const limit = pattern === 'smokePlume' || pattern === 'colorAura' ? 30 : 96
          check(layer.children.length === Math.floor(limit / count) * count, pattern + ' load limit')
          effects.clear()
          effects.update(5000)
          check(!effects.animating && !layer.children.length && !layer.visible, pattern + ' cancellation')
        }
      } finally {
        Math.random = random
        effects.destroy()
        effects.destroy()
        check(!stage.children.length, 'Effects layer retained')
        stage.destroy()
      }
    })
    console.log('Ten Pixi hit effects passed', android ? 'Android' : 'desktop')
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
    const search = settings.getByRole('textbox', { name: 'Search settings' })
    const setting = (id) => settings.locator('[data-setting-card="' + id + '"]')
    async function checkSettings(label) {
      const overflow = await settings.evaluate((el) =>
        [
          el,
          ...el.querySelectorAll(
            '[data-settings-content],[data-setting-card],[data-settings-header],[role=tablist]',
          ),
        ]
          .filter((box) => box.scrollWidth > box.clientWidth + 2)
          .map((box) => box.getAttribute('data-setting-card') || box.tagName),
      )
      if (overflow.length) throw Error(label + ' overflow in ' + overflow.join(', '))
    }
    const coordinates = () =>
      page.locator('.ws-navigation:visible button[aria-keyshortcuts^="Alt+"]').evaluateAll((buttons) =>
        buttons.map((button) => {
          const { x, y, width, height } = button.getBoundingClientRect()
          return [x, y, width, height]
        }),
      )
    async function checkTypingChords() {
      await page.evaluate(() => document.activeElement.blur())
      for (const name of ['defaultLayout', 'homeRowLayout']) {
        const layout = await page.evaluate(name => {
          const layout = window.computer[name]
          window.computer.useComputerPiano.setState({ enabled: true, octave: 4, layout })
          return layout
        }, name)
        if (new Set(layout).size !== 22) throw Error('Duplicate computer piano keys')
        for (const black of [1, 3, 6, 8, 10, 13, 15, 18, 20]) {
          const codes = [black - 1, black + 1, black].map(i => layout[i].toLowerCase())
          for (const code of codes) await page.keyboard.down(code)
          await page.waitForFunction(n => [n-1, n, n+1].every(k => window.store.getState().midiHeldKeys.has(k)), 60 + black)
          for (const code of codes.reverse()) await page.keyboard.up(code)
          await page.waitForFunction(() => !window.store.getState().midiHeldKeys.size)
        }
      }
      await page.evaluate(() => window.computer.useComputerPiano.setState({ enabled: false, layout: window.computer.defaultLayout }))
      console.log('QWERTY adjacent chords passed')
    }
    async function checkBlackKeyChord() {
      const session = await page.context().newCDPSession(page)
      if (!android) await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
      const touchPoints = []
      try {
        for (const note of [60, 62, 61]) {
          const rect = await page.locator('[data-android-note="' + note + '"]').first().boundingBox()
          touchPoints.push({ id: note, x: rect.x + rect.width / 2, y: rect.y + rect.height * 0.8 })
          await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints })
        }
        await page.waitForFunction(() => [60, 61, 62].every(n => window.store.getState().midiHeldKeys.has(n)))
      } finally {
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        if (!android) await session.send('Emulation.setTouchEmulationEnabled', { enabled: false })
        await session.detach()
      }
      await page.waitForFunction(() => !window.store.getState().midiHeldKeys.size)
    }
    async function checkFreePlay() {
      if (await page.evaluate(() => window.store.getState().hitEffectPattern !== 'neonMist'))
        throw Error('Missing default Neon Mist')
      await page.waitForTimeout(200)
      const canvas = page.locator('canvas.free-play-trails')
      await canvas.waitFor()
      const key = page.locator('[data-android-note="60"]').first()
      const mistBounds = await canvas.boundingBox()
      const clip = { x: mistBounds.x, y: mistBounds.y + mistBounds.height - 68, width: mistBounds.width, height: 60 }
      const strip = () => page.screenshot({ clip })
      const initialMist = await strip()
      await page.waitForTimeout(550)
      if (initialMist.equals(await strip())) throw Error('Idle mist did not animate on screen')
      if (process.env.PRAXIANO_PREVIEW) {
        await page.evaluate(() => document.fonts.ready)
        const { width, height } = await canvas.boundingBox()
        console.log('Waterfall', android ? 'phone' : 'desktop', width, height)
        await page.screenshot({ path: tmp + '/' + (android ? 'phone' : 'desktop') + '-idle.png' })
        const timing = await page.evaluate(async () => {
          const el = document.querySelector('[data-android-note="60"]')
          const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
          const frames = [],
            paints = []
          const idle = getComputedStyle(el).backgroundColor
          let prev = await frame()
          for (let i = 0; i < 60; i++) {
            const start = performance.now()
            window.store.setState({ midiHeldKeys: new Set(i % 2 ? [] : [48, 52, 55, 60, 64, 67, 72, 76]) })
            const stamp = await frame()
            frames.push(stamp - prev)
            prev = stamp
            if (i % 2 === 0 && getComputedStyle(el).backgroundColor !== idle)
              paints.push(performance.now() - start)
          }
          const summary = (a) => {
            a.sort((a, b) => a - b)
            return [a.length, a[Math.floor(a.length / 2)], a[Math.ceil(a.length * 0.95) - 1]]
          }
          return { frames: summary(frames), heldToNextFrame: summary(paints) }
        })
        console.log('Simulated frame sample', JSON.stringify(timing))
        await page.locator('canvas.free-play-trails[data-playing]').waitFor({ state: 'detached' })
      }
      const box = await key.boundingBox()
      if (!box) throw Error('Missing free play keyboard')
      const x = box.x + box.width / 2,
        y = box.y + box.height * 0.85
      const touch = android ? await page.context().newCDPSession(page) : null
      if (touch) await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      else {
        await page.mouse.move(x, y)
        await page.mouse.down()
      }
      await page.waitForFunction(() => window.store.getState().midiHeldKeys.has(60))
      await page.waitForTimeout(500)
      const pixels = () =>
        canvas.evaluate((el) => {
          const ctx = el.getContext('2d')
          const rect = el.getBoundingClientRect()
          const key = document.querySelector('[data-android-note="60"]').getBoundingClientRect()
          const x = Math.floor(((key.x + key.width / 2 - rect.x) * el.width) / rect.width)
          const column = ctx.getImageData(x, 0, 1, el.height).data
          let first = el.height,
            last = -1
          for (let y = 0; y < el.height; y++)
            if (column[y * 4 + 3]) {
              first = Math.min(first, y)
              last = y
            }
          let bodyStart = first, bodyEnd = last
          while (bodyStart <= last && column[bodyStart * 4 + 3] < 240) bodyStart++
          while (bodyEnd >= first && column[bodyEnd * 4 + 3] < 240) bodyEnd--
          return { first, last, bodyStart, bodyEnd, edgeAlpha: column[first * 4 + 3], height: el.height, above: bodyStart - first, below: last - bodyEnd }
        })
      const held = await pixels()
      if (held.first > 0 && (held.above < 12 || held.edgeAlpha > 5)) throw Error('Abrupt halo edge ' + JSON.stringify(held))
      const glow = await key.evaluate((el) => {
        const style = getComputedStyle(el)
        const light = getComputedStyle(el, '::before')
        if (!light.backgroundImage.includes('radial-gradient') || light.pointerEvents !== 'none')
          throw Error('Missing key glow or glow intercepts input')
        if (style.boxShadow.split('inset').at(-1).split('rgb').length < 3)
          throw Error('Missing outer key halo')
        const [red, , blue] = style.backgroundColor.match(/\d+/g).map(Number)
        if (blue <= red || !style.backgroundImage.includes('linear-gradient'))
          throw Error('Missing Free Play key colour or shading')
        return style.boxShadow
      })
      if (held.last < held.height - 3 || held.last - held.first < 8)
        throw Error('Rising note missing ' + JSON.stringify(held))
      await page.evaluate(() => window.store.setState({ hitEffectsEnabled: false }))
      await page.locator('.free-play[data-glow=false]').waitFor()
      await page.waitForTimeout(100)
      if (await key.evaluate(el => el.hasAttribute('data-key-glow'))) throw Error('Glow remained with effects off')
      if (glow === 'none' || glow === (await key.evaluate((el) => getComputedStyle(el).boxShadow)))
        throw Error('Free Play key glow did not respond to the effects switch')
      if ((await pixels()).last < held.height - 3) throw Error('Disabling glow hid free play notes')
      await page.evaluate(() => window.store.setState({ hitEffectsEnabled: true }))
      if (process.env.PRAXIANO_PREVIEW) {
        for (const notes of [
          [60, 48, 67],
          [60, 48, 67, 63],
          [60, 48, 67, 63, 72],
        ]) {
          await page.evaluate((keys) => window.store.setState({ midiHeldKeys: new Set(keys) }), notes)
          await page.waitForTimeout(900)
        }
        await page.screenshot({ path: tmp + '/' + (android ? 'phone' : 'desktop') + '.png' })
        await page.evaluate(() => window.store.setState({ midiHeldKeys: new Set([60]) }))
      }
      if (touch) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await touch.detach()
      } else await page.mouse.up()
      await page.waitForFunction(() => !window.store.getState().midiHeldKeys.size)
      await page.waitForTimeout(300)
      const released = await pixels()
      if (released.below < 3) throw Error('Glow missing below released note')
      // Track the solid bar even when its fading light still touches the keyboard.
      if (released.bodyEnd >= held.bodyEnd || (held.bodyStart > 0 && released.bodyStart >= held.bodyStart))
        throw Error('Note did not rise after release')
      await page.locator('canvas.free-play-trails[data-playing]').waitFor({ state: 'detached' })
      await page.evaluate(() => window.store.setState({ midiHeldKeys: new Set([60]) }))
      await page.locator('canvas.free-play-trails[data-playing]').waitFor()
      await page.evaluate(() => window.store.setState({ midiHeldKeys: new Set() }))
      await page.waitForTimeout(300)
      const tap = await pixels()
      if (tap.above < 3 || tap.below < 3) throw Error('Short note lost its glow ' + JSON.stringify(tap))
      await page.evaluate(() => window.store.setState({ midiHeldKeys: new Set([60]) }))
      const prompt = page.locator('.free-play-prompt button')
      await prompt.focus()
      await page.waitForFunction(() => {
        const prompt = document.querySelector('.free-play-prompt')
        return prompt.contains(document.activeElement) && getComputedStyle(prompt).opacity === '1'
      })
      await page.evaluate(() => {
        document.activeElement.blur()
        window.store.setState({ midiHeldKeys: new Set() })
      })
      if (android) await checkBlackKeyChord()
      else await checkTypingChords()
      console.log('Free play passed', android ? 'Android' : 'desktop')
    }
    await click('Learning preferences')
    await settings.getByRole('combobox', { name: 'Starting level' }).waitFor()
    await checkSettings('Learning')
    const learningTab = settings.getByRole('tab', { name: 'Learning' })
    await learningTab.focus()
    await page.keyboard.press('ArrowLeft')
    await setting('practiceWaitOnEntry').waitFor()
    await checkSettings('Practice')
    await page.keyboard.press('Control+f')
    if (!(await search.evaluate((el) => el === document.activeElement)))
      throw Error('Settings search shortcut')
    await search.fill('mastery goals')
    await setting('learningPreferences').waitFor()
    await settings.getByRole('button', { name: 'Clear search' }).click()
    await setting('practiceWaitOnEntry').waitFor()
    await settings.getByRole('button', { name: 'Close', exact: true }).click()
    if (
      await page
        .locator(
          '[data-tour=tab-settings],.settings-quick,#pf-toggle,.android-transport-actions [aria-label="Playback controls"]',
        )
        .count()
    )
      throw Error('Old controls still visible')
    const openGroup = async (group) =>
      page.evaluate((g) => window.store.getState().openSettingsWindow(g), group)
    const closeSettings = async () => settings.getByRole('button', { name: 'Close', exact: true }).click()
    await openGroup('controls')
    await setting('playerControls')
      .locator(android ? '.android-controls-grid' : '.pf-dock')
      .first()
      .waitFor()
    await checkSettings('Controls')
    await closeSettings()
    await page.evaluate(() => window.store.setState({ hitEffectsEnabled: false }))
    await openGroup('piano-roll')
    const effects = setting('visualEffects').getByRole('combobox', { name: 'Pattern' })
    for (const pattern of ['mist', 'neonGlow', 'neonMist']) {
      await effects.selectOption(pattern)
      await page.waitForFunction(
        (p) => window.store.getState().hitEffectsEnabled && window.store.getState().hitEffectPattern === p,
        pattern,
      )
    }
    const preset = setting('visualEffects').getByRole('combobox', { name: 'Visual preset' })
    await preset.selectOption({label:'Cinematic'})
    await page.waitForFunction(() => window.store.getState().hitEffectBloomSpread === 7)
    await preset.selectOption({label:'Minimal'})
    await page.waitForFunction(() => !window.store.getState().hitEffectsEnabled)
    await preset.selectOption({label:'Neon Mist'})
    await page.waitForFunction(() => window.store.getState().hitEffectsEnabled && window.store.getState().hitEffectBloomSpread === 4)
    const distance = setting('playbarDistance').getByRole('slider', { name: 'Distance above keys' })
    if ((await distance.inputValue()) !== '0') throw Error('Playbar default distance')
    await distance.press('End')
    if ((await distance.inputValue()) !== '40') throw Error('Playbar maximum distance')
    await distance.press('Home')
    await checkSettings('Visual Settings')
    await closeSettings()
    if (android) {
      for (const [width, height] of [
        [640, 320],
        [812, 375],
        [1024, 768],
      ]) {
        await page.setViewportSize({ width, height })
        await page.evaluate(() => window.store.getState().openSettingsWindow('practice'))
        const waitSwitch = setting('practiceWaitOnEntry').getByRole('switch')
        await waitSwitch.waitFor()
        if (!(await waitSwitch.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight)))
          throw Error('Wait obscured at ' + width)
        await checkSettings('Practice ' + width)
        if (width === 640) {
          await search.fill('mastery')
          await settings.getByRole('combobox', { name: 'Category' }).selectOption('audio')
          if (await search.inputValue()) throw Error('Category retained search')
        } else await settings.getByRole('button', { name: 'Audio', exact: true }).click()
        await setting('soundEngine').waitFor()
        await checkSettings('Audio ' + width)
        for (const [id, name, card] of [
          ['controls', 'Controls', 'playerControls'],
          ['piano-roll', 'Visual Settings', 'visualEffects'],
        ]) {
          if (width === 640)
            await settings.getByRole('combobox', { name: 'Category' }).selectOption({ label: name })
          else await settings.getByRole('button', { name, exact: true }).click()
          await setting(card).waitFor()
          await checkSettings(name + ' ' + width)
        }
        await settings.getByRole('button', { name: 'Close', exact: true }).click()
        const initialNav = await coordinates()
        for (const name of ['Library', 'Exercises', 'Studio', 'Home']) {
          await click(name)
          await page.waitForTimeout(150)
          if (name === 'Studio') {
            await page.locator('.ws-studio-song').waitFor()
            if (await page.getByRole('button', { name: 'Build SoundFont' }).count())
              throw Error('Desktop tool shown on Android')
            await click('Piano video')
            await page.locator('.ws-tool .ws-studio-song').waitFor()
            await click('Back')
            await page.locator('.ws-studio').waitFor()
          }
          const overflow = await page
            .locator('.training-panel')
            .evaluate((el) => el.scrollWidth - el.clientWidth)
          if (overflow > 1) throw Error(name + ' overflow at ' + width + ' by ' + overflow)
          await page.locator('.training-panel').evaluate((el) => {
            el.scrollTop = el.scrollHeight
          })
          const positions = await coordinates()
          if (initialNav.length !== 7 || JSON.stringify(positions) !== JSON.stringify(initialNav))
            throw Error(name + ' navigation moved at ' + width + JSON.stringify({ initialNav, positions }))
          await page.locator('.training-panel').evaluate((el) => {
            el.scrollTop = 0
          })
        }
      }
      await click('Play')
      const tabletNav = page.locator('.ws-player-nav')
      await tabletNav.getByRole('button', { name: 'Practice', exact: true }).waitFor()
      await page.setViewportSize({ width: 812, height: 375 })
      await checkFreePlay()
      const phoneMenu = page
        .locator('.android-transport-actions')
        .getByRole('button', { name: 'Menu', exact: true })
      const phoneDialog = page.getByRole('dialog', { name: 'Menu', exact: true })
      await phoneMenu.click()
      await phoneDialog.getByRole('button', { name: 'Practice', exact: true }).click()
      await page.locator('[data-practice-picker]').waitFor()
      await phoneMenu.click()
      await phoneDialog.getByRole('button', { name: 'Play', exact: true }).click()
      await phoneMenu.click()
      await phoneDialog.getByRole('button', { name: 'Settings', exact: true }).click()
      await settings.waitFor()
      await settings.getByRole('button', { name: 'Close', exact: true }).click()
      await phoneMenu.click()
      await phoneDialog.getByRole('button', { name: 'Home', exact: true }).click()
      await page.locator('.ws-hero').waitFor()
      await page.evaluate(() => window.store.getState().openSettingsWindow('audio'))
      await page.locator('[data-settings-search]').waitFor()
      if (await page.getByText('VST3', { exact: true }).count()) throw Error('Android displayed VST3')
    } else {
      const homePositions = await coordinates()
      async function checkNav(screen) {
        await page.evaluate(
          () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
        )
        if ((await page.getByRole('button', { name: /^(All settings|Settings)$/ }).count()) !== 1)
          throw Error('Expected one Settings entry on ' + screen)
        if (await page.locator('.sync-indicator:visible').count() !== 1)
          throw Error('Expected one sync indicator on ' + screen)
        const actual = await coordinates()
        if (actual.length !== 7 || JSON.stringify(actual) !== JSON.stringify(homePositions))
          throw Error(screen + ' moved navigation ' + JSON.stringify({ homePositions, actual }))
        if ((await page.getByRole('navigation', { name: 'Navigation' }).count()) !== 1)
          throw Error('Duplicate navigation on ' + screen)
      }
      await checkNav('Home')
      await page.keyboard.press('F1')
      await page.locator('.pf-shortcut-help[open]').waitFor()
      await page.keyboard.press('Escape')
      await page.locator('.pf-shortcut-help').waitFor({state:'detached'})
      const navBar = page.locator('.ws-player-nav nav')
      if (await navBar.evaluate((el) => el.getBoundingClientRect().left > 10))
        throw Error('Navigation not left aligned')
      await navBar.getByRole('button', { name: 'Settings', exact: true }).click()
      await settings.waitFor()
      await settings.getByRole('button', { name: 'Close', exact: true }).click()
      for (const name of ['Exercises', 'Progress', 'Studio', 'Home']) {
        await click(name)
        await checkNav(name)
      }
      await click('Studio')
      const sounds = page.locator('.pf-instruments')
      await sounds.locator('summary').click()
      await sounds.locator('input[type=search]').fill('Bright Acoustic')
      await sounds.getByRole('button', { name: 'Bright Acoustic Piano', exact: true }).click()
      await sounds.getByRole('button', { name: 'Favourite Bright Acoustic Piano' }).click()
      await sounds.locator('select').selectOption('stars')
      if ((await sounds.locator('.pf-programs > div').count()) !== 1) throw Error('Instrument filter failed')
      await click('Library')
      await click('Filters')
      await checkNav('Library')
      const difficulty = (selector) =>
        page.locator(selector).getByRole('combobox', { name: 'Difficulty', exact: true })
      await difficulty('.lesson-filters').selectOption('0')
      if ((await difficulty('.library-lesson-filters').inputValue()) !== '0')
        throw Error('Drawer lost the grade')
      await difficulty('.library-lesson-filters').selectOption('1')
      if ((await difficulty('.lesson-filters').inputValue()) !== '1') throw Error('Library lost the grade')
      const sort = page.locator('.lesson-filters').getByRole('combobox', { name: 'Sort by' })
      await sort.selectOption('recent')
      await page
        .locator('.pf-song-actions')
        .getByRole('button', { name: 'Resume', exact: true })
        .waitFor()
        .catch(async (error) => {
          console.error(
            await page
              .locator('.lesson-version')
              .evaluateAll((rows) => rows.map((row) => [row.innerText, row.querySelector('button')?.title])),
          )
          throw error
        })
      if (process.env.PRAXIANO_PREVIEW) await page.screenshot({ path: tmp + '/desktop-library.png' })
      await click('Exercises')
      if (process.env.PRAXIANO_PREVIEW) await page.screenshot({ path: tmp + '/desktop-exercises.png' })
      await click('Home')
      await click('Play')
      const playerNav = page.locator('.ws-player-nav')
      const selected = playerNav.locator('[aria-current=page]')
      await selected.filter({ hasText: 'Play' }).waitFor()
      await checkNav('Play')
      await page.evaluate(() => window.store.getState().setSettingsPanelOpen(false))
      await page.locator('[aria-label="Open Library"]').first().waitFor()
      await checkFreePlay()
      await openGroup('piano-roll')
      await setting('musicalInfo').getByRole('combobox', {name:'Hide controls after'}).selectOption('5')
      await closeSettings()
      await page.locator('[data-idle-player]').waitFor({timeout: 12000})
      await page.mouse.move(45, 165)
      await page.locator('[data-idle-player]').waitFor({state:'detached'})
      await page.evaluate(() => window.store.getState().setSettingsPanelOpen(true))
      const bar = page.locator('.pf-bar')
      const dock = setting('musicalInfo')
      await page.waitForFunction(
        () => document.querySelector('canvas.free-play-trails')?.getBoundingClientRect().height >= 519,
      )
      if ((await page.locator('canvas.free-play-trails').boundingBox()).height < 519)
        throw Error('Waterfall height regression')
      await openGroup('piano-roll')
      await dock.getByRole('combobox', { name: 'Keyboard information' }).selectOption('input')
      await page.locator('.pf-info').waitFor()
      await dock.getByRole('checkbox').last().check()
      await dock.locator('.pf-staff').waitFor()
      await page.evaluate(() => window.store.setState({ midiHeldKeys: new Set([48, 60, 63, 67]) }))
      await page.locator('.pf-info .pf-staff ellipse').nth(3).waitFor()
      if (process.env.PRAXIANO_PREVIEW) await page.screenshot({ path: tmp + '/desktop-dock.png' })
      await page.evaluate(() => window.store.setState({ midiHeldKeys: new Set() }))
      await dock.getByRole('button', { name: 'Reset layout' }).click()
      await closeSettings()
      await bar.getByRole('button', { name: 'Focus', exact: true }).click()
      await bar.getByRole('button', { name: 'Restore', exact: true }).click()
      await bar.locator('[data-tour="chord-name"]').waitFor()
      if (await page.locator('[data-keyboard-header]').count()) throw Error('Duplicate Play chord strip')
      const pianoToggle = bar.locator('[popovertarget="pf-piano-menu"]')
      await pianoToggle.click()
      const pianoMenu = page.locator('#pf-piano-menu')
      const size = pianoMenu.getByRole('combobox')
      const previous = await size.inputValue()
      const next = previous === '61' ? '88' : '61'
      await size.selectOption(next)
      await page.waitForFunction(n => window.store.getState().keyboardSize === Number(n), next)
      await size.selectOption(previous)
      await page.keyboard.press('Escape')
      await pianoMenu.waitFor({ state: 'hidden' })
      const drawer = page.locator('.player-drawer')
      const resize = drawer.getByRole('separator', { name: 'Panel width' })
      const drawerWidth = () => drawer.evaluate((el) => el.getBoundingClientRect().width)
      await resize.press('Home')
      const minimum = await drawerWidth()
      await resize.press('ArrowRight')
      if ((await drawerWidth()) !== minimum + 5) throw Error('Keyboard drawer resize failed')
      const edge = await resize.boundingBox()
      const touch = await page.context().newCDPSession(page)
      for (const [type, dx] of [
        ['touchStart', 0],
        ['touchMove', 30],
        ['touchEnd', 30],
      ]) {
        await touch.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: type === 'touchEnd' ? [] : [{ x: edge.x + 3 + dx, y: edge.y + 50 }],
        })
      }
      await touch.detach()
      if ((await drawerWidth()) !== minimum + 35) throw Error('Touch drawer resize failed')
      await resize.press('End')
      const wide = await drawerWidth()
      if (wide !== minimum + 65) throw Error('Drawer max width')
      await drawer.getByRole('button', { name: 'Close panel' }).press('Enter')
      const reopen = drawer.getByRole('button', { name: 'Open Library' })
      await reopen.waitFor()
      if (!(await reopen.evaluate((el) => el === document.activeElement))) throw Error('Drawer focus lost')
      await reopen.press('Enter')
      if ((await drawerWidth()) !== wide) throw Error('Reopening lost drawer width')
      await resize.dblclick()
      if ((await drawerWidth()) !== minimum) throw Error('Drawer reset failed')
      await drawer.getByRole('button', { name: 'Library', exact: true }).click()
      await drawer.getByRole('button', { name: 'Close panel' }).click()
      await checkNav('Play without drawer')
      await playerNav.getByRole('button', { name: 'Practice', exact: true }).click()
      await selected.filter({ hasText: 'Practice' }).waitFor()
      await checkNav('Practice')
      await page.locator('[data-practice-picker]').waitFor()
      await playerNav.getByRole('button', { name: 'Play', exact: true }).click()
      await page.locator('[data-practice-picker]').waitFor({ state: 'hidden' })
      await page.setViewportSize({ width: 900, height: 640 })
      const compactMenu = page.locator('.toolbar-icon-action[title="Menu"]')
      await compactMenu.click()
      const compactDialog = page.getByRole('dialog', { name: 'Menu', exact: true })
      await compactDialog.getByRole('button', { name: 'Practice', exact: true }).click()
      await page.locator('[data-practice-picker]').waitFor()
      await compactMenu.click()
      await compactDialog.getByRole('button', { name: 'Play', exact: true }).click()
      await page.setViewportSize({ width: 1440, height: 820 })
      await compactMenu.waitFor({ state: 'hidden' })
      await playerNav.getByRole('button', { name: 'Home' }).click()
      await page.locator('.ws-hero').waitFor()
      await page.evaluate(() => window.store.getState().openSettingsWindow('audio'))
      await setting('soundEngine').getByRole('button', {name:'VST3',exact:true}).waitFor()
      if (await page.evaluate(() => window.store.getState().audioEngine === 'external'))
        throw Error('opened VST3 activated host')
      await setting('soundEngine').getByRole('button', {name:'VST3',exact:true}).click()
      await setting('vstInstrument').waitFor()
      if (await setting('soundFonts').count()) throw Error('SoundFonts shown in VST3')
      await page.getByText('Scan VST3 instruments', { exact: true }).click()
      await page
        .getByText('No VST3 instruments found in the standard Windows folders.', { exact: true })
        .waitFor()
      await settings.getByRole('button', { name: 'Close', exact: true }).click()
      await click('Play')
      const instrument = page.getByRole('button', { name: 'Instrument', exact: true })
      await page.evaluate(() => window.mockInstrument(true, false, true))
      await page.waitForFunction(() => !!window.finishOpening)
      if (await instrument.count()) throw Error('Instrument exposed during VST3 load')
      await page.evaluate(() => window.finishOpening())
      await page.getByTitle('Instrument editor', { exact: true }).waitFor()
      if ((await page.locator('[data-tour=audio-output]').first().textContent()).trim() !== 'VST3')
        throw Error('VST3 output label')
      await instrument.click()
      if ((await page.evaluate(() => window.instrumentCommand)) !== 'editor')
        throw Error('Instrument editor command missing')
      await page.evaluate(() => window.mockInstrument(true, false))
      await instrument.waitFor({ state: 'hidden' })
      await page.evaluate(() => window.mockInstrument(false))
      await instrument.waitFor({ state: 'hidden' })
      console.log('VST3 settings passed')
    }
    if (android) {
      await settings.getByRole('button', { name: 'Close', exact: true }).click()
      await click('Play')
    }
    if (!android) await page.evaluate(() => window.store.setState({ audioEngine: 'gm' }))
    await page.evaluate(() => window.testStudio())
    await openGroup('audio')
    const output = page.locator('[data-tour=audio-output]').first()
    for (const label of ['Basic','SoundFont','MIDI','Basic']) {
      const engine = setting('soundEngine').getByRole('button',{name:label,exact:true})
      await engine.click()
      await setting('soundEngine').getByRole('button',{name:label,exact:true,pressed:true}).waitFor()
      if (await setting('vstInstrument').count()) throw Error('Unexpected VST3 card in ' + label)
      if (await setting('soundFonts').count() !== Number(!android && label === 'SoundFont')) throw Error('SoundFont visibility in ' + label)
      if (!android && (await output.textContent()).trim() !== label) throw Error('Toolbar label ' + label)
      const driver = setting('soundEngine').getByRole('group',{name:'Audio driver'})
      if (await driver.count() !== Number(!android && label === 'SoundFont')) throw Error('Unexpected driver visibility')
      if (label === 'SoundFont' && !android) {
        await setting('soundFonts').getByRole('button',{name:/Import SoundFont/}).waitFor()
        const volume = setting('soundEngine').getByRole('slider',{name:'Primary output'})
        await volume.press('ArrowLeft')
        if ((await volume.inputValue()) !== '99') throw Error('Primary output level')
        const choose = async name => {
          await driver.getByRole('button',{name,exact:true}).click()
          await driver.getByRole('button',{name,exact:true,pressed:true}).waitFor()
          if ((await output.textContent()).trim() !== 'SoundFont') throw Error('Driver changed toolbar label')
        }
        await choose('Low Latency (Shared)')
        await page.waitForFunction(()=>window.testBank==='generaluser-gs')
        await setting('soundFonts').getByRole('button',{name:/^Long imported/}).click()
        await page.waitForFunction(()=>window.testBank==='test.sf2')
        await choose('Low Latency (Exclusive)')
        await page.waitForFunction(()=>window.testExclusive===true)
        await setting('soundEngine').getByRole('button',{name:'Basic',exact:true}).click()
        await engine.click()
        await driver.getByRole('button',{name:'Low Latency (Exclusive)',pressed:true}).waitFor()
        await choose('Standard')
        await setting('soundFonts').getByRole('button',{name:/^Long imported/,pressed:true}).waitFor()
        await setting('soundFonts').getByRole('button',{name:/GeneralUser GS/}).click()
      }
      await checkSettings('Audio ' + label)
      if (process.env.PRAXIANO_PREVIEW && label === 'SoundFont') await page.screenshot({path:tmp+'/'+(android?'phone':'desktop')+'-studio.png'})
    }
    await closeSettings()
    const previous = await page.evaluate(() => window.store.getState().keyboardSize)
    for (const size of [25, 37, 49, 61, 88, previous]) {
      await page.evaluate((n) => {
        const s = window.store.getState()
        s.setPortableKeyboards(true)
        s.setKeyboardSize(n)
      }, size)
      // The legacy 73 preset spans E1 to G7, inclusive (76 rendered keys).
      await page.waitForFunction(
        (n) => document.querySelectorAll('[data-android-note]').length === n,
        size === 73 ? 76 : size,
      )
      await page.waitForTimeout(300)
      const distance = await page.evaluate(() => {
        const area = document.querySelector('[data-piano-roll-area]').getBoundingClientRect()
        const keys = document.querySelector('[data-keyboard-keys]').getBoundingClientRect()
        return Math.max(Math.abs(area.left - keys.left), Math.abs(area.right - keys.right))
      })
      if (distance > 2) throw Error('Misaligned waterfall ' + size + ': ' + distance)
    }
    await page.evaluate(() => window.showTestSong())
    await page.waitForTimeout(350)
    if (!android) {
      const key = await page.locator('[data-android-note="60"]').first().boundingBox()
      await page.mouse.move(key.x + key.width / 2, key.y + key.height * 0.85)
      await page.mouse.down()
      await page.waitForTimeout(620)
      if (!(await page.evaluate(() => window.store.getState().midiHeldKeys.has(60))))
        throw Error('Mouse note stopped before release')
      await page.mouse.up()
      await page.waitForFunction(() => !window.store.getState().midiHeldKeys.has(60))
    }
    const capture = async (name) => {
      if (process.env.PRAXIANO_PREVIEW)
        await page.screenshot({ path: tmp + '/' + (android ? 'phone' : 'desktop') + '-' + name + '.png' })
    }
    async function checkToolbarAlignment() {
      const items = await page.locator(android ? '.android-transport-actions' : '.pf-bar').evaluate(bar =>
        [...bar.querySelectorAll('button:has(> .toolbar-label)')].filter(b => b.offsetWidth).map(b => {
          const label = b.querySelector('.toolbar-label')
          const icon = b.querySelector('svg').getBoundingClientRect()
          const text = label.getBoundingClientRect()
          return { name: label.textContent, top: icon.top, height: icon.height, baseline: text.top,
            offset: icon.left + icon.width / 2 - text.left - text.width / 2 }
        }))
      if (items.length < 3 || items.some(i => i.height !== 20 || Math.abs(i.offset) > 1 ||
        Math.abs(i.top - items[0].top) > 1 || Math.abs(i.baseline - items[0].baseline) > 1))
        throw Error('Toolbar alignment ' + JSON.stringify(items))
    }
    await checkToolbarAlignment()
    if (!android) {
      if (await page.locator('[data-tour="tracks-panel"]').count()) throw Error('Unexpected Tracks rail')
      const mixer = page.locator('.pf-bar [title="Console Mixer"]')
      await mixer.click()
      await page.waitForFunction(() => window.store.getState().mixerOpen)
      await page.evaluate(() => window.store.getState().setMixerOpen(false))
      await page.locator('.ws-player-nav [aria-label="Studio"]').click()
      await page.locator('.ws-studio').getByRole('button', { name: 'Tracks', exact: true }).click()
      await page.locator('[data-tour="tracks-panel"]').waitFor()
      await page.evaluate(() => window.store.getState().setTrackPanelOpen(false))
      await page.locator('[data-tour="tracks-panel"]').waitFor({ state: 'detached' })
    }
    await capture('dense')
    await checkBlackKeyChord()
    if (await page.locator('[data-keyboard-header]').count()) throw Error('Unexpected Play strip')
    await page.locator('.pf-chord [data-tour="chord-name"]').waitFor()
    await page.locator('[popovertarget="pf-piano-menu"]').click()
    await page.locator('#pf-piano-menu').getByRole('button', { name: 'Scales' }).waitFor()
    await capture('piano-menu')
    await page.keyboard.press('Escape')
    await page.locator('#pf-piano-menu').waitFor({ state: 'hidden' })
    if (!(await page.evaluate(() => window.startTestPractice()))) throw Error('Could not enter Practice')
    await page.waitForTimeout(300)
    const state = await page.evaluate(() => {
      const p = window.testPractice.getState()
      return [p.active, p.songReady, p.waitOn, p.notReady]
    })
    if (!state[0] || !state[1] || !state[2]) throw Error('Wait entry ' + state)
    await checkToolbarAlignment()
    await capture('wait')
    const dimArea = page.locator('[data-playbar-dim]')
    if (await dimArea.count()) throw Error('Empty gap should not need a dim layer')
    await openGroup('piano-roll')
    await distance.press('End')
    await closeSettings()
    await dimArea.waitFor()
    const gapError = await dimArea.evaluate(el =>
      Math.abs(el.getBoundingClientRect().height + 2 - el.parentElement.getBoundingClientRect().height * 0.4))
    if (gapError > 1) throw Error('Dimming did not follow playbar')
    await capture('playbar-40')
    await openGroup('piano-roll')
    await distance.press('Home')
    await closeSettings()
    await dimArea.waitFor({state:'detached'})
    await page.locator('.pf-coach button').waitFor()
    if (await page.locator('.practice-coach button').filter({ hasText: 'Quick practice' }).count())
      throw Error('Quick practice covers notes')
    const readPassage = () =>
      page.evaluate(() => {
        const s = window.store.getState()
        const p = window.testPractice.getState()
        return JSON.stringify([
          s.midi.fileName,
          s.currentTime,
          s.bpm,
          s.loopStart,
          s.loopEnd,
          s.loopRegionActive,
          s.keyboardSize,
          s.keyboardOctave,
          p.active,
          p.hand,
          p.waitOn,
          p.view,
        ])
      })
    await page.evaluate(() => {
      const s = window.store.getState()
      s.setLoopRegionEnabled(true)
      s.setLoopRegion(1, 3)
      s.setLoopRegionActive(true)
      window.store.setState({ currentTime: 1.5 })
    })
    await page.waitForTimeout(100)
    const originalPassage = await readPassage()
    for (const [width, height] of android
      ? [
          [640, 360],
          [812, 375],
          [1024, 768],
        ]
      : [
          [1440, 820],
          [1280, 720],
          [900, 640],
        ]) {
      await page.setViewportSize({ width, height })
      await page.waitForTimeout(300)
      if ((await readPassage()) !== originalPassage) throw Error('Resize changed practice at ' + width)
      if (width === 1024) await capture('tablet-wait')
      if (width === 640) await capture('compact-wait')
      const row = page.locator(android ? '.android-transport-actions' : '.pf-bar')
      const overflow = await row.evaluate((el) => el.scrollWidth - el.clientWidth)
      if (overflow > 2) throw Error('Compact transport overflow ' + width + ' by ' + overflow)
    }
    await page.evaluate(() => window.store.setState({ hitEffectsEnabled: false }))
    await capture('effects-off')
    if (android) {
      await openGroup('controls')
      await setting('playerControls').locator('[data-mobile-practice-controls]').first().waitFor()
      await checkSettings('Mobile practice controls')
      await closeSettings()
      if (!(await page.evaluate(() => window.testPractice.getState().waitOn)))
        throw Error('Controls changed Wait')
    } else {
      await openGroup('controls')
      await page.locator('.pf-dock').getByRole('button', { name: 'Editor', exact: true }).click()
      await page.locator('.pf-dock').getByRole('button', { name: 'Practice', exact: true }).click()
      await closeSettings()
      await openGroup('piano-roll')
      await setting('musicalInfo').getByRole('combobox', { name: 'Waterfall labels' }).selectOption('notes')
      await closeSettings()
      if (!(await page.evaluate(() => window.testPractice.getState().waitOn)))
        throw Error('Controls changed Wait')
    }
    await page.evaluate(() => window.store.setState({ hitEffectsEnabled: true, hitEffectPattern: 'neonMist' }))
    if (process.env.PRAXIANO_PREVIEW) {
      await page.exposeFunction('capturePulse', () => capture('pulse'))
      await page.exposeFunction('captureHeld', () => capture('held-chord'))
    }
    console.log('Wait waterfall positions', await page.evaluate(() => window.checkWaitScroll()))
    const freePlay = page.getByRole('button', { name: 'Free Play', exact: true })
    if (await freePlay.count()) throw Error('Free Play visible during Practice')
    await page.evaluate(() => { window.endTestPractice(); window.store.getState().resetBpm() })
    await freePlay.click({ timeout: 5000 })
    await page.locator('canvas.free-play-trails').waitFor({ timeout: 5000 })
    if (await freePlay.count() || await page.evaluate(() => !!window.store.getState().midi))
      throw Error('Free Play did not close the current song')
    if (errors.length) throw Error(errors.join('\n'))
    console.log(android ? 'Android shell passed' : 'Desktop shell passed')
    await page.close()
  }
} finally {
  await browser.close()
  server.close()
}
