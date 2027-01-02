import { build } from 'vite'
import PNG from 'png-js'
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
versionsOf:async path=>({original:path,versions:[]}),
fullscreenLocked:android||location.hash==="#mac",
syncLocal:async (action,input)=>action==='counts' ? {song:12,take:3,checkpoint:1,attempt:0}
 : action==='meta'&&input.key==='cursor' ? JSON.stringify({snapshot:{at:Date.now(),counts:{song:15,take:4,checkpoint:2,attempt:0}}})
 : action==='meta'&&input.key==='config'
 ? JSON.stringify({url:'https://sync.invalid',folder:'',paused:true,wifi:true,progressOnly:false}) : null,
nativeSoundfontPaths:async id=>[id],
connectNativeAudio:async()=>{
 const {port1,port2}=new MessageChannel()
 port1.onmessage=({data})=>{
  if(data.t==='start'){window.testBank=data.soundfonts[0];window.testDriver=data.driver}
  if(data.t==='call'&&data.m==='showDevice')window.deviceOpened='soundfont'
  if(data.t==='call'&&data.m==='setExclusive')window.testExclusive=data.a[0]
  if(data.t==='start')port1.postMessage({t:'started',status:{deviceName:'Test Windows Audio',mode:'shared',rate:48000,bufferFrames:256}})
  if(data.t==='stop')port1.postMessage({t:'stopped'})
 }
 window.postMessage('praxiano-audio-port','*',[port2])
 return {ok:true}
},
vst:android?undefined:{release:async()=>{},onLatency:()=>()=>{},onExit:()=>()=>{},available:async()=>true,open:()=>new Promise(resolve=>{window.finishOpening=()=>resolve('Test Piano')}),command:cmd=>{if(cmd==='editor')window.instrumentCommand=cmd},scan:async()=>[]}, i18nBoot:()=>null,getZoom:async()=>({percent:100,steps:[90,100,110],max:110}),setFullScreen:async value=>{window.nativeFullscreen=value},
getPrefs:async()=>({fullscreenOptions:JSON.parse(sessionStorage.getItem('fullscreenOptions') || 'null'),pianoLayout:{desktop:{open:true,pinned:false}}}),getUpdateInfo:async()=>({mode:'manual'}),getSoundfontState:async()=>({extra:[]}),getAppVersion:()=> '2',getVersions:async()=>[],listSoundfonts:async()=>[],getPlatform:()=> android?'android':'win32',getSoundfonts:async()=>[],onOpenWithFile:()=>{},onSaveBeforeClose:()=>{},setPrefs:async patch=>{if(patch.androidKeyboardSize)window.savedSize=patch.androidKeyboardSize;if(patch.fullscreenOptions)sessionStorage.setItem('fullscreenOptions',JSON.stringify(patch.fullscreenOptions))},lessonCheckpoints:async paths=>Array.isArray(paths)&&paths.includes('Pop/Exercise - Easy.mid')?[{path:'Pop/Exercise - Easy.mid',progress:{step:'right',speed:75}}]:[],practiceDashboard:async()=>({takes:[],attempts:[]}),
listLibraryFolders:async()=>[],statFiles:async paths=>paths.map(path=>({path,mtime:1,size:10})),
loadMidiFromPath:async path=>({filePath:path,fileName:'test.mid',base64:'${base64}'}),
catalogue:async ({write})=>(write||[]).map((r,i)=>({...r,id:i,title:'A very long title that should wrap onto several lines if necessary',category:'Pop',level:r.path.endsWith('Easy.mid')?1:0,group:'one',progress:{count:0,passes:0}}))
},{get:(o,k)=>o[k]||(['vst','native','video','nativeAudio','nativeMidi','audio','updates'].includes(k)?undefined:(()=>Promise.resolve(null)))})
const {useStore,libraryRestored}=await import('/src/store')
await libraryRestored
window.store=useStore
window.computer=await import('/src/store/computerPiano.ts')
const {parseMidiBuffer}=await import('/src/utils/midiParser')
const {usePractice}=await import('/src/practice/practiceMode')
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
 useStore.setState({practiceWaitOnEntry:true,practiceAutoStartWait:false})
 useStore.getState().setMidi(song)
}
const {PianoEngine}=await import('/src/piano/PianoEngine')
window.startTestPractice=PianoEngine.practice
window.endTestPractice=PianoEngine.playMode
window.engine=PianoEngine
const {startWaiting}=await import('/src/practice/waiting')
const {currentMatcher,useWaiting}=await import('/src/practice/listen')
window.testWait=useWaiting
window.testFeedback=(await import('/src/practice/roundFeedback')).useFeedback
const {playTouchNote,rescanMidiDevices}=await import('/src/hooks/useMidiInput')
window.rescanMidiDevices=rescanMidiDevices
window.lightOutput=await import('/src/hooks/keyLightsOutput')
window.surface = (await import('/src/components/PianoRoll/sharedSurface')).useSurface
window.testMeter = (await import('/src/utils/frameDiagnostics')).meterStats
window.testStats = (await import('/src/utils/frameDiagnostics')).frameStats
window.playTestNote = playTouchNote
window.playbackLights = (await import('/src/store/playbackKeys')).playbackLights
window.liveKeys = (await import('/src/store/liveKeys')).useLiveKeys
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
 const cues=[...document.querySelectorAll('.praxiano-wait-pulse:not([hidden])')]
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
 const labels=document.querySelector('canvas[data-roll-labels]')
 const { changeLayout, currentLayout }=await import('/src/components/Workspace/pianoLayout')
 const savedLabels=currentLayout().labels
 const savedBars=useStore.getState().showBarNumbers
 useStore.setState({showBarNumbers:true})
 changeLayout({labels:'none'})
 await frame();await frame()
 if(labels?.dataset.labelRenderer!=='atlas'||labels.width!==1)throw Error('Bar numbers allocated a canvas overlay')
 changeLayout({labels:'notes'})
 await frame();await frame()
 if(labels.width!==1)throw Error('Note labels allocated a full-size canvas')
 useStore.setState({showBarNumbers:false})
 changeLayout({labels:'none'})
 await frame();await frame()
 if(labels.width!==1)throw Error('Disabled label canvas retained full size')
 useStore.setState({showBarNumbers:savedBars})
 changeLayout({labels:savedLabels})
 await frame();await frame()
 const top=()=>document.querySelector('[data-loop-end]')?.getBoundingClientRect().top
 const first=top()
 if(!Number.isFinite(first))throw Error('Missing loop marker')
 const renderer = document.querySelector('canvas[data-waterfall]')?.dataset.waterfall
 if(renderer!=='webgl2')throw Error('Expected WebGL2 for Wait, got '+renderer)
 const lighting=document.querySelector('[data-key-lighting="webgl2"]')
 if(!lighting||getComputedStyle(lighting).pointerEvents!=='none')
   throw Error('Unexpected keyboard lighting backend')
 useStore.setState({showFrameStats:true,graphicsQuality:'High'})
 await frame();await frame()
 const spawn=GpuWaterfall.prototype.spawn
 let sustained=0
 GpuWaterfall.prototype.spawn=function(...args){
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
 GpuWaterfall.prototype.spawn=spawn
 if(sustained!==atRelease)throw Error('Sustained strikes continued after release')
 await new Promise(resolve=>setTimeout(resolve,1500))
 const meter=window.testMeter()
 if(!meter.release?.peakMs || !meter.fps || performance.now()-meter.lastActive>500)
   throw Error('Release or mist frame missing '+JSON.stringify(meter))
 useStore.setState({showFrameStats:s.showFrameStats,graphicsQuality:s.graphicsQuality})
 await frame();await frame()
 if(useWaiting.getState().at!==wait.at||top()!==first)throw Error('Wrong key or partial chord advanced the roll')
 const advance=GpuWaterfall.prototype.advanceTime
 let clockFrames=0
 GpuWaterfall.prototype.advanceTime=function(time){clockFrames++;return advance.call(this,time)}
 const start=performance.now()
 press(keys.at(-1))
 const next=useWaiting.getState().at
 if(!(next>wait.at))throw Error('Chord did not advance Wait: '+keys)
 const points=new Set()
 while(performance.now()-start<800){await frame(); points.add(top())}
 GpuWaterfall.prototype.advanceTime=advance
 if(clockFrames<points.size/2)throw Error('Wait rebuilt geometry during scrolling '+JSON.stringify({clockFrames,positions:points.size}))
 const last=top()
 if(points.size<4||!(last>first)||useWaiting.getState().at!==next)throw Error('Wait failed to scroll then hold '+JSON.stringify([first,last,[...points]]))
 await frame();await frame()
 if(top()!==last)throw Error('Waterfall moved past the next cue')
 // No queued hit or held key should be needed to wake a resting roll.
 useStore.setState({hitEffectsEnabled:false})
 await frame();await frame()
 await new Promise(resolve=>setTimeout(resolve,180))
 const still=top()
 const pending=[...new Set(useWaiting.getState().step.map(i=>currentMatcher().expected[i].midi))]
 const writes=[]
 const stop=useStore.subscribe((state,prev)=>{
   if(state.currentTime!==prev.currentTime)writes.push(state.currentTime)
 })
 try { for(const pitch of pending)press(pitch) } finally {stop()}
 if(writes.length!==1)throw Error('Expected one playhead update for the entire chord '+JSON.stringify(writes))
 await new Promise(resolve=>setTimeout(resolve,750))
 if(!(top()>still))throw Error('Sleeping Wait roll missed effects-off chord')
 useStore.setState({hitEffectsEnabled:true})
 return points.size
}
const {useMidiSettings}=await import('/src/store/midiSettings')
window.midiStore=useMidiSettings
window.mockInstrument=(active,connected=active,loading=false)=>{
 useStore.setState({audioEngine:'external'})
 useMidiSettings.setState({vstMode:active,externalOutput:active?'vst3:test':'',externalConnected:connected,vstLoading:loading})
}
const {default:App}=await import('/src/App')
const {HitEffectsRenderer}=await import('/src/components/PianoRoll/HitEffects')
const {Container,Application,Graphics}=await import('pixi.js')
window.reviewFixture={
 Graphics,
 state:(await import('/src/practice/reviewState')).useReview,
 api:await import('/src/practice/review')
}
const {StrikeLight}=await import('/src/components/PianoRoll/StrikeLight')
const {GpuWaterfall}=await import('/src/components/PianoRoll/GpuWaterfall')
const {BarSprites}=await import('/src/components/PianoRoll/BarSprites')
if(window.forceCachedRoll) GpuWaterfall.create=()=>null
const {WaterfallBars}=await import('/src/components/PianoRoll/WaterfallBars')
window.effectsFixture={WaterfallBars,Application,HitEffectsRenderer,Container,StrikeLight,BarSprites,GpuWaterfall}
const {useTraining}=await import('/src/practice/training')
useStore.setState({settingsPanelOpen:!android,libraryFolder:android?null:'Pop',libraryFiles:['Simple','Easy'].map(name=>({path:'Pop/Exercise - '+name+'.mid',name}))})
window.courseModule = await import('/src/store/curriculum')
window.testCourse = window.courseModule.useCourse
window.testTraining = useTraining
useTraining.setState({open:true})
let mobile
if(android){
const {installTouchShim}=await import('/src/platform/android/touchShim')
installTouchShim()
const {default:Transport,mobileSettings:settings,AndroidOctaveControls:OctaveControls}=await import('/src/platform/android/AndroidTransport')
const {default:Library}=await import('/src/platform/android/AndroidLibrary')
const {default:Tracks}=await import('/src/platform/android/AndroidTracks')
mobile={Transport,settings,OctaveControls,Library,Tracks,Lifecycle:()=>null}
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
  if (['/spessasynth_processor.min.js', '/GeneralUser-GS.sf2'].includes(req.url)) {
    res.setHeader('Content-Type', req.url.endsWith('.js') ? 'text/javascript' : 'application/octet-stream')
    res.end(readFileSync((req.url.endsWith('.js') ? 'node_modules/spessasynth_lib/dist' : 'public') + req.url))
    return
  }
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
  for (const platform of process.env.PRAXIANO_VELOCITY_ONLY ? ['desktop'] : process.env.PRAXIANO_ANDROID_ONLY ? ['android'] : process.env.PRAXIANO_FULLSCREEN_ONLY ? ['desktop','mac','android'] : ['desktop','android']) {
    const android = platform === 'android'
    const rotate = android && !!process.env.PRAXIANO_ROTATE
    const page = await browser.newPage(
      android
        ? { hasTouch: true, deviceScaleFactor: Number(process.env.PRAXIANO_PHONE_DPR || 1), viewport: rotate ? {width:375,height:812} : { width: 812, height: 375 } }
        : {
            userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
            hasTouch: !process.env.PRAXIANO_QUICK_ONLY,
            viewport: { width: 1440, height: 820 },
          },
    )
    const errors = []
    const profile = process.env.PRAXIANO_PROFILE_KEYS ? (await import('./profile-keyboard.mjs')).profileKeyboard : null
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.stack?.slice(0, 500))
    })
    page.on('console', (m) => {
      if (m.type() === 'error') console.log(m.text().slice(0, 180))
    })
    if (process.env.PRAXIANO_VELOCITY_ONLY) await page.addInitScript(() => {
      const controller = () => Object.assign(new EventTarget(), {id:'controller',type:'input',state:'connected',
        name:'Velocity test', manufacturer:'Test',connection:'open'})
      let input = controller()
      const access = {inputs:new Map([[input.id,input]]),outputs:new Map()}
      navigator.requestMIDIAccess = async () => access
      const strike = (port, velocity) => {
        const data = new Uint8Array([144,60,velocity])
        port.dispatchEvent(Object.assign(new Event('midimessage'),{data}))
      }
      window.strike = velocity => strike(input, velocity)
      window.replaceController = () => {
        const old = input
        input = controller()
        access.inputs.set(input.id, input)
        access.onstatechange()
        access.onstatechange()
        strike(old, 64)
        strike(old, 0)
      }
    })
    if (process.env.PRAXIANO_AUDIO_ONLY) await page.addInitScript(() => {
      window.gainReads = 0
      const read = AnalyserNode.prototype.getFloatTimeDomainData
      AnalyserNode.prototype.getFloatTimeDomainData = function(data) {
        window.gainReads++
        return read.call(this, data)
      }
    })
    if (process.env.PRAXIANO_CACHED_ONLY) await page.addInitScript(() => { window.forceCachedRoll = true })
    await page.goto('http://127.0.0.1:' + server.address().port + (android ? '#android' : platform === 'mac' ? '#mac' : ''))
    page.setDefaultTimeout(10000)
    const click = async (name) => {
      const nav = page.locator('.ws-player-nav:visible [aria-keyshortcuts]:visible').filter({hasText:new RegExp('^'+name+'$')})
      if (['Home','Library','Play','Practice','Exercises','Progress','Studio'].includes(name)) {
        if (await nav.count()) return nav.first().click()
        await page.locator('[data-player-menu]').click()
        return page.locator('.ws-menu-navigation').getByRole('button',{name,exact:true}).click()
      }
      await page.locator('.ws-player-nav:visible, .training-panel').getByRole('button',{name,exact:true}).first().click()
    }
    const detail = id => page.locator('[data-menu-page="'+id+'"]').click()
    await page.locator('.ws-hero').waitFor()
    async function checkPlaybackLights() {
      await page.locator('[data-android-note="61"]').first().waitFor()
      // Playback colour changes and live input share the same key.
      await page.evaluate(async () => {
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
        const key = document.querySelector('[data-android-note="61"]')
        const lights = window.playbackLights
        try {
          lights.stage(61, '#318aff', 5000)
          lights.publish()
          await frame()
          const blue = key.style.getPropertyValue('--pressed-key')
          if (!key.hasAttribute('data-key-glow') || !blue) throw Error('Playback did not light the key')
          lights.stage(61, '#ff7108', 5000)
          lights.publish()
          await frame()
          if (key.style.getPropertyValue('--pressed-key') === blue) throw Error('Playback colour failed to change')
          window.liveKeys.setState({midiHeldKeys:new Set([61])})
          lights.clearAllKeys()
          await frame()
          if (!key.hasAttribute('data-key-glow')) throw Error('Playback release cleared a held note')
        } finally {
          lights.clearAllKeys()
          window.liveKeys.setState({midiHeldKeys:new Set()})
        }
        await frame()
        if (key.hasAttribute('data-key-glow')) throw Error('Lighting stuck after both releases')
      })
    }
    if (process.env.PRAXIANO_LIGHTS_ONLY) {
      await click('Play')
      await checkPlaybackLights()
      await page.evaluate(async () => {
        const { rescanMidiDevices, midiStore: useMidiSettings, lightOutput: { tryKeyLights, lightChordForTest, setLightSource } } = window
        const name = 'Test Piano'
        const sent = []
        const port = { name, state: 'connected', send: bytes => sent.push(bytes) }
        Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true,
          value: async () => ({ inputs: new Map(), outputs: new Map([['output', port]]) }) })
        await rescanMidiDevices()
        useMidiSettings.setState({ devices: [{ key: name, connected: true, portIds: ['input'] }],
          keyLightsEnabled: true, keyLights: { [name]: { mode: 'notes', channel: 1 } } })
        const lights = window.playbackLights
        lights.stage(61, '#318aff', 5000)
        lights.publish()
        await Promise.resolve()
        setLightSource(() => ({ colours: new Map([[64, '#318aff']]) }))
        await Promise.resolve()
        lights.clearAllKeys()
        await Promise.resolve()
        tryKeyLights()
        lightChordForTest([67], 30)
        await new Promise(resolve => setTimeout(resolve, 300))
        useMidiSettings.setState({ keyLightsEnabled: false })
        await Promise.resolve()
        const sequence = sent.map(([status, note]) => status === 144 ? note : -note).join()
        if (sequence !== '61,-61,64,-64,67,-67,64,-64') throw Error('Unexpected light sequence ' + sequence)
      })
      if (errors.length) throw Error(errors.join(' '))
      console.log('Playback lighting passed',platform)
      await page.close()
      continue
    }
    if (process.env.PRAXIANO_DRIVERS_ONLY) {
      await click('Play')
      await page.evaluate(() => {
        window.testStudio()
        window.store.setState({ audioEngine: 'samples', soundfontDriver: 'samples' })
        window.store.getState().openSettingsWindow('audio')
      })
      const card = page.locator('[data-setting-card="soundEngine"]')
      const driver = card.getByRole('group', { name: 'Audio driver', exact: true })
      const button = name => card.getByRole('button', { name, exact: true })
      await card.waitFor()
      if (android) {
        if (await driver.count() || await button('VST3').count()) throw Error('Windows drivers visible on Android')
      } else {
        await page.evaluate(() => {
          window.electronAPI.vst.open = async (_, driver) => { window.pluginDriver = driver; return 'Test piano' }
          window.electronAPI.vst.command = cmd => { if (cmd === 'device') window.deviceOpened = 'vst' }
          window.midiStore.setState({ lastVst: 'vst3:test' })
        })
        await page.locator('[data-setting-card="latencyOffset"]').waitFor()
        await button('ASIO').click()
        await page.waitForFunction(() => window.testDriver === 'asio')
        await button('Device, sample rate and buffer').click()
        await page.waitForFunction(() => window.deviceOpened === 'soundfont')
        await button('VST3').click()
        await page.waitForFunction(() => window.pluginDriver === 'asio')
        await page.locator('[data-setting-card="vstInstrument"]').waitFor()
        if (await page.locator('[data-setting-card="soundFonts"]').count()) throw Error('SoundFonts visible in VST3')
        await button('Device, sample rate and buffer').click()
        await page.waitForFunction(() => window.deviceOpened === 'vst')
        await button('WASAPI Exclusive').click()
        await page.waitForFunction(() => window.pluginDriver === 'exclusive')
        await button('SoundFont').click()
        await page.waitForFunction(() => window.testDriver === 'exclusive')
        await page.locator('[data-setting-card="soundFonts"]').waitFor()
        if (await page.locator('[data-setting-card="vstInstrument"]').count()) throw Error('VST3 visible in SoundFont')
        await button('WASAPI Shared').click()
        await page.waitForFunction(() => window.testDriver === 'shared')
        await button('Standard').click()
        await page.waitForFunction(() => window.store.getState().audioEngine === 'samples')
        for (const name of ['Basic','MIDI']) {
          await button(name).click()
          await driver.waitFor({ state: 'hidden' })
        }
        await button('General MIDI').click()
        await page.waitForFunction(() => window.midiStore.getState().generalMidi)
        await button('Instrument').click()
        await page.waitForFunction(() => !window.midiStore.getState().generalMidi)
        await page.getByRole('dialog', { name: 'Settings', exact: true }).getByRole('button', { name: 'Close', exact: true }).click()
        await page.locator('[data-player-menu]').click()
        const shortcut = page.getByRole('button', { name: 'VST Instrument', exact: true })
        if (await shortcut.count()) throw Error('VST shortcut visible with MIDI output')
        await page.evaluate(() => {
          window.electronAPI.vst.command = cmd => { window.instrumentCommand = cmd }
          window.mockInstrument(true)
        })
        await shortcut.click()
        await page.locator('.ws-player-menu').waitFor({ state: 'hidden' })
        await page.waitForFunction(() => window.instrumentCommand === 'editor')
      }
      if (errors.length) throw Error(errors.join(' '))
      console.log('Audio driver settings passed',platform)
      await page.close()
      continue
    }
    if (process.env.PRAXIANO_VELOCITY_ONLY) {
      await click('Play')
      await page.evaluate(() => {
        window.velocities = []
        window.electronAPI.vst.open = async () => "Test piano"
        window.electronAPI.vst.command = cmd => {
          if (Array.isArray(cmd) && (cmd[0]&240)===144 && cmd[2]) window.velocities.push(cmd[2])
        }
        window.mockInstrument(true,false,true)
      })
      await page.waitForFunction(() => window.midiStore.getState().externalConnected)
      await page.evaluate(() => window.store.getState().openSettingsWindow('audio'))
      const strikes = () => page.evaluate(() => {
        window.velocities = []
        for (const velocity of [1,32,64,96,127]) { window.strike(velocity); window.strike(0) }
        return window.velocities
      })
      const values = await strikes()
      if (values.join() !== "1,32,64,96,127") throw Error("Changed default velocities")
      await page.evaluate(() => {
        window.strike(90)
        if (!window.liveKeys.getState().midiHeldKeys.has(60)) throw Error('Missing held MIDI note')
        window.velocities = []
        window.replaceController()
        if (window.liveKeys.getState().midiHeldKeys.has(60)) throw Error('Replacement left a stuck note')
        if (window.velocities.length) throw Error('Replaced MIDI port still plays')
      })
      if ((await strikes()).join() !== values.join()) throw Error('Replacement MIDI port missing or doubled notes')
      await page.evaluate(() => window.midiStore.getState().set({velocityCurve:'softer'}))
      if ((await strikes()).join() !== [1,32,64,96,127].map(v=>Math.round(127*(v/127)**0.4)).join()) throw Error('Global Softer response')
      if (errors.length) throw Error(errors.join(' '))
      console.log('VST3 velocity checks passed',values)
      await page.close()
      continue
    }
    if (android && process.env.PRAXIANO_LIBRARY_WINDOW_ONLY) {
      await click('Play')
      await page.evaluate(() => window.store.setState({keyboardSize:25}))
      const open = page.locator('.android-transport [data-library-toggle]')
      const drawer = page.locator('.player-drawer')
      const idle = page.locator('[data-fullscreen-player][data-idle-player]')
      const checkTouch = async button => {
        if (!await button.evaluate(el => {
          const style = getComputedStyle(el)
          return style.outlineStyle === 'none' && style.webkitTapHighlightColor === 'rgba(0, 0, 0, 0)'
        })) throw Error('Android touch highlight')
      }
      for (const [width,height] of [[375,812],[812,375]]) {
        await page.setViewportSize({width,height})
        await idle.waitFor({timeout:6500})
        for (const label of ['Higher octave','Lower octave']) {
          const button = page.locator('.android-octave-controls').getByLabel(label)
          await button.tap()
          await checkTouch(button)
        }
        const roll = await page.locator('[data-piano-roll-area]').first().boundingBox()
        await page.touchscreen.tap(roll.x + 80, roll.y + 20)
        await open.tap()
        await drawer.locator('.drawer-close').tap()
        await drawer.waitFor({state:'detached'})
        await checkTouch(open)
        await idle.waitFor({timeout:6500})
        if (height > width) continue
        await page.keyboard.press('Tab')
        await idle.waitFor({state:'detached'})
        if (await page.evaluate(() => document.documentElement.hasAttribute('data-android-touch')))
          throw Error('Keyboard navigation still in touch mode')
      }
      await page.reload()
      await page.locator('.ws-hero').waitFor()
    }
    if (process.env.PRAXIANO_LIBRARY_WINDOW_ONLY) {
      await click('Play')
      const library = page.locator('.player-drawer')
      const bounds = async () => Promise.all(['[data-piano-roll-area]', '[data-keyboard-keys]'].map(selector => page.locator(selector).first().boundingBox()))
      const close = library.getByRole('button',{name:'Close Library'})
      await page.locator('[data-keyboard-keys]').first().waitFor()
      await library.waitFor({state:'detached'})
      await page.waitForTimeout(400)
      const before = await bounds()
      await click('Library')
      await close.waitFor()
      const box = await library.boundingBox()
      if (!box || box.x !== 0 || (android ? box.width !== 812 : box.width < 260 || box.width > 601))
        throw Error('Library footprint '+JSON.stringify(box))
      if (!android) {
        const edge = library.getByRole('separator')
        await edge.press('Home')
        await edge.press('ArrowRight')
        if (await edge.getAttribute('aria-valuenow') !== '265') throw Error('Resize failed')
        const rect = await edge.boundingBox()
        await page.mouse.move(rect.x + 2, rect.y + 50)
        await page.mouse.down()
        await page.mouse.move(rect.x + 42, rect.y + 50, {steps:4})
        await page.waitForFunction(()=>document.querySelector('.drawer-resize')?.getAttribute('aria-valuenow')==='305')
        if (await page.evaluate(()=>window.store.getState().libraryWidth)!==265) throw Error('Drag updated saved width before release')
        await page.mouse.up()
        await page.waitForFunction(()=>window.store.getState().libraryWidth===305)
        const touch = await page.context().newCDPSession(page)
        const handle = await edge.boundingBox()
        const dragTouch = (type,dx=0) => touch.send('Input.dispatchTouchEvent', {
          type, touchPoints: ['touchCancel','touchEnd'].includes(type) ? [] : [{x:handle.x+2+dx,y:handle.y+40}],
        })
        await dragTouch('touchStart')
        await dragTouch('touchMove',40)
        await page.waitForFunction(()=>document.querySelector('.drawer-resize')?.getAttribute('aria-valuenow')==='345')
        await dragTouch('touchCancel')
        await page.waitForFunction(()=>document.querySelector('.drawer-resize')?.getAttribute('aria-valuenow')==='305')
        await touch.detach()
        await page.mouse.move(handle.x+2,handle.y+50)
        await page.mouse.down()
        await page.mouse.move(handle.x+42,handle.y+50)
        await page.setViewportSize({width:812,height:375})
        await edge.waitFor({state:'detached'})
        await page.mouse.up()
        await page.setViewportSize({width:1440,height:820})
        await edge.waitFor()
        if (await edge.getAttribute('aria-valuenow')!=='305') throw Error('Interrupted resize changed saved width')
        if (!await library.evaluate(el => {
          const r = el.getBoundingClientRect()
          return [r.top+30,r.bottom-30].every(y=>el.contains(document.elementFromPoint(r.left+100,y)))
        })) throw Error('Library behind player')
      }
      if (JSON.stringify(before) !== JSON.stringify(await bounds())) throw Error('Opening Library shifted the player '+JSON.stringify([before,await bounds()]))
      const songs = library.locator('[data-ui="library-song"]')
      const lastSong = songs.filter({hasText:'Scroll 0999'})
      if (!android) {
        await page.evaluate(() => window.store.setState({
          libraryFolder:'Pop',
          libraryFiles:Array.from({length:1000},(_,i)=>{
            const name = 'Scroll '+String(i).padStart(4,'0')+'.mid'
            return {name,path:(i===1?'Pop/Favorites/':'Pop/')+name}
          })
        }))
        await library.locator('[data-library-folder="Favorites"]').click()
        const folder = page.locator('[data-library-folder-box]')
        await folder.waitFor()
        await page.waitForTimeout(250)
        if ((await folder.boundingBox()).x < (await library.boundingBox()).width) throw Error('Folder overlaps Library')
        await folder.click()
        await close.waitFor()
        await page.mouse.click(1180,350)
        await library.waitFor({state:'detached'})
        await folder.waitFor({state:'detached'})
        await click('Library')
        await close.waitFor()
        const first = songs.filter({hasText:'Scroll 0000'})
        await first.locator('button').first().focus()
        await first.evaluate(row => {
          const list = row.closest('[style*="overflow-y: auto"]')
          list.scrollTop = list.scrollHeight
        })
        await lastSong.waitFor()
        if (!await first.evaluate(row=>row.contains(document.activeElement))) throw Error('Scroll lost keyboard focus')
        if (await songs.count()>50) throw Error('Library rendered too many songs')
      }
      await close.click()
      await library.waitFor({state:'detached'})
      if (!android) await page.locator('[data-library-toggle]:focus').waitFor()
      if (JSON.stringify(before) !== JSON.stringify(await bounds())) throw Error('Closing Library shifted the player')
      await click('Library')
      await close.waitFor()
      if (!android && await library.getByRole('separator').getAttribute('aria-valuenow') !== '305') throw Error('Width lost')
      if (!android) await lastSong.waitFor()
      await close.focus()
      await page.keyboard.press('Escape')
      await library.waitFor({state:'detached'})
      if (!android) {
        await page.locator('[data-library-toggle]:focus').waitFor()
        await page.locator('[data-fullscreen-toggle]').click()
        await page.locator('[data-fullscreen-player]').waitFor()
        await page.waitForTimeout(400)
        const fullBounds = await bounds()
        await click('Library')
        await close.waitFor()
        const toolbar = await page.locator('.pf-bar').boundingBox()
        if ((await library.boundingBox()).y < toolbar.y + toolbar.height - 1) throw Error('Toolbar covers Library')
        if (JSON.stringify(fullBounds) !== JSON.stringify(await bounds())) throw Error('Fullscreen Library shifted player')
        await close.click()
      }
      if (errors.length) throw Error(errors.join(' '))
      await click('Library')
      await close.waitFor()
      await page.evaluate(() => {
        window.playTestNote(64,true)
        window.playTestNote(64,false)
      })
      await library.waitFor({state:'detached'})
      await page.evaluate(async () => {
        const {scan, useCourse} = window.courseModule
        const api = window.electronAPI
        const files = Array.from({length:1000}, (_,i) => ({path:'cached/'+i+'.mid'}))
        let snapshot, reads = 0
        api.catalogue = async ({paths,write}) => {
          if (write) throw Error('Unexpected reanalysis of cached song')
          return paths.map(path => ({path, stamp:'2/10/1'}))
        }
        api.statFiles = async paths => {
          snapshot ??= useCourse.getState().items
          reads++
          return paths.map(path => ({path,mtime:1,size:10}))
        }
        useCourse.setState({paused:false})
        const stop = scan(files)
        try {
          for (let i=0; i<200; i++) {
            await new Promise(resolve => setTimeout(resolve, 20))
            if (!useCourse.getState().busy && reads) break
          }
          const {checked,items,error,busy} = useCourse.getState()
          if (busy || error || checked !== files.length || reads !== 8 || snapshot !== items)
            throw Error('Cached library scan '+JSON.stringify({busy,error,checked,reads,stable:snapshot===items}))
        } finally {
          stop()
        }
      })
      console.log('Floating Library passed',platform)
      await page.close()
      continue
    }
    if (process.env.PRAXIANO_SETTINGS_ONLY) {
      const dialog = page.getByRole('dialog', { name: 'Settings', exact: true })
      const category = dialog.locator('.settings-category')
      const section = dialog.locator('.settings-section')
      const content = dialog.locator('[data-settings-content]')
      const sizes = android ? [[320,568],[360,800],[375,812],[568,320],[640,320],[812,375],[915,412],[768,1024]]
        : [[1440,900],[740,700],[812,375]]
      for (const [width,height] of sizes) {
        await page.setViewportSize({ width,height })
        await page.evaluate(() => window.store.getState().openSettingsWindow('practice'))
        await dialog.locator('[data-setting-card=practiceAutoStartWait]').waitFor()
        await page.waitForTimeout(125)
        const compact = await category.isVisible()
        if ((width <= 740 || height <= 480) && !compact) throw Error('Expected compact Settings')
        if (width === 812 && android && await content.evaluate(el=>el.clientWidth) < 800) throw Error('Landscape sidebar')
        if (width === 640 && await dialog.locator('[data-setting-card=practiceAutoStartWait] [role=switch]').evaluate(el=>el.getBoundingClientRect().bottom>innerHeight))
          throw Error('Wait below fold')
        if (compact) {
          if (await dialog.locator('[data-settings-header]').evaluate(el=>el.offsetHeight>60)) throw Error('Two-row header')
          await dialog.locator('.settings-find').click()
          await dialog.locator('[data-settings-search]').fill('mastery goals')
          await dialog.locator('[data-settings-result=learningPreferences]').waitFor()
          await dialog.locator('.settings-cancel').click()
          await dialog.locator('[data-setting-card=practiceAutoStartWait]').waitFor()
        }
        if (android && width === 375) {
          const guidance = dialog.locator('.settings-disclosure > button').first()
          await guidance.click()
          await page.setViewportSize({width:812,height:375})
          await dialog.locator('[data-setting-card=handTags]').waitFor()
          await page.setViewportSize({width,height})
          const offset = await content.evaluate(el => { el.scrollTop = 180; return el.scrollTop })
          await page.keyboard.press('Control+f')
          await dialog.locator('[data-settings-search]').fill('hand tags')
          await dialog.locator('[data-settings-result=handTags]').waitFor()
          await dialog.locator('.settings-cancel').click()
          await dialog.locator('[data-setting-card=handTags]').waitFor()
          if (await content.evaluate(el => el.scrollTop) < offset - 1) throw Error('Search lost scroll')
          await page.evaluate(()=>window.computer.useComputerPiano.setState({enabled:true}))
        }
        if (width === 375 || width === 1440 || width === 640) {
          const input = dialog.locator('[data-settings-search]')
          for (const [term,id] of [['tempo warnings','tempoWarnings'],['triplets','scoreTriplets'],['latency','latencyOffset'],['mastery goals','learningPreferences']]) {
            await page.keyboard.press('Control+f')
            await input.fill(term)
            if (id === 'learningPreferences') {
              await input.press('ArrowDown')
              await dialog.locator('[data-settings-result=learningPreferences]:focus').waitFor()
              await page.keyboard.press('ArrowUp')
              await input.press('Enter')
            } else await dialog.locator('[data-settings-result='+id+']').click()
            await dialog.locator('[data-setting-card='+id+']:focus').waitFor()
          }
          await page.evaluate(()=>window.store.getState().openSettingsWindow('sync'))
          await dialog.locator('.sync-fields').evaluate(el=>{el.closest('details').open=true})
          const device = dialog.getByLabel('Device name')
          await device.fill('Unsaved phone name')
          await page.keyboard.press('Control+f')
          await input.fill('wait')
          await dialog.locator('[data-settings-result=practiceAutoStartWait]').waitFor()
          if (android) {
            if (await dialog.evaluate(el => el.dispatchEvent(new Event('cancel',{cancelable:true}))))
              throw Error('Android Back closed settings during search')
          } else await page.keyboard.press('Escape')
          await device.waitFor()
          if (await device.inputValue() !== 'Unsaved phone name') throw Error('Search discarded the Sync draft')
        }
        if (width === 320 || width === 1440) {
          await page.evaluate(() => {
            window.midiStore.setState({
              devices: [
                {key:'controller',name:'Bluetooth MIDI controller with a very long name '+ 'A'.repeat(55),connected:true,portIds:['port1']},
                {key:'old',name:'Disconnected keyboard',connected:false,portIds:[]},
              ],
              accessError:null, listenMode:'selected', selectedDevices:[], keyRanges:{controller:{low:36,high:84}},
            })
            window.store.getState().openSettingsWindow('midi')
          })
          const device = dialog.locator('.settings-device').first()
          await device.locator('.settings-device-name').click()
          await page.waitForFunction(()=>window.midiStore.getState().selectedDevices.includes('controller'))
          await device.getByRole('button',{name:'Controller octave down'}).click()
          await page.waitForFunction(()=>window.midiStore.getState().keyRanges.controller.low===24)
          await device.getByRole('button',{name:'Controller octave up'}).click()
          await page.waitForFunction(()=>window.midiStore.getState().keyRanges.controller.low===36)
          await dialog.locator('.settings-device').last().getByRole('button',{name:'Forget'}).waitFor()
          if (await device.evaluate(el=>[el,...el.querySelectorAll('button,strong')].some(n=>n.scrollWidth>n.clientWidth+1)))
            throw Error('MIDI controller name or action clipped')
          await page.evaluate(()=>window.store.getState().openSettingsWindow('advanced'))
          await dialog.getByRole('button',{name:'Reset MIDI settings…',exact:true}).waitFor()
          if (!android) await dialog.getByRole('button',{name:'Reset settings…',exact:true}).waitFor()
          await page.evaluate(()=>window.store.getState().openSettingsWindow('keyboard'))
          const typing = dialog.getByRole('switch',{name:'Computer keyboard',exact:true})
          await typing.click()
          await dialog.getByRole('button',{name:'Raise octave'}).waitFor()
          await typing.click()
          await page.evaluate(()=>window.store.getState().openSettingsWindow('midi'))
          if (android) {
            if (await category.locator('option[value="controls"]').count()) throw Error('Obsolete Controls group')
            await dialog.getByRole('button',{name:'Bluetooth MIDI',exact:true}).waitFor()
            await category.selectOption('piano-roll')
            await dialog.getByRole('combobox',{name:'Orientation',exact:true}).waitFor()
            await category.selectOption('keyboard')
            await dialog.getByRole('button',{name:'25',exact:true}).click()
            await page.waitForFunction(()=>window.savedSize==='25')
            await dialog.getByRole('button',{name:'37',exact:true}).click()
            await page.waitForFunction(()=>window.savedSize==='37')
            await page.evaluate(()=>window.store.getState().setKeyboardSize(49))
            if (await page.evaluate(()=>window.savedSize!=='37')) throw Error('Automatic range replaced keyboard preference')
          }
        }
        if (width === 375 || width === 1440) {
          await page.evaluate(()=>window.store.setState({hitEffectsEnabled:true}))
          await page.keyboard.press('Control+f')
          await dialog.locator('[data-settings-search]').fill('visual preset')
          await dialog.locator('[data-settings-result=visualEffects]').click()
          await dialog.getByRole('combobox', { name: 'Waterfall effects' }).waitFor()
        }
        const groups = await category.locator('option').evaluateAll(list=>list.map(o=>o.value))
        if (groups.filter(id => id !== 'devtools').length !== 9 || !groups.includes('advanced')) throw Error('Unexpected categories '+groups)
        if (groups.includes('appearance')) throw Error('Unexpected separate Appearance page')
        if (groups.includes('language')) throw Error('Unexpected language settings')
        for (const group of groups) {
          await page.evaluate(id => window.store.getState().openSettingsWindow(id),group)
          await page.waitForFunction(id=>document.querySelector('.settings-category')?.value===id, group)
          const tabs = dialog.getByRole('tab')
          const count = compact ? await section.locator('option').count() : await tabs.count()
          for (let index=0;index<Math.max(count,1);index++) {
            if (index) {
              if (compact) await section.selectOption(String(index))
              else await tabs.nth(index).click()
            }
            await dialog.evaluate(el=>{
              el.querySelectorAll('.settings-disclosure > button[aria-expanded=false]').forEach(btn=>btn.click())
              el.querySelectorAll('details').forEach(detail=>detail.open=true)
            })
            if (await dialog.locator("[data-setting-card=tours]").count()) throw Error("Unexpected onboarding controls")
            if (group === 'piano-roll' && [320,640,1440].includes(width)) {
              await dialog.locator('[data-setting-card=fullscreen]').waitFor()
              if (await dialog.locator('[data-setting-card=appZoom]').count() !== (android ? 0 : 1))
                throw Error('Unexpected App Zoom availability')
              const playbar = dialog.locator('[data-setting-card=playbar]')
              await playbar.getByRole('switch', {name:'Show playbar'}).waitFor()
              await playbar.getByRole('switch', {name:'Show during practice'}).waitFor()
              await playbar.getByRole('slider', {name:'Distance above keys'}).waitFor()
              await playbar.getByRole('switch', {name:'Dim below playbar'}).waitFor()
              const preset = dialog.getByRole('combobox',{name:'Waterfall effects'})
              if (await dialog.locator('[data-setting-card=visualEffects]').getByRole('switch').count())
                throw Error('Duplicate waterfall effects switch')
              const names = await preset.locator('option').allTextContents()
              if (names.join('|') !== 'Off|Subtle|Glow|Mist|Cinematic') throw Error('Unexpected waterfall presets '+names)
              await preset.selectOption({label:'Off'})
              if (await page.evaluate(() => window.store.getState().hitEffectsEnabled)) throw Error('Effects still enabled')
              await preset.selectOption({label:'Cinematic'})
              if (!await page.evaluate(() => window.store.getState().hitEffectsEnabled)) throw Error('Effects still disabled')
              if (await dialog.locator('.particle-colour').count()) throw Error('Unexpected particle colour override')
              await preset.selectOption({label:'Mist'})
            }
            if (group === 'keyboard') {
              const keys = dialog.locator('[data-setting-card=keyRange] button')
              for (const n of [25,32,37,49,61,73,76,88,97]) {
                if (!(await keys.filter({hasText:new RegExp('^'+n+'$')}).count())) throw Error('Missing size '+n)
              }
              if (await dialog.locator('[data-setting-card=portableKeyboards]').count()) throw Error('Unexpected portable switch')
            }
            if (group === 'piano-roll' && await dialog.locator('[data-setting-card=handColors],[data-setting-card=theme]').count())
              throw Error('Unexpected appearance override')
            await page.waitForTimeout(40)
            const failures = await dialog.evaluate((el, enlarge) => {
              const labels = enlarge ? [...el.querySelectorAll('button,select,input,summary,.settings-card-heading span')] : []
              const original = labels.map(n=>[n.style.fontSize,parseFloat(getComputedStyle(n).fontSize)])
              labels.forEach((n,i)=>{ n.style.fontSize = original[i][1]*1.3+'px' })
              const boxes = el.querySelectorAll('[data-settings-content],[data-setting-card],[data-settings-header],[role=tablist]')
              const bad = Array.from(boxes).filter(b=>b.scrollWidth > b.clientWidth + 2).map(b=>b.dataset.settingCard || b.tagName)
              labels.forEach((n,i)=>{ n.style.fontSize = original[i][0] })
              return bad
            }, width === 360 || width === 640)
            if (failures.length) throw Error([width,group,index,failures].join(' '))
          }
        }
        if (width===375) await page.evaluate(()=>window.computer.useComputerPiano.setState({enabled:false}))
        await dialog.getByRole('button',{name:'Close',exact:true}).click()
        console.log('Settings passed', android?'Android':'desktop',width,height,groups.length)
      }
      if (errors.length) throw Error(errors.join(' '))
      await page.close()
      continue
    }
    if (process.env.PRAXIANO_QUICK_ONLY) {
      await click('Play')
      await page.evaluate(() => window.showTestSong())
      const checkDesktopFit = async mode => {
        if (android) return
        for (const [width,height] of [[1366,768],[1280,680],[1024,576],[1440,820]]) {
          await page.setViewportSize({width,height})
          const bar = page.locator('.pf-bar')
          await bar.waitFor()
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
          const clipped = await bar.evaluate(node => {
            const bounds = node.getBoundingClientRect()
            return [...node.querySelectorAll('button,input,select')].filter(el => {
              const r = el.getBoundingClientRect()
              return r.width && r.height && (r.left < -1 || r.right > innerWidth+1 ||
                r.left < bounds.left-1 || r.right > bounds.right+1 || r.bottom > innerHeight+1)
            }).map(el => el.getAttribute('aria-label') || el.outerHTML.slice(0,60))
          })
          const overlapsCaption = await page.locator('.ws-player-nav').evaluate(nav => {
            const right = nav.getBoundingClientRect().right - parseFloat(getComputedStyle(nav).paddingRight)
            return [...nav.querySelectorAll('button')].some(button => {
              const box = button.getBoundingClientRect()
              return box.width && box.height && box.right > right + 1
            })
          })
          if (overlapsCaption) throw Error(mode+' navigation overlaps window controls at '+width)
          if (clipped.length) throw Error(mode+' toolbar clipped at '+width+': '+clipped.join(', '))
        }
      }
      await checkDesktopFit('Play')
      await page.evaluate(() => window.startTestPractice())
      await checkDesktopFit('Practice')
      if (!android) {
        const sizes = await page.locator('.pf-bar').evaluate(bar => {
          const step = bar.querySelector('.pf-speed button').getBoundingClientRect()
          return [...bar.querySelectorAll('.toolbar-icon-action, .pf-speed input')].every(el => {
            const r = el.getBoundingClientRect()
            return r.height === step.height && r.top === step.top &&
              (el.tagName === 'INPUT' || r.width === step.width)
          })
        })
        if (!sizes) throw Error('Toolbar buttons do not match the speed controls')
      }
      const songLabel = page.locator(android ? '.android-song-label' : '.pf-bar > strong')
      await songLabel.waitFor({state:'attached'})
      const expected = 'A long test title for the two hand dense chord exercise'
      if (await songLabel.textContent() !== expected || await songLabel.getAttribute('data-hint') !== expected)
        throw Error('Unexpected toolbar song title')
      await page.evaluate(() => {
        window.testWait.setState({holding:true})
        window.testFeedback.setState(s => ({hud:true,live:{...s.live,hit:3,extra:1,streak:2,verdict:'hit',at:1}}))
      })
      const stats = page.locator('[data-piano-roll-area] .practice-stats')
      await stats.waitFor()
      if (await page.locator('.practice-stats').count() !== 1 || !await stats.evaluate(el => {
        const box = el.getBoundingClientRect()
        const roll = el.closest('[data-piano-roll-area]').getBoundingClientRect()
        const style = getComputedStyle(el)
        return el.textContent.includes('75%') && el.textContent.includes('Streak 2') &&
          style.pointerEvents === 'none' && style.backgroundColor === 'rgba(0, 0, 0, 0)' &&
          Math.abs(box.left - roll.left - 10) <= 1 && Math.abs(box.top - roll.top - 10) <= 1
      })) throw Error('Practice stats overlay')
      if (await stats.locator('b').count()) throw Error('Unexpected correct key label')
      await page.evaluate(() => window.testFeedback.setState(s => ({
        live:{...s.live,extra:2,streak:0,verdict:'wrong',at:2}
      })))
      await stats.filter({hasText:'60%'}).waitFor()
      if (await stats.locator('b').count()) throw Error('Unexpected wrong key label')
      await page.evaluate(() => window.testFeedback.setState({hud:false}))
      await stats.waitFor({state:'detached'})
      await page.evaluate(() => {
        window.testWait.setState({holding:false})
        window.testFeedback.setState({hud:true})
      })
      const toolbar = page.locator(android ? '.android-transport' : '.pf-bar')
      if (await toolbar.locator('button:not([data-hint]):not([aria-haspopup="menu"]), input:not([data-hint])').count())
        throw Error('Toolbar control without a hint')
      for (const control of [page.locator('[data-player-menu]'), ...android ? [] : [page.locator('[data-fullscreen-toggle]')],
        toolbar.locator('[data-ui="practice-transport"]'), toolbar.locator('input[type=range]'),
        ...android ? [] : await toolbar.locator('.pf-speed .ws-stepper > *').all()]) {
        const hint = await control.getAttribute('data-hint')
        await control.hover()
        await page.getByText(hint, {exact:true}).last().waitFor({timeout:4000})
      }
      await page.mouse.move(15,200)
      const openQuick = async () => {
        if (await page.locator('.pf-bar [aria-label="Practice Controls"], .android-transport [aria-label="Practice Controls"]').count())
          throw Error('Unexpected Practice Controls shortcut')
        await page.locator('[data-player-menu]').click()
        const playback = page.locator('.ws-player-menu').getByRole('button', {name:'Playback Controls', exact:true})
        await playback.waitFor()
        if (await playback.evaluate(el => el.scrollWidth > el.clientWidth + 1)) throw Error('Playback Controls overflow')
        await page.locator('.ws-player-menu').getByRole('button', {name:'Practice Review', exact:true}).waitFor()
        await page.locator('.ws-player-menu').getByRole('button', {name:'Practice Controls', exact:true}).click()
      }
      const quick = page.getByRole('dialog', {name:'Practice Controls'})
      await page.locator('[data-player-menu]').click()
      const menuHint = page.locator('dialog.ws-player-menu[open]')
      const closeMenu = menuHint.locator('[data-menu-close]')
      await closeMenu.hover()
      const tip = menuHint.getByRole('tooltip')
      await page.waitForTimeout(600)
      if (await tip.count()) throw Error('Tooltip appeared before the hover delay')
      await tip.filter({hasText:'Close'}).waitFor({timeout:1000})
      await page.waitForTimeout(4250)
      if (!(await tip.isVisible())) throw Error('Tooltip disappeared too early')
      await tip.waitFor({state:'hidden', timeout:2500})
      await menuHint.locator('header strong').hover()
      await closeMenu.hover()
      await tip.filter({hasText:'Close'}).waitFor({timeout:3500})
      await menuHint.locator('header strong').hover()
      await tip.waitFor({state:'hidden', timeout:500})
      await closeMenu.click()
      await openQuick()
      await quick.getByRole('group',{name:'Hands',exact:true}).waitFor()
      await page.setViewportSize({width:568,height:320})
      const range = quick.locator('summary').filter({hasText:'Keyboard range'})
      await range.click()
      const choice = quick.locator('select.range-choice')
      for (const mode of ['skip','accompany','guided','auto','fold']) {
        await choice.selectOption(mode)
        if (await page.evaluate(() => window.store.getState().rangeMode) !== mode) throw Error('Range mode not applied')
      }
      if (await choice.evaluate(el => el.getBoundingClientRect().right > innerWidth)) throw Error('Range choice overflow')
      await range.click()
      const tracks = quick.locator('details.practice-mixer')
      if (await tracks.locator('.mix-rows').count()) throw Error('Collapsed tracks rendered')
      await tracks.locator('summary').click()
      await tracks.locator('.mix-rows').waitFor()
      await tracks.locator('summary').click()
      await tracks.locator('.mix-rows').waitFor({state:'detached'})
      await quick.getByText('Feedback',{exact:true}).click()
      await page.waitForFunction(() => {
        const column = document.querySelector('.quick-secondary')
        const label = column.querySelector('details[open] > label')
        if (!label) return false
        const bounds = column.getBoundingClientRect()
        return label.getBoundingClientRect().bottom <= bounds.bottom + 1 &&
          label.closest('details').getBoundingClientRect().top >= bounds.top - 1
      }, undefined, {timeout:3000})
      for (const [width,height] of [[320,480],[375,812],[568,320],[812,375],[768,1024],[1440,820]]) {
        await page.setViewportSize({width,height})
        if (await quick.getByText('Return home',{exact:true}).count()) throw Error('Unexpected Home shortcut in Practice Controls')
        await quick.locator('.quick-secondary > :last-child').scrollIntoViewIfNeeded()
        const errors = await quick.evaluate(dialog => {
          const rect = dialog.getBoundingClientRect()
          const problems = []
          if (!dialog.matches(':modal') || rect.left < 0 || rect.top < 0 ||
            rect.right > innerWidth || rect.bottom > innerHeight) problems.push('bounds')
          if (dialog.querySelector('header').getBoundingClientRect().top < rect.top) problems.push('header')
          const primary = dialog.querySelector('.quick-primary').getBoundingClientRect()
          const secondary = dialog.querySelector('.quick-secondary').getBoundingClientRect()
          if ((primary.right <= secondary.left) !== (dialog.clientWidth >= 548))
            problems.push('column layout')
          const controls = [...dialog.querySelectorAll('.quick-transport :is(.ws-stepper, .toolbar-icon-action)')]
          if (controls.length && (controls.length !== 3 || controls.some(el =>
            Math.abs(el.getBoundingClientRect().top - controls[0].getBoundingClientRect().top) > 1)))
            problems.push('speed/loop/metronome alignment')
          for (const el of dialog.querySelectorAll('.coach-options,.quick-primary,.quick-secondary,.quick-transport,button,summary')) {
            if (el.scrollWidth > el.clientWidth + 1) problems.push(el.className || el.textContent)
          }
          return problems
        })
        if (errors.length) throw Error('Practice Controls '+width+' '+JSON.stringify(errors))
      }
      if (!android) {
        const box = await quick.boundingBox()
        await page.mouse.move(box.x + 80, box.y + 20)
        await page.mouse.down()
        await page.mouse.move(box.x + 120, box.y + 50)
        await page.mouse.up()
        const moved = await quick.boundingBox()
        if (Math.abs(moved.x - box.x - 40) > 1 || Math.abs(moved.y - box.y - 30) > 1)
          throw Error('Practice Controls drag failed')
      }
      await page.keyboard.press('Escape')
      await quick.waitFor({state:'hidden'})
      await openQuick()
      await quick.waitFor()
      await page.mouse.click(2,2)
      await quick.waitFor({state:'hidden'})
      await page.setViewportSize({width:320,height:480})
      await openQuick()
      await quick.getByRole('button',{name:'Close',exact:true}).click()
      await quick.waitFor({state:'hidden'})
      if (errors.length) throw Error(errors.join(' '))
      console.log('Practice Controls passed', android ? 'Android' : 'desktop')
      await page.close()
      continue
    }
    if (process.env.PRAXIANO_PLAYBACK_ONLY) {
      // Android stays fullscreen. Enable musical information before testing
      // the Keyboard menu's chord display on the waterfall.
      if (android) {
        await page.evaluate(() => window.store.getState().openSettingsWindow('piano-roll'))
        const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
        const info = settings.getByRole('switch', { name: 'Show musical information in fullscreen' })
        await info.click()
        await settings.getByRole('button', {name:'Close',exact:true}).click()
      }
      await click('Play')
      const toggle = page.locator('[data-player-menu]')
      const menu = page.locator('dialog.ws-player-menu')
      const size = menu.getByRole('combobox',{name:'Keyboard size'})
      const bird = page.locator('button[aria-label="Free Play"]')
      async function checkFloor(selector) {
        const color = await page.locator(selector).evaluate(el => getComputedStyle(el).backgroundColor)
        if (color !== 'rgb(0, 0, 0)') throw Error(selector + ' background ' + color)
      }
      for (const mode of ['free','play','practice']) {
        if (mode === 'play') await page.evaluate(() => window.showTestSong())
        if (mode === 'practice') await page.evaluate(() => window.startTestPractice())
        if (!android && mode === 'practice') await page.locator('[data-fullscreen-toggle]').click()
        await checkFloor('.ws-playfield')
        if (mode === 'play') {
          await bird.waitFor()
          await page.evaluate(() => window.testTraining.setState({open:true}))
          await bird.waitFor({state:'detached'})
          await checkFloor('.training-panel')
          await toggle.waitFor()
          await page.evaluate(() => window.testCourse.setState({page:'studio'}))
          await page.locator('.ws-studio').getByText('Lesson editor',{exact:true}).click()
          await page.locator('.ws-tool [aria-label="Hand assignment"] .hand-review').waitFor()
          await page.evaluate(() => window.testCourse.setState({tool:''}))
          await page.evaluate(() => window.testCourse.setState({page:'exercises'}))
          await toggle.click()
          await detail('keyboard')
          await size.waitFor()
          await menu.locator('header [aria-label="Close"]').click()
          await page.evaluate(() => window.testCourse.setState({page:'today'}))
          await toggle.waitFor()
          await page.evaluate(() => window.testTraining.setState({open:false}))
          await bird.waitFor()
        } else await bird.waitFor({state:'detached'})
        if (await page.locator('[data-idle-player]').count()) {
          if (android) await page.touchscreen.tap(220,26)
          else await page.mouse.move(230,3)
        }
        await toggle.click()
        await menu.getByRole('button',{name:'Settings',exact:true}).waitFor()
        for (const [width,height] of [[320,480],[375,812],[568,320],[812,375],[599,600],[600,599],[600,600],[768,1024],[1024,768],[1440,820]]) {
          await page.setViewportSize({width,height})
          await page.waitForTimeout(100)
          const problems = await menu.evaluate((el,compact) => {
            const failures = []
            const nav = el.querySelector('.ws-menu-navigation')
            const content = el.querySelector('.ws-menu-content')
            const body = el.querySelector('.ws-player-menu-body')
            if (!!nav !== compact) failures.push('navigation visibility')
            const bounds = el.getBoundingClientRect()
            for (const item of [el,body,content,nav].filter(Boolean)) {
              if (item.scrollWidth > item.clientWidth + 1) failures.push('overflow '+item.className)
            }
            for (const item of el.querySelectorAll('button')) {
              const r = item.getBoundingClientRect()
              if (r.width && (r.width < 47.9 || r.height < 47.9)) failures.push('touch '+item.outerHTML.slice(0,80))
            }
            const primary = content.querySelector('button')
            if (primary.getBoundingClientRect().bottom > bounds.bottom+1) failures.push('primary action clipped')
            if (nav && [...nav.children].some(b => b.getBoundingClientRect().bottom > bounds.bottom+1))
              failures.push('navigation clipped')
            return failures
          },android||mode==='practice'||width<600||height<600)
          if (process.env.PRAXIANO_PREVIEW && [320,375,812,1440].includes(width))
            await page.screenshot({path:tmp+'/menu-'+mode+'-'+width+'.png'})
          if (problems.length) throw Error(mode+' '+width+'x'+height+' '+problems.join(', '))
        }
        await detail('keyboard')
        await size.waitFor()
        if (await page.locator('.ws-navigation :is(.sync-indicator,[aria-label="Settings"])').count())
          throw Error('Unexpected navigation controls in '+mode)
        const float = menu.getByRole('button',{name:'Float keyboard'})
        if (android ? await float.count() : !(await float.count())) throw Error('Incorrect float control')
        const previous = await size.inputValue()
        const next = previous === '61' ? '88' : '61'
        await size.selectOption(next)
        await page.waitForFunction(n => window.store.getState().keyboardSize === Number(n), next)
        await size.selectOption(previous)
        if (mode === 'play') {
          const display = page.getByRole('button',{name:'Show chord name'})
          const chord = page.locator('[data-piano-roll-area] .pf-chord [data-ui="chord-name"]')
          await chord.waitFor({state:'attached'})
          await display.click()
          await chord.waitFor({state:'detached'})
          await display.click()
          await chord.waitFor({state:'attached'})
        }
        if (!android && mode === 'play') {
          const floating = page.locator('[data-floating-keyboard] [data-keyboard-keys]')
          await float.click()
          await floating.waitFor()
          await toggle.click()
          await detail('keyboard')
          await menu.getByRole('button',{name:'Dock keyboard'}).click()
          await floating.waitFor({state:'detached'})
          await toggle.click()
        } else await page.keyboard.press('Escape')
        await detail('audio')
        await menu.getByRole('slider',{name:/Volume/}).first().waitFor()
        if (android) {
          await menu.evaluate(el => {
            if (el.dispatchEvent(new Event('cancel', {cancelable:true}))) el.close()
          })
        } else await page.keyboard.press('Escape')
        await menu.locator('[data-menu-page=audio]:focus').waitFor()
        if (mode !== 'free') {
          await detail('song')
          await menu.getByRole('button', {name:'Tracks', exact:true}).waitFor()
        }
        await menu.getByRole('button',{name:/Practice queue:/}).click()
        await menu.getByRole('button',{name:'Close playlist'}).waitFor()
        await menu.evaluate(el => { if (el.dispatchEvent(new Event('cancel',{cancelable:true}))) el.close() })
        await menu.locator('.playlist-panel').waitFor({state:'detached'})
        await menu.waitFor()
        if (mode !== 'free') await page.keyboard.press('Escape')
        await detail('playback')
        const panel = menu.locator('[data-playback-controls="' + mode + '"]')
        await panel.waitFor()
        if (mode === 'play') {
          const precise = panel.getByLabel('Show precise scrub time')
          await precise.check()
          await page.waitForFunction(()=>window.store.getState().showPreciseScrubTime)
          await precise.uncheck()
          if (!android) {
            const tapping = panel.getByRole('combobox',{name:'Tap Tempo'})
            await tapping.selectOption('bar')
            await page.waitForFunction(()=>window.store.getState().tapTempoMode==='bar')
            await tapping.selectOption('beat')
          }
        }
        if (mode !== 'free') {
          await panel.getByLabel('Tempo display').selectOption('percent')
          await panel.getByLabel('Transpose up').waitFor()
          await panel.getByLabel('Tempo display').selectOption('bpm')
        }
        for (const [width,height] of [[320,480],[812,375],[768,1024],[1440,820]]) {
          await page.setViewportSize({width,height})
          await page.waitForTimeout(100)
          const overflow = await panel.evaluate(el => [el,...el.querySelectorAll('.player-playback-row')].filter(n => n.scrollWidth > n.clientWidth+2).map(n => n.textContent))
          if (overflow.length) throw Error('Playback overflow '+width+' '+JSON.stringify(overflow))
        }
        if (mode === 'practice') {
          for (const [way,waitOn,level] of [['practise',false,1],['perform',false,1],['perform',false,2],['perform',false,3],['wait',true,1],['practise',true,1]]) {
            await page.evaluate(({way,waitOn,level}) => window.testPractice.setState({way,waitOn,level}), {way,waitOn,level})
            await page.waitForFunction(({fixed,capped}) => {
              const button = label => document.querySelector(`[data-playback-controls] [aria-label="${label}"]`)
              return button('Slower')?.disabled === fixed && button('Faster')?.disabled === capped
            }, {fixed:level===3 || way==='wait', capped:level>=2 || way==='wait'})
          }
          await panel.getByRole('button',{name:'Loop',exact:true}).click()
          await menu.getByRole('menu',{name:'Loop'}).waitFor()
          await panel.getByRole('button',{name:'Loop',exact:true}).click()
          await menu.getByRole('menu',{name:'Loop'}).waitFor({state:'hidden'})
          await page.keyboard.press('Escape')
          await menu.getByRole('button',{name:'Practice Review',exact:true}).waitFor()
          await menu.getByRole('button',{name:'Practice Controls',exact:true}).click()
          const quick = page.locator('.coach-options')
          await quick.getByRole('group',{name:'Hands',exact:true}).waitFor()
          const wait = quick.getByRole('button',{name:'Wait',exact:true})
          await wait.click()
          await quick.getByText('Guide audio').waitFor()
          await wait.click()
          await quick.locator('button[aria-pressed="true"]').filter({hasText:/^Wait$/}).waitFor()
          if (await page.locator('.pf-bar, .android-transport-actions').locator('[aria-label="Practice hand"], [aria-label^="Wait"], [aria-label="Auto left hand"]').count())
            throw Error('Duplicate practice controls on toolbar')
        } else {
          await menu.locator('header [aria-label="Close"]').click()
          if (mode === 'play' && !android) {
            await page.evaluate(() => window.store.setState({noteEditorActive:true}))
            await bird.waitFor({state:"detached"})
            await toggle.click()
            await detail('playback')
            await menu.getByLabel('Tempo display').waitFor()
            await menu.locator('header [aria-label="Close"]').click()
            await page.evaluate(() => window.store.setState({noteEditorActive:false}))
          }
        }
        console.log('Playback menu passed',mode,android?'Android':'desktop')
      }
      if (errors.length) throw Error(errors.join(' '))
      await page.close()
      continue
    }
    if (process.env.PRAXIANO_FULLSCREEN_ONLY) {
      const toggle = page.locator('[data-fullscreen-toggle]')
      await click('Play')
      if (platform === 'desktop') await toggle.click()
      await page.locator('[data-fullscreen-player]').waitFor()
      const overlay = page.locator('.pf-roll-info .pf-time input')
      await page.evaluate(() => window.showTestSong())
      await overlay.waitFor()
      const position = await overlay.boundingBox()
      if (android) await overlay.tap({position:{x:position.width*.6,y:position.height/2}})
      else await overlay.click({position:{x:position.width*.6,y:position.height/2}})
      await page.waitForFunction(() => window.store.getState().currentTime > 0)
      if (!await overlay.isVisible()) throw Error('Seeking woke fullscreen toolbar')
      await page.evaluate(() => {
        window.store.setState({currentTime:0,practiceAutoStartWait:true,keyboardSize:25})
        window.startTestPractice()
      })
      await page.waitForFunction(() => window.testWait.getState().holding)
      for (const size of android ? [[375,812],[812,375]] : [[1440,820]]) {
        await page.setViewportSize({width:size[0],height:size[1]})
        await overlay.waitFor()
        if (!await overlay.evaluate(input => {
          const panel = input.closest('.pf-roll-info')
          const box = panel.firstElementChild.getBoundingClientRect()
          const roll = input.closest('[data-piano-roll-area]').getBoundingClientRect()
          const slider = input.getBoundingClientRect()
          return panel.firstElementChild.contains(input) && box.left >= roll.left && box.left < roll.left + 20 &&
            box.top >= roll.top && box.top < roll.top + 20 && box.right < roll.left + roll.width / 2 &&
            slider.width > 40 && document.elementFromPoint(slider.x+slider.width/2,slider.y+slider.height/2) === input
        })) throw Error('Fullscreen position layout '+platform+' '+size)
      }
      await page.keyboard.press('Tab')
      await overlay.waitFor({state:'detached'})
      if (platform === 'desktop') await toggle.click()
      await page.reload()
      await page.locator('.ws-hero').waitFor()
      if (platform !== 'desktop') {
        await page.waitForFunction(() => window.nativeFullscreen === true)
        await page.evaluate(() => sessionStorage.setItem('fullscreenOptions', JSON.stringify({startup:false,autoHide:false,delay:10,info:true})))
        await page.reload()
        await page.locator('.ws-hero').waitFor()
        await page.waitForFunction(() => window.nativeFullscreen === true)
        if (await toggle.count()) throw Error('Fullscreen toggle on Home')
        await click('Play')
        await page.locator('[data-fullscreen-player]').waitFor()
        await page.keyboard.press('F11')
        await page.keyboard.press('Escape')
        if (await toggle.count() || !await page.evaluate(() => window.nativeFullscreen)) throw Error('Fullscreen unlocked')
        if (android) {
          await page.locator('.android-transport [aria-label="Library"]').click()
          await page.locator('.android-library').waitFor()
          await page.locator('.library-views .drawer-close').click()
        }
        await page.evaluate(() => window.store.getState().openSettingsWindow('piano-roll'))
        const card = page.locator('[data-setting-card="fullscreen"]')
        await card.waitFor()
        if (await card.getByRole('combobox',{name:'Hide delay'}).inputValue() !== '10' || await card.getByRole('combobox',{name:'Hide delay'}).isEnabled()) throw Error('Fullscreen preferences lost')
        if (await card.getByText('Start in fullscreen').count()) throw Error('Fullscreen startup option exposed')
        if (errors.length) throw Error(errors.join(' '))
        console.log('Locked fullscreen passed', platform)
        await page.close()
        continue
      }
      async function checkCaption() {
        if (android) return
        const metrics = await toggle.evaluate(button => {
          const header = button.closest('.ws-player-nav')
          if (!header) throw Error('Missing desktop fullscreen action in header')
          const menu = header.querySelector('[data-player-menu]').getBoundingClientRect()
          const box = button.getBoundingClientRect()
          return [box.width - menu.width, box.height - menu.height, box.top - menu.top,
            innerWidth - parseFloat(getComputedStyle(header).paddingRight) - box.right,
            Math.max(0, header.querySelector('nav').getBoundingClientRect().right - box.left)]
        })
        if (metrics.some(delta => Math.abs(delta) > 1)) throw Error('Caption alignment ' + metrics)
      }
      await checkCaption()
      await click('Play')
      await checkCaption()
      await click('Library')
      const full = page.locator('[data-fullscreen-player]')
      const idle = page.locator('[data-fullscreen-player][data-idle-player]')
      await toggle.click()
      await full.waitFor()
      await page.locator('[data-ui="tab-library"]').waitFor({state:'detached'})
      await idle.waitFor()
      await toggle.waitFor({state:'hidden'})
      const key = page.locator('[data-android-note="60"]').first()
      await key.tap()
      if (await toggle.isVisible()) throw Error('Playing woke toolbar')
      if (android) await page.touchscreen.tap(220, 26)
      else await page.mouse.move(230, 3)
      await toggle.waitFor()
      await toggle.click()
      await full.waitFor({state:'detached'})
      await page.evaluate(() => window.showTestSong())
      await page.keyboard.press('F11')
      await full.waitFor()
      const menu = page.locator('dialog.ws-player-menu[open]')
      await click('Library')
      const library = page.locator('[data-ui="tab-library"]')
      await library.waitFor()
      await page.locator('[data-player-menu]').click()
      await menu.getByText('Song tools', {exact:true}).click()
      await menu.getByText('Tracks', {exact:true}).click()
      const tracks = page.locator('[data-ui="tracks-panel"]')
      await library.waitFor({state:'detached'})
      await tracks.waitFor()
      await page.keyboard.press('Escape')
      await tracks.waitFor({state:'detached'})
      if (!await page.evaluate(() => window.nativeFullscreen)) throw Error('Closing panels exited fullscreen')
      await page.evaluate(() => window.startTestPractice())
      await full.waitFor()
      await idle.waitFor()
      await page.keyboard.press('Escape')
      await full.waitFor({state:'detached'})
      if (!(await page.evaluate(() => window.testPractice.getState().active))) throw Error('Fullscreen ended practice')
      if (errors.length) throw Error(errors.join(' '))
      await page.evaluate(() => window.store.getState().openSettingsWindow('piano-roll'))
      const card = page.locator('[data-setting-card="fullscreen"]')
      const delay = card.getByRole('combobox')
      if (await delay.inputValue() !== '3') throw Error('Wrong fullscreen delay')
      await delay.selectOption('5')
      for (const name of ['Start in fullscreen','Show musical information in fullscreen','Auto-hide fullscreen controls'])
        await card.getByRole('switch',{name,exact:true}).click()
      if (await delay.isEnabled()) throw Error('Hide delay still active')
      if (await card.evaluate(el => el.scrollWidth > el.clientWidth + 1)) throw Error('Fullscreen settings overflow')
      await page.reload()
      await page.waitForFunction(() => window.nativeFullscreen === true)
      await page.locator('.ws-hero').waitFor()
      await click('Play')
      await full.waitFor()
      await page.locator('[data-piano-roll-area] .pf-chord [data-ui="chord-name"]').waitFor({state:'attached'})
      await page.waitForTimeout(5200)
      if (!(await toggle.isVisible())) throw Error('Toolbar hidden with auto-hide off')
      await toggle.click()
      await page.waitForFunction(() => window.nativeFullscreen === false)
      console.log('Fullscreen passed', android ? 'Android' : 'desktop')
      await page.close()
      continue
    }
    if (process.env.PRAXIANO_MENU_ONLY) {
      for (const [width,height] of [[1440,820],[768,1024],[375,812],[812,375]]) {
        await page.setViewportSize({width,height})
        for (const name of ['Home','Library','Exercises','Progress','Studio']) {
          await click(name)
          await page.waitForFunction(name => document.querySelector('.ws-navigation [aria-current=page]')?.getAttribute('aria-label')===name,name)
          const button = page.locator('[data-player-menu]')
          await button.click()
          const dialog = page.locator('dialog.ws-player-menu[open]')
          await dialog.getByRole('button',{name:'Settings',exact:true}).waitFor()
          if (await page.locator('.ws-navigation :is(.sync-indicator,[aria-label="Settings"])').count())
            throw Error('Unexpected navigation controls on '+name)
          if (name === 'Home') {
            await dialog.getByRole('button',{name:'Settings',exact:true}).click()
            const settings = page.getByRole('dialog',{name:'Settings',exact:true})
            await settings.getByRole('button',{name:'Close',exact:true}).click()
          } else await dialog.locator('[data-menu-close]').click()
        }
        console.log('Browse menus passed',width,height,android?'Android':'desktop')
      }
      await page.setViewportSize({width:1440,height:820})

      await click('Play')
      await page.locator('.free-play-trails').waitFor()
      if (await page.locator('.free-play :is(button, select)').count()) throw Error('Unexpected Free Play prompt')
      await page.keyboard.press('Control+o')
      await page.getByRole('button', {name:'Manage library', exact:true}).waitFor()
      await click('Play')
      if (android) {
        await page.evaluate(() => window.store.setState({ keyboardSize: 25 }))
        const controls = page.locator('.android-octave-controls')
        for (const [width, height] of [[375,812],[812,375]]) {
          await page.setViewportSize({width, height})
          await controls.waitFor()
          if (!await controls.evaluate(el => {
            const area = el.closest('[data-piano-roll-area]')?.getBoundingClientRect()
            const box = el.getBoundingClientRect()
            return area && Math.abs(box.top - area.top) < 1 && box.bottom <= area.bottom &&
              [el, ...el.querySelectorAll('button')].every(node => getComputedStyle(node).backgroundColor === 'rgba(0, 0, 0, 0)')
          })) throw Error('Octave overlay position or background')
          await controls.getByLabel('Higher octave').click()
          await controls.getByLabel('Lower octave').click()
        }
      }
      await checkToolbarAlignment()
      const toggle = page.locator('[data-player-menu]')
      const menu = page.locator('dialog.ws-player-menu')
      for (const [width, height, full] of [[768,1024,true],[600,960,true],[812,375,false],[375,812,false],[1440,820,true]]) {
        await page.setViewportSize({ width, height })
        await page.locator('.ws-player-nav').waitFor({ state: full ? 'visible' : 'hidden' })
        await page.locator(full ? '.ws-navigation [data-player-menu]' : ':is(.pf-bar, .android-transport-actions) [data-player-menu]').waitFor()
        if (await page.locator('.ws-navigation [aria-label="Back"]').count()) throw Error('Unexpected navigation Back')
        if (await toggle.count() !== 1) throw Error('Duplicate player menu')
        await toggle.click()
        await menu.getByRole('group', { name: 'Navigation' }).waitFor({state: full ? 'hidden' : 'visible'})
        await detail('audio')
        if (await menu.locator('header [aria-label="Back"]').count()) throw Error('Unexpected menu Back')
        if (await menu.locator('[data-hint="Console Mixer"]').isEnabled()) throw Error('Free play mixer enabled')
        await menu.getByRole('button', { name: 'Close', exact: true }).click()
      }
      // Opening a menu must not recreate the instrument or clear a held chord.
      await page.evaluate(() => {
        window.menuKeyboard = document.querySelector('[data-keyboard-keys]')
        window.menuCanvas = document.querySelector('[data-waterfall]')
        window.liveKeys.setState({midiHeldKeys:new Set([60,64,67])})
      })
      await toggle.click()
      await detail('keyboard')
      for (const [width,height] of [[375,812],[812,375],[600,599],[600,600]]) {
        await page.setViewportSize({width,height})
        await menu.getByLabel('Keyboard size').waitFor()
        const fits = await menu.evaluate(el => {
          el.style.fontSize = '18px'
          return [el,...el.querySelectorAll('.ws-player-menu-body,.ws-menu-content,.pf-piano-options,.ws-menu-navigation')].every(n => n.scrollWidth <= n.clientWidth+1)
        })
        if (!fits) throw Error('Large text overflow '+width+'x'+height)
      }
      await menu.evaluate(el=>{ el.style.fontSize=''; if (el.dispatchEvent(new Event('cancel',{cancelable:true}))) el.close() })
      await menu.locator('[data-menu-page=keyboard]:focus').waitFor()
      await page.mouse.click(599,599)
      await menu.waitFor({state:'hidden'})
      await page.evaluate(() => {
        if (!window.menuKeyboard || window.menuKeyboard !== document.querySelector('[data-keyboard-keys]') ||
            !window.menuCanvas || window.menuCanvas !== document.querySelector('[data-waterfall]'))
          throw Error('Menu replaced the instrument')
        if (![60,64,67].every(pitch=>window.liveKeys.getState().midiHeldKeys.has(pitch))) throw Error('Menu cleared held notes')
        window.liveKeys.setState({midiHeldKeys:new Set()})
      })
      await page.setViewportSize({width:1440,height:820})
      for (const group of ['audio','midi']) {
        await toggle.click()
        await detail('audio')
        await menu.locator('[data-endpoint=' + group + ']').click()
        await menu.waitFor({ state: 'hidden' })
        await page.waitForFunction(group => window.store.getState().settingsWindowGroup === group, group)
        await page.getByRole('dialog', {name:'Settings',exact:true}).getByRole('button', {name:'Close',exact:true}).click()
      }
      await page.evaluate(() => window.showTestSong())
      await toggle.click()
      await detail('audio')
      await menu.locator('[data-hint="Console Mixer"]').click()
      if (android) {
        await page.locator('.android-tracks input[type=range]').first().waitFor()
        await page.getByLabel('Close tracks').click()
        await page.evaluate(() => window.startTestPractice())
        await toggle.click()
        await detail('audio')
      await menu.locator('[data-hint="Console Mixer"]').click()
        await page.locator('.android-tracks .practice-mixer').waitFor()
      } else {
        await page.waitForFunction(() => window.store.getState().mixerOpen)
        await page.evaluate(() => window.store.getState().setMixerOpen(false))
        for (const practice of [false, true]) {
          if (practice) await page.evaluate(() => window.startTestPractice())
          const loop = page.locator('.pf-bar button:has(.lucide-repeat)')
          await loop.waitFor()
          await page.locator('.ws-navigation [data-player-menu]').waitFor()
          await checkToolbarAlignment()
          const matches = await loop.evaluate(button => {
            const peer = document.querySelector('.pf-bar button:has(.lucide-skip-back)')
            const style = el => {
              const css = getComputedStyle(el)
              return [css.width, css.height, css.border, css.backgroundColor, css.color,
                getComputedStyle(el.querySelector('svg')).strokeWidth].join('|')
            }
            return style(button) === style(peer)
          })
          if (!matches) throw Error('Loop button differs from Restart')
          if (practice) {
            await loop.click()
            await page.getByRole('menu', {name:'Loop',exact:true}).waitFor()
          }
        }
      }
      if (errors.length) throw Error(errors.join(' '))
      console.log('Player menu passed', android ? 'Android' : 'desktop')
      await page.close()
      continue
    }
    if (process.env.PRAXIANO_REVIEW_ONLY) {
      await click('Play')
      await page.locator('[data-waterfall]').waitFor()
      await page.evaluate(() => window.showTestSong())
      await page.evaluate(async () => {
        const {state,api,Graphics}=window.reviewFixture
        const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
        for(let i=0;i<5;i++) await frame()
        const circle=Graphics.prototype.circle
        let marks
        Graphics.prototype.circle=function(x,y,r){
          if (r>=3 && r<=6) marks=this
          return circle.call(this,x,y,r)
        }
        try {
          const take={hand:'B',fromBar:1,toBar:3,speed:100,played:[[1,60,90,0,0,.5],[1.5,61,90,0,80,.3]]}
          state.setState({open:true,idx:0,takes:[take],hear:'written'})
          api.showTake(0)
          for(let i=0;i<5;i++) await frame()
          if(!marks) throw Error('Missing review markers')
          window.store.setState({playbackState:'playing'})
          let shifted=false
          for(let i=0;i<20;i++){
            await frame()
            if(marks.y>0){shifted=true;break}
          }
          if(!shifted) throw Error('Review did not scroll retained markers')
          window.store.setState({playbackState:'paused',currentTime:0})
          await frame()
          await frame()
          if(marks.y!==0) throw Error('Review retained stale scroll after seek')
        } finally {
          Graphics.prototype.circle=circle
          api.closeReview()
        }
      })
      if (errors.length) throw Error(errors.join(' '))
      console.log('Review overlay passed',android?'Android':'desktop')
      await page.close()
      continue
    }
    if (process.env.PRAXIANO_CACHED_ONLY) {
      await click('Play')
      await page.locator('[data-waterfall="cached"]').waitFor()
      await page.locator('[data-trail-renderer="cached"]').waitFor()
      if (!android) {
        // A second, very short chord must not leave the previous name on screen.
        await page.evaluate(()=>window.liveKeys.setState({midiHeldKeys:new Set([60,64,67])}))
        await page.waitForFunction(()=>!!window.store.getState().displayedChord)
        await page.evaluate(async ()=>{
          window.liveKeys.setState({midiHeldKeys:new Set([62,65,69])})
          await Promise.resolve()
          window.liveKeys.setState({midiHeldKeys:new Set()})
        })
        await page.waitForFunction(()=>window.store.getState().displayedChord===null)
      }
      await page.evaluate(async () => {
        const canvas = document.querySelector('[data-waterfall="cached"]')
        const gl = canvas.getContext('webgl2') || canvas.getContext('webgl')
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
        window.store.setState({hitEffectsEnabled:false})
        for (const pitch of [60,61]) {
          window.playTestNote(pitch,true)
          await new Promise(resolve => setTimeout(resolve,450))
          await frame()
          const key = document.querySelector('[data-android-note="'+pitch+'"]').getBoundingClientRect()
          const rect = canvas.getBoundingClientRect()
          const pixel = new Uint8Array(4)
          gl.readPixels(Math.floor((key.left+key.width/2-rect.left)*canvas.width/rect.width),
            Math.floor(12*canvas.height/rect.height),1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
          if (pixel[3]<240) throw Error('Missing cached bar '+pitch+' '+pixel)
          window.playTestNote(pitch,false)
        }
        window.showTestSong()
        await frame()
        await frame()
        if (canvas !== document.querySelector('[data-waterfall]')) throw Error('Song replaced cached renderer')
      })
      if (!android) {
        await page.evaluate(async () => {
          window.endTestPractice()
        })
        await page.locator('[data-player-menu]').click()
        await detail('playback')
        await page.locator('canvas[aria-label="Loop region"]').evaluate(async canvas => {
          const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
          await frame()
          await frame()
          const ctx = canvas.getContext('2d')
          const original = ctx.fill
          const paths = []
          ctx.fill = function(...args) {
            if (args[0] instanceof Path2D) paths.push(args[0])
            return original.apply(this,args)
          }
          try {
            for (const currentTime of [.1,.2]) {
              window.store.setState({currentTime})
              await frame()
            }
            if (paths.length !== 2 || paths[0] !== paths[1]) throw Error('Loop density was not reused')
            window.playbackLights.stage(60, '#318aff', 100)
            window.playbackLights.publish()
            await frame()
            await frame()
            if (paths.length !== 2) throw Error('Loop strip redrew on unrelated input')
          } finally { ctx.fill = original }
        })
      }
      if (errors.length) throw Error(errors.join(' '))
      console.log('Cached roll passed',android?'Android':'desktop')
      await page.close()
      continue
    }
    if (process.env.PRAXIANO_PROGRESS_ONLY) {
      await page.evaluate(() => {
        window.electronAPI.practiceDashboard = async () => ({
          takes: [1, 2].map(i => ({ path: 'Exercise.mid', take: {
            at: Date.now() - i, realSec: 600, speed: 100, hand: 'R', wait: true, end: 'end',
            counts: { hit: 9, missed: 1, extra: 0 }, bars: [[1, 9, 1, 0, 0, 0]],
          } })),
          attempts: [true, false].map(clean => ({ exercise: 'pitch', at: Date.now(), clean })),
        })
      })
      await click('Progress')
      const dashboard = page.locator('.training-dashboard')
      const tab = name => dashboard.getByRole('button', {name, exact:true}).click()
      await dashboard.getByText('Worth revisiting').waitFor()
      await tab('Songs')
      await dashboard.getByText('Daily goal reached').waitFor()
      await dashboard.getByText(/Exercise.mid · 90%/).waitFor()
      await tab('Skills')
      await dashboard.getByText(/Match a note · 1\/2/).waitFor()
      await tab('History')
      await dashboard.getByText('Recent takes').waitFor()
      await tab('Overview')
      await dashboard.getByText('Worth revisiting').waitFor()
      await page.evaluate(() => {
        window.store.setState({libraryFolder:'Pop'})
        window.electronAPI.syncLocal = async () => []
      })
      await click('Library')
      const tabs = page.locator('.library-views')
      const collapse = tabs.getByRole('button',{name:'Close Library'})
      const queueRect = await tabs.getByRole('button',{name:/^Queue/}).boundingBox()
      const collapseRect = await collapse.boundingBox()
      if (!queueRect || !collapseRect || collapseRect.x < queueRect.x + queueRect.width - 1 ||
          Math.abs(collapseRect.y - queueRect.y) > 1 || await page.locator('.player-drawer .settings-drawer-tabs').count())
        throw Error('Library collapse button must share the tab row')
      await collapse.click()
      await tabs.waitFor({state:'detached'})
      await click('Library')
      await page.evaluate(() => window.store.setState({
        queue: {paths: Array.from({length:30}, (_,i) => 'Queue/Study '+(i+1)+'.mid'), index:0},
        queueViews: {playback:'songs',practice:'lessons'}
      }))
      await tabs.getByRole('button',{name:/^Queue/}).click()
      const queuePanel = page.locator('.queue-drawer')
      const ending = queuePanel.getByRole('combobox',{name:'When a song ends'})
      await ending.selectOption('repeat')
      if (!await page.evaluate(() => window.store.getState().queueEndAction === 'repeat')) throw Error('Queue end action')
      await ending.selectOption('ask')
      const entries = queuePanel.locator('.playlist-entry')
      await entries.first().waitFor({timeout:5000})
      const groups = await queuePanel.locator(':scope > .library-group').evaluateAll(nodes =>
        nodes.map(node => {
          const {left, right} = node.getBoundingClientRect()
          return {left, right, border: getComputedStyle(node).borderTopWidth}
        }))
      if (groups.length !== 2 || groups.some(g => g.left !== groups[0].left || g.right !== groups[0].right || g.border === '0px'))
        throw Error('Queue group alignment '+JSON.stringify(groups))
      const tabWidths = await queuePanel.locator('.playlist-views').evaluate(group => {
        const gap = parseFloat(getComputedStyle(group).columnGap)
        return [...group.querySelectorAll('button')].map(button => ({
          width: button.getBoundingClientRect().width, expected: (group.clientWidth-gap)/2,
          overflow: button.scrollWidth > button.clientWidth
        }))
      })
      if (tabWidths.length !== 2 || tabWidths.some(tab => tab.overflow || Math.abs(tab.width-tab.expected)>1))
        throw Error('Queue tab sizing '+JSON.stringify(tabWidths))
      const dimensions = await queuePanel.evaluate(panel => ({
        overflow: [...panel.querySelectorAll('.playlist-tools,.playlist-header,.playlist-views,.playlist-list')]
          .filter(el => el.scrollWidth > el.clientWidth+1).map(el => el.className),
        height: panel.querySelector('.playlist-list').clientHeight,
        row: panel.querySelector('.playlist-entry').offsetHeight
      }))
      if (dimensions.overflow.length || dimensions.height < (android ? 44 : 320) ||
          dimensions.row < (android ? 44 : 34) || await queuePanel.locator('[data-close-playlist]').count())
        throw Error('Queue layout '+JSON.stringify(dimensions))
      await queuePanel.getByRole('searchbox').fill('Study 29')
      await entries.getByText('Study 29',{exact:false}).first().waitFor({timeout:3000})
      if (await entries.count() !== 1) throw Error('Queue search failed')
      await queuePanel.getByRole('searchbox').fill('')
      await page.evaluate(() => window.store.setState({queue:{paths:[],index:-1}}))
      await queuePanel.getByRole('button',{name:'Browse files'}).click()
      const drawer = page.locator('.library-content')
      if (await drawer.getByRole('button', {name:/^(Pair versions|Reveal hidden files in library|Hide hidden files in library)$/}).count() ||
          await drawer.locator(".lesson-versions").count() ||
          await drawer.getByText('Add tags in Manage library. Click a tag to filter.').count())
        throw Error('Unexpected library shortcuts or tag hint')
      if (await drawer.getByRole('button', {name:/^(Import |Export library)/}).count()) throw Error('Transfer outside manager')
      await drawer.getByRole('button', {name:'Manage library'}).click()
      const manager = page.locator('dialog.library-manager')
      for (const name of [android ? 'Import files' : 'Import file', 'Import folder', 'Export library…'])
        await manager.getByRole('button', {name, exact:true}).waitFor()
      if (await manager.getByRole('button', {name:'Export library…'}).isEnabled()) throw Error('Empty export enabled')
      await manager.getByRole('combobox',{name:'Maintenance'}).selectOption('Manage tags')
      await manager.getByRole('textbox',{name:'New tag'}).fill('Test tag')
      await page.evaluate(() => {
        window.playTestNote(64,true)
        window.playTestNote(64,false)
      })
      await manager.getByRole('button',{name:'Add',exact:true}).click()
      await manager.getByRole('button',{name:'Delete tag Test tag'}).waitFor()
      await manager.getByRole('button',{name:'Done',exact:true}).click()
      await manager.getByRole('button', {name:'Close', exact:true}).click()
      if (await page.locator('.library-views').getByRole('button',{name:'Songs'}).count()) throw Error('Unexpected Songs tab')
      await drawer.getByRole('button',{name:/^Filters/}).click()
      const filters = page.locator('dialog.file-filters')
      await filters.getByRole('combobox',{name:'Difficulty'}).selectOption('0')
      await filters.getByRole('checkbox',{name:'Recently practised'}).check()
      if (await filters.getByRole('combobox',{name:'Sort by'}).inputValue() !== 'recent') throw Error('Recent sort missing')
      await filters.getByRole('button',{name:'Clear filters'}).click()
      await filters.getByRole('combobox',{name:'Difficulty'}).selectOption('1')
      await filters.getByRole('button',{name:'Done'}).click()
      const row = drawer.locator(android ? '.android-song-title' : '[data-ui="library-song"]')
      await row.filter({hasText:'Easy'}).first().waitFor()
      if (await row.filter({hasText:'Simple'}).count()) throw Error('Incorrect grade')
      await drawer.getByRole('button',{name:/^Filters/}).click()
      await filters.getByRole('button',{name:'Clear filters'}).click()
      await filters.getByRole('button',{name:'Done'}).click()
      if (!android) {
        await page.evaluate(() => window.store.setState({libraryFavourites:new Set(['Pop/Exercise - Easy.mid'])}))
        const header = page.locator('[data-ui="library-header"]')
        await header.getByPlaceholder('Search your library').fill('Simple')
        await header.getByRole('button', {name:'★ 1'}).click()
        await page.getByText(/No files matching/).waitFor()
        await header.getByPlaceholder('Search your library').fill('Easy')
        await page.locator('[data-ui="library-song"]').filter({hasText:'Easy'}).first().waitFor()
      }
      if (android) {
        if (await drawer.locator('[aria-label^="Rename or move "],[aria-label^="Delete "]').count())
          throw Error('File management in Android browser')
      } else {
        await row.filter({hasText:'Easy'}).first().click({button:'right'})
        const shortcuts = page.getByRole('menu', {name:'Practice shortcuts'})
        await shortcuts.getByText('Add to practice queue').waitFor()
        if (/delete|move|copy|rename|export|hide|tag|file info/i.test(await shortcuts.innerText()))
          throw Error('File management in practice shortcuts')
      }
      await page.evaluate(() => {
        window.electronAPI.syncLocal = async action => action === 'inventory'
          ? [
              {path:'Folder/Exercise - Easy.mid', absolute:'Pop/Folder/Exercise - Easy.mid', size:10, digest:'test'},
              {path:'Other/Exercise - Easy.mid', absolute:'Other/Exercise - Easy.mid', size:10, digest:'test', takes:3},
              {path:'Exercise - Simple.mid', absolute:'Pop/Exercise - Simple.mid', size:12, digest:'simple'},
            ] : []
      })
      await drawer.getByRole('button',{name:'Manage library'}).click()
      const managerFilter = manager.getByRole('combobox',{name:'Filter',exact:true})
      await manager.locator('.lm-song').first().waitFor()
      for (const [filter, count] of [['Missing partner',0],['Other arrangements',3],['Same filename',2],['Identical files',2]]) {
        await managerFilter.selectOption(filter)
        if (await manager.locator('.lm-song').count() !== count) throw Error('Manager filter '+filter)
      }
      await manager.getByRole('button',{name:'Select spare copies'}).click()
      await manager.getByRole('combobox',{name:'1 selected'}).waitFor()
      await manager.locator('.lm-song[aria-pressed="true"]').filter({hasText:'Folder'}).waitFor()
      await managerFilter.selectOption('All songs')
      await manager.locator('.lm-song').first().click({button:'right'})
      const actions = manager.getByRole('menu',{name:'Song actions'})
      await actions.getByText('Rename', {exact:false}).first().waitFor()
      for (const label of ['Move','Copy','Delete','Export ZIP','New folder from selection','Hide from library'])
        if (!(await actions.innerText()).includes(label)) throw Error('Missing manager action ' + label)
      await manager.getByRole('button', {name:'Close', exact:true}).click()
      await page.waitForFunction(() => !window.testCourse.getState().busy)
      await page.evaluate(() => {
        const state = window.testCourse
        state.setState({stars:false, search:'composer', items:state.getState().items.map(i =>
          i.path.endsWith('Easy.mid') ? {...i, title:'Composer', progress:{...i.progress,last:100}} : i)})
      })
      await row.filter({hasText:'Easy'}).first().waitFor()
      await drawer.getByRole('button',{name:/^Filters/}).click()
      await filters.getByRole('checkbox',{name:'Recently practised'}).check()
      await filters.getByRole('button',{name:'Done'}).click()
      await page.evaluate(() => window.testCourse.setState({search:'', replacement:'test',
        schedule:{date:'test',blocks:[{id:'test',exercise:'pitch',minutes:5}]}}))
      await row.filter({hasText:'Easy'}).first().click()
      await page.waitForFunction(() => window.testCourse.getState().schedule.blocks[0].path?.endsWith('Easy.mid'))
      // Same song, same mode: reopening Practice must arm a paused Wait cue.
      await page.evaluate(async () => {
        const path = 'Pop/Exercise - Easy.mid'
        window.showTestSong()
        window.store.getState().midi._filePath = path
        window.store.setState({practiceAutoStartWait:true})
        window.engine.practice()
        await Promise.resolve()
        if (!window.testWait.getState().holding) throw Error('Initial Wait did not arm')
        window.engine.pausePlayback()
        if (window.testWait.getState().holding) throw Error('Wait did not pause')
        window.testCourse.setState({libraryView:'details', selected:path, replacement:''})
        window.store.getState().setSettingsPanelOpen(true)
      })
      await drawer.locator('.ws-song-actions').getByRole('button',{name:'Practice',exact:true}).click()
      await page.waitForFunction(() => window.testWait.getState().holding)
      if (errors.length) throw Error(errors.join(' '))
      console.log('Progress checks passed', android ? 'Android' : 'desktop')
      await page.close()
      continue
    }
    if (process.env.PRAXIANO_AUDIO_ONLY) {
      await click('Play')
      await page.evaluate(() => window.store.setState({ audioEngine: 'samples', masterCompEnabled: true }))
      await page.waitForFunction(() => window.gainReads >= 2)
      for (const change of [{masterCompEnabled:false}, {audioEngine:'gm'}]) {
        const before = await page.evaluate(change => {
          window.store.setState(change)
          return window.gainReads
        }, change)
        await page.waitForTimeout(350)
        if (await page.evaluate(() => window.gainReads) !== before) throw Error('Inactive compressor still polling')
        await page.evaluate(() => window.store.setState({audioEngine:'samples', masterCompEnabled:true}))
        await page.waitForFunction(n => window.gainReads > n, before)
      }
      if (errors.length) throw Error(errors.join(' '))
      console.log('SoundFont gain control passed', android ? 'Android' : 'desktop')
      await page.close()
      continue
    }
    if (process.env.PRAXIANO_SCORE_ONLY) {
      await click('Play')
      await page.evaluate(() => {
        window.showTestSong()
        window.testPractice.setState({view:'score'})
      })
      const highlighted = page.locator('.score-sheet .score-now').first()
      await highlighted.waitFor({state:'attached'})
      const first = await highlighted.elementHandle()
      await page.evaluate(() => window.store.setState({ currentTime: 0.3 }))
      await page.waitForFunction(el => !el.classList.contains('score-now'), first)
      await highlighted.waitFor({state:'attached'})
      await page.evaluate(() => window.store.setState({ currentTime: 0 }))
      await page.waitForFunction(el => el.classList.contains('score-now'), first)
      if (errors.length) throw Error(errors.join(' '))
      console.log('Score forward and reverse seek passed', android ? 'Android' : 'desktop')
      await page.close()
      continue
    }
    if (rotate) {
      await page.evaluate(async () => {
        const proto = window.effectsFixture.GpuWaterfall.prototype
        const warm = proto.warmUp
        window.warmScreens = []
        proto.warmUp = function(...args) {
          warm.apply(this,args)
          window.warmScreens.push([innerWidth, innerHeight, this.count])
        }
      })
      await click('Play')
      await page.locator('[data-shared-keys]').waitFor()
      await page.waitForTimeout(350)
      await page.setViewportSize({ width:812, height:375 })
      await page.waitForFunction(()=>window.warmScreens.some(([w,h,n])=>w>h && n===0))
      await page.waitForTimeout(350)
      await page.evaluate(() => {
        window.coldKeys = []
        document.addEventListener('pointerdown', event => {
          const pitch = event.target.closest('[data-android-note]')?.dataset.androidNote
          if (!pitch) return
          const start = performance.now()
          requestAnimationFrame(() => {
            const next = performance.now()
            requestAnimationFrame(() => window.coldKeys.push({
              pitch, firstMs: +(next-start).toFixed(1), followingMs: +(performance.now()-next).toFixed(1),
            }))
          })
        }, true)
      })
      const touch = await page.context().newCDPSession(page)
      try {
        let count = 0
        for (const pitch of [60,61,60,61]) {
          const key = page.locator('[data-android-note="'+pitch+'"]').first()
          const box = await key.boundingBox()
          await touch.send('Input.dispatchTouchEvent',{type:'touchStart', touchPoints:[{x:box.x+box.width/2,y:box.y+box.height*.8}]})
          await page.waitForFunction(p=>window.liveKeys.getState().midiHeldKeys.has(p),pitch)
          await page.waitForFunction(n => window.coldKeys.length >= n, ++count)
          if (!await key.evaluate(el=>el.hasAttribute('data-key-glow') && getComputedStyle(el,'::before').content==='none'))
            throw Error('Duplicate CSS glow or missing key light')
          await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
          await page.waitForFunction(()=>!window.liveKeys.getState().midiHeldKeys.size)
        }
      } finally { await touch.detach() }
      console.log('Portrait launch and landscape first touches passed', await page.evaluate(()=>[window.warmScreens,window.coldKeys]))
      if (errors.length) throw Error(errors.join(' '))
      await page.close()
      continue
    }
    await page.locator('[data-player-menu]').click()
    await page.locator('dialog.ws-player-menu .sync-indicator').click()
    const syncSettings = page.getByRole('dialog', { name: 'Settings', exact: true })
    await syncSettings.getByRole('button', { name: 'Resume sync' }).waitFor()
    const storage = syncSettings.getByRole('table')
    await storage.getByRole('cell', { name: '15', exact: true }).waitFor()
    const midiCounts = await storage.getByRole('row', { name: /MIDI files/ }).getByRole('cell').allTextContents()
    if (midiCounts.join(',') !== '12,15') throw Error('Device and server counts out of order')
    if (await storage.evaluate(el => el.scrollWidth > el.parentElement.clientWidth + 1))
      throw Error('Sync counts overflow')
    if (process.env.PRAXIANO_SYNC_ONLY) {
      await page.evaluate(() => {
        window.store.setState({libraryFolder:'Pop'})
        const original = window.electronAPI.syncLocal
        window.electronAPI.syncLocal = async (action,input) => {
          if (action==='set' && input.key==='history') window.recordedRuns=JSON.parse(input.value)
          if (action==='wifi') return true
          if (action==='credential') return 'fixture'
          if (action==='policy') return {folders:[]}
          if (action==='policy') return {folders:[]}
          if (['purges','inventory','unpinned','bases','remote','attempts'].includes(action)) return []
          if (action==='details') return {seconds:3600,bytes:123,database:2048,practised:2}
          return original(action,input)
        }
        const fetch=window.fetch
        window.fetch=async (url,options)=>{
          if (!String(url).startsWith('https://sync.invalid/api/v2/')) return fetch(url,options)
          const info={instance:'demo',generation:'one',protocol:2,schema:5,version:'2.2.0',diagnostics:true}
          if (url.includes('/revisions?')) return Response.json({instance:'demo',generation:'one',through:1,next:1,revisions:[]})
          if (url.endsWith('/info')) return Response.json(info)
          if (url.includes('/devices/') || url.endsWith('/ack')) return Response.json({})
          if (window.completeSync && (url.includes('/snapshot?') || url.includes('/changes?')))
            return Response.json({generation:'one',next:0,through:0,events:[]})
          if (url.includes('/snapshot?')) return Response.json({generation:'one',next:1,through:1,
            events:[{kind:'song',id:'one',data:{path:'Study.mid',digest:'1'.repeat(64)}}]})
          if (url.endsWith('/blobs/verify')) return Response.json({invalid:[]})
          if (url.endsWith('/diagnostics')) return Response.json({...info,through:1,bytes:456,database:4096,
            devices:[{id:'phone',label:'Test phone',platform:'Android',version:'2.0',cursor:0,synced:1}]})
          throw Error('Unexpected sync request '+url)
        }
      })
      const connection = syncSettings.locator('.sync-dashboard > details').first()
      const disconnect = syncSettings.getByRole('button',{name:'Disconnect'})
      if (await disconnect.isVisible()) throw Error('Disconnect next to routine actions')
      await connection.locator('summary').click()
      await disconnect.waitFor()
      if (android) await syncSettings.getByRole('button',{name:'Restore removed downloads'}).waitFor()
      await connection.locator('summary').click()
      await syncSettings.getByRole('button',{name:'Verify Sync'}).click()
      await syncSettings.getByText(/Checksums checked/).waitFor()
      await syncSettings.getByText(/MIDI downloads/).click()
      await syncSettings.getByText('Study.mid',{exact:true}).waitFor()
      await syncSettings.getByText(/Connected devices/).click()
      await syncSettings.getByText('Test phone',{exact:true}).waitFor()
      await syncSettings.getByText(/Updates available/).waitFor()
      if (await syncSettings.locator('.sync-dashboard').evaluate(el=>el.scrollWidth>el.clientWidth+1))
        throw Error('Sync dashboard overflow')
      await page.evaluate(()=>{window.completeSync=true})
      await syncSettings.getByRole('button',{name:'Resume sync'}).click()
      await syncSettings.getByText('Sync history · 1',{exact:true}).click()
      await syncSettings.getByText(/Successful/,{exact:false}).first().waitFor()
      const history = await page.evaluate(()=>window.recordedRuns)
      if(history?.length!==1 || history[0].result!=='Successful' || JSON.stringify(history).includes('fixture'))
        throw Error('Sync activity not saved safely')
      if (errors.length) throw Error(errors.join(' '))
      await connection.locator('summary').click()
      const device = syncSettings.getByLabel('Device name')
      await device.fill('Pending device name')
      await syncSettings.getByRole('button',{name:'Pause',exact:true}).click()
      await syncSettings.getByRole('button',{name:'Resume sync'}).waitFor()
      if (await device.inputValue() !== 'Pending device name') throw Error('Pause discarded Sync draft')
      console.log('Sync dashboard passed',android?'Android':'desktop')
      await page.close()
      continue
    }
    await syncSettings.getByRole('button', { name: 'Close', exact: true }).click()
    await syncSettings.waitFor({ state: 'hidden' })
    await page.evaluate(async () => {
      const { HitEffectsRenderer, Container } = window.effectsFixture
      const stage = new Container()
      const effects = new HitEffectsRenderer(stage)
      const layer = stage.children[0]
      const allocated = new Set()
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
        check(!light.moving && stage.children.length === 2, 'Glow alone has no mist')
        light.destroy()
        check(stage.children.length === 1, 'Strike cleanup')
        const asyncLight = new window.effectsFixture.StrikeLight(stage, 1, true)
        asyncLight.show(812, 200, 0x2288ff, 0xff8800, true, true)
        asyncLight.update(1000)
        const start = performance.now()
        while (!asyncLight.frames[30] && performance.now() - start < 4000)
          await new Promise(resolve => setTimeout(resolve, 20))
        const cached = asyncLight.frames[30]
        check(cached?.some(a => a > 0), 'Missing worker-generated mist')
        check(asyncLight.consumePaint() && !asyncLight.consumePaint(), 'Worker frame must be presented once')
        asyncLight.update(1001)
        check(!asyncLight.consumePaint(), 'Duplicate mist frame')
        asyncLight.update(0)
        check(asyncLight.consumePaint(), 'Missing frozen mist frame')
        asyncLight.update(16000)
        check(asyncLight.consumePaint(), 'Missing cached mist frame')
        check(!asyncLight.pending && asyncLight.frames[30] === cached, 'Mist loop regenerated')
        asyncLight.destroy()
        const bars = new window.effectsFixture.BarSprites()
        const moveBar = (y, h) => {
          bars.begin()
          bars.draw(false, 12, y, 20, h, 0x318aff, 0x318aff, true, false, 2, .55, 1)
          bars.end()
          return bars.white.children[0]
        }
        const sprite = moveBar(20, 60)
        const texture = sprite.texture
        const halo = bars.whiteGlow.children[0]
        const lightTexture = halo.texture
        check(moveBar(30, 260) === sprite && sprite.texture === texture && sprite.y === 25, 'Bar artwork reuse')
        check(halo.texture === lightTexture && halo.y === 25 && lightTexture !== texture, 'Independent halo reuse')
        bars.begin()
        bars.end()
        check(!sprite.visible && !halo.visible, 'Old bar remained visible')
        bars.destroy()
        check(texture.destroyed && lightTexture.destroyed, 'Cached bar texture leaked')
        Math.random = () => 0.5
        for (const [pattern, count, end] of [
          ['neonGlow', 2, 430],
          ['neonMist', 5, 910],
          ['particleBurst', 6, 450],
        ]) {
          effects.spawn(pattern, 40, 80, 0x579fe4, 0)
          effects.update(0)
          const children = [...layer.children]
          children.forEach(g => allocated.add(g))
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
          check(children.every(g => !g.destroyed && !g.parent),
            pattern + ' incorrect disposal')
          for (let i = 0; i < 150; i++) effects.spawn(pattern, i, 80, 0x579fe4, 0)
          effects.update(10)
          check(children.every(g => layer.children.includes(g)), pattern + ' failed reuse')
          layer.children.forEach(g => allocated.add(g))
          const limit = 96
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
        check([...allocated].every(g=>g.destroyed), 'Pooled effects leaked on teardown')
        stage.destroy()
      }
    })
    console.log('Preset Pixi hit effects passed', android ? 'Android' : 'desktop')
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
          await page.waitForFunction(n => [n-1, n, n+1].every(k => window.liveKeys.getState().midiHeldKeys.has(k)), 60 + black)
          for (const code of codes.reverse()) await page.keyboard.up(code)
          await page.waitForFunction(() => !window.liveKeys.getState().midiHeldKeys.size)
        }
      }
      await page.evaluate(() => window.computer.useComputerPiano.setState({ enabled: false, layout: window.computer.defaultLayout }))
      console.log('QWERTY adjacent chords passed')
    }
    async function checkBlackRow(mode) {
      const white = page.locator('[data-white-key-row]').first()
      await white.waitFor()
      if (await white.evaluate(el => getComputedStyle(el).transform !== 'none'))
        throw Error(mode + ' forced extra white keyboard layer')
      const row = page.locator('[data-black-key-row]').first()
      await row.waitFor()
      if (await row.evaluate(el => getComputedStyle(el).transform === 'none'))
        throw Error(mode + ' missing shared black key transform')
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
        await page.waitForFunction(() => [60, 61, 62].every(n => window.liveKeys.getState().midiHeldKeys.has(n)))
        const slide = async (id, target) => {
          const box = await page.locator('[data-android-note="' + target + '"]').first().boundingBox()
          Object.assign(touchPoints.find(p=>p.id===id), {x:box.x+box.width/2,y:box.y+box.height*.8})
          await page.evaluate(() => {
            window.keyReads=0
            window.originalBounds=Element.prototype.getBoundingClientRect
            Element.prototype.getBoundingClientRect=function(){
              if(this.hasAttribute('data-android-note'))window.keyReads++
              return window.originalBounds.call(this)
            }
          })
          await session.send('Input.dispatchTouchEvent', {type:'touchMove',touchPoints})
          const reads=await page.evaluate(()=>{
            Element.prototype.getBoundingClientRect=window.originalBounds
            return window.keyReads
          })
          if(reads)throw Error('Slide measured '+reads+' individual keys')
        }
        await slide(61,62)
        await page.waitForFunction(() => !window.liveKeys.getState().midiHeldKeys.has(61))
        await slide(61,61)
        await page.waitForFunction(() => [60,61,62].every(n=>window.liveKeys.getState().midiHeldKeys.has(n)))
      } finally {
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        if (!android) await session.send('Emulation.setTouchEmulationEnabled', { enabled: false })
        await session.detach()
      }
      await page.waitForFunction(() => !window.liveKeys.getState().midiHeldKeys.size)
    }
    async function checkFreePlay() {
      if (await page.evaluate(() => {
        const s = window.store.getInitialState()
        return !s.hitEffectsEnabled || s.visualPreset !== 'cinematic'
      })) throw Error('Missing default Cinematic preset')
      await page.waitForTimeout(200)
      const canvas = page.locator('.free-play-trails')
      await canvas.waitFor()
      await checkBlackRow('Free Play')
      const key = page.locator('[data-android-note="60"]').first()
      const mistBounds = await canvas.boundingBox()
      const clip = { x: mistBounds.x, y: mistBounds.y + mistBounds.height - 68, width: mistBounds.width, height: 60 }
      const strip = () => page.screenshot({ clip })
      const initialMist = await strip()
      await page.waitForTimeout(550)
      if (initialMist.equals(await strip())) throw Error('Idle mist did not animate on screen')
      // Compare against actual display callbacks, even on slow CI machines.
      await page.evaluate(async () => {
        const proto = window.effectsFixture.GpuWaterfall.prototype
        const drift = proto.drift
        const frames = new Set()
        const quality = window.store.getState().graphicsQuality
        proto.drift = function(now) {
          frames.add(now)
          return drift.call(this, now)
        }
        try {
          window.store.setState({ graphicsQuality: 'Performance' })
          const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
          await frame()
          const ticks = []
          for (let i = 0; i < 8; i++) ticks.push(await frame())
          await frame()
          if (!ticks.every(t => frames.has(t))) throw Error('Idle mist missed a display callback')
        } finally {
          proto.drift = drift
          window.store.setState({ graphicsQuality: quality })
        }
      })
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
            window.liveKeys.setState({ midiHeldKeys: new Set(i % 2 ? [] : [48, 52, 55, 60, 64, 67, 72, 76]) })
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
        await page.locator('.free-play-trails[data-playing]').waitFor({ state: 'detached' })
      }
      await checkPlaybackLights()
      // Add a second note after the first is already sustaining.
      await page.evaluate(async () => {
        const playTouchNote = window.playTestNote
        const lit = pitch => document.querySelector('[data-android-note="' + pitch + '"][data-key-glow]')
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
        try {
          window.store.setState({showFrameStats:true})
          await frame()
          await frame()
          let writes = 0
          const stop = window.store.subscribe(() => writes++)
          try { playTouchNote(64, true) } finally { stop() }
          if (writes) throw Error('Single live note woke the global store ' + writes + ' times')
          await frame()
          await frame()
          const attack = window.testMeter().attack
          if (!attack || attack.handlerMs < attack.soundMs || attack.followingMs === null || !(attack.peakMs >= attack.nextMs && attack.peakMs >= attack.followingMs))
            throw Error('Missing single note timings ' + JSON.stringify(attack))
          console.log('Single attack', attack)
          const first = lit(64)
          if (!first) throw Error('First key did not light')
          const proto=window.effectsFixture.GpuWaterfall.prototype
          const {draw, releaseTrail}=proto
          let added=0, released=0
          proto.draw=function(...args){added++;return draw.apply(this,args)}
          proto.releaseTrail=function(...args){released++;return releaseTrail.apply(this,args)}
          try {
            playTouchNote(66, true)
            await frame()
            await frame()
            if (lit(64) !== first || !lit(66)) throw Error('Second attack interrupted the held key')
            playTouchNote(66, false)
            await frame()
            await frame()
            if(added!==1 || released!==1)throw Error('Expected a single trail append and release '+JSON.stringify({added,released}))
          } finally {
            proto.draw=draw
            proto.releaseTrail=releaseTrail
          }
          if (lit(64) !== first || lit(66)) throw Error('Second release changed the held key')
          playTouchNote(64, false)
          await frame()
          for (const down of [true,false]) {
            playTouchNote(60, down)
            playTouchNote(61, down)
            await frame()
          }
          const times = window.testStats().releaseToNextAnimationCallback
          if (!times.white || !times.black || !times.chord) throw Error('Incomplete release timings '+JSON.stringify(times))
        } finally {
          window.store.setState({showFrameStats:false})
          playTouchNote(66, false)
          playTouchNote(64, false)
        }
      })
      // Exercise the shared WebGL path, then the independent fallback used
      // when a shared surface isn't available. Read pixels only in tests.
      await page.evaluate(async () => {
        const canvas = document.querySelector('[data-shared-surface] canvas[data-waterfall]')
        const key = document.querySelector('[data-android-note="60"]')
        if (!canvas || !document.querySelector('[data-trail-renderer="webgl2"]') ||
            !document.querySelector('[data-shared-keys]')) throw Error('Missing shared GPU surface')
        const rect = canvas.getBoundingClientRect()
        const keys = key.getBoundingClientRect()
        const roll = document.querySelector('.free-play-trails').getBoundingClientRect()
        if (rect.bottom < keys.bottom-2) throw Error('Shared surface ends above keys')
        const gl = canvas.getContext('webgl2')
        const pixel = new Uint8Array(4)
        const alpha = (x,y) => {
          gl.readPixels(Math.floor((x-rect.left)*canvas.width/rect.width),
            Math.floor((rect.bottom-y)*canvas.height/rect.height),1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
          return pixel[3]
        }
        const x = keys.left + keys.width/2
        window.playTestNote(60,true)
        await new Promise(resolve=>setTimeout(resolve,450))
        await new Promise(resolve=>requestAnimationFrame(resolve))
        const bar = alpha(x,roll.bottom-20)
        const glow = alpha(keys.left+1,keys.top+5)
        const clear = alpha(keys.left-keys.width*3, keys.top+5)
        const raised = document.querySelector('[data-android-note="61"]').getBoundingClientRect()
        const bleed = alpha(raised.left+raised.width/2, raised.top+raised.height*.45)
        if (bleed > 1) throw Error('White key light leaked onto C sharp: '+bleed)
        window.playTestNote(60,false)
        if (bar < 240 || glow < 5 || clear > 1)
          throw Error('Shared bar/keyboard glow or clipping failed ' + JSON.stringify({bar,glow,clear,rect,keys,roll}))
        // Isolate the cached bar layers for alpha checks without the mist,
        // particles or keyboard underneath. Drive them with the real roll clock.
        const { Application, BarSprites } = window.effectsFixture
        const app = new Application()
        await app.init({width:Math.round(roll.width),height:Math.round(roll.height),
          backgroundAlpha:0,autoStart:false,preserveDrawingBuffer:true})
        const bars = new BarSprites()
        app.stage.addChild(bars.whiteGlow,bars.blackGlow,bars.white,bars.black)
        const waterfall = new window.effectsFixture.WaterfallBars(bars)
        window.cachedBars = {app,bars}
        window.savedSurface = window.surface.getState()
        // Mirror complete reverse batches to the cached renderer. The roll
        // now owns live input directly, so no second key listener is needed.
        const proto = window.effectsFixture.WaterfallBars.prototype
        const incremental = Object.getOwnPropertyDescriptor(proto, 'incremental')
        const { begin, draw, end } = proto
        let source
        Object.defineProperty(proto, 'incremental', { configurable: true, get: () => false })
        proto.begin = function(w, height, scale, clock, speed, line, neon, glow, reverse) {
          begin.apply(this, arguments)
          if (!reverse || this === waterfall) return
          source = this
          if (app.screen.width !== w || app.screen.height !== line) app.renderer.resize(w, line)
          begin.call(waterfall, w, height, 1, clock, speed, line, neon, glow, true)
        }
        proto.draw = function(...args) {
          if (this === source) draw.apply(waterfall, args)
          return draw.apply(this, args)
        }
        proto.end = function() {
          end.call(this)
          if (this === source) {
            end.call(waterfall)
            app.render()
            source = undefined
          }
        }
        window.cachedBars.restore = () => {
          Object.assign(proto, { begin, draw, end })
          Object.defineProperty(proto, 'incremental', incremental)
        }
        window.surface.setState({ current: null })
      })
      await page.locator('[data-trail-renderer="cached"]').waitFor()
      // The shared timeline keeps the previous GPU test's released trail.
      // Wait for that 5px halo to leave before measuring the held halo.
      await page.locator('.free-play-trails[data-playing]').waitFor({ state: 'detached' })
      const box = await key.boundingBox()
      if (!box) throw Error('Missing free play keyboard')
      const x = box.x + box.width / 2,
        y = box.y + box.height * 0.85
      const base = await key.evaluate(el => getComputedStyle(el).background)
      if (await page.locator('.praxiano-wait-pulse').count()) throw Error('Idle pulses in Free Play')
      const touch = android ? await page.context().newCDPSession(page) : null
      if (touch) await page.evaluate(() => {
        window.keyClicks=0
        document.addEventListener('click',e=>{if(e.target.closest('[data-android-note]'))window.keyClicks++},true)
      })
      if (touch) await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      else {
        await page.mouse.move(x, y)
        await page.mouse.down()
      }
      await page.waitForFunction(() => window.liveKeys.getState().midiHeldKeys.has(60))
      await page.waitForTimeout(500)
      const pixels = () =>
        canvas.evaluate((marker) => {
          const el = document.createElement('canvas')
          const source = window.cachedBars.app.canvas
          el.width = source.width
          el.height = source.height
          const ctx = el.getContext('2d')
          ctx.drawImage(source,0,0)
          const rect = marker.getBoundingClientRect()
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
      const unlit = await pixels()
      if (unlit.last < unlit.height - 3) throw Error('Disabling glow hid free play notes '+JSON.stringify(unlit))
      await page.evaluate(() => window.store.setState({ hitEffectsEnabled: true }))
      if (process.env.PRAXIANO_PREVIEW) {
        for (const notes of [
          [60, 48, 67],
          [60, 48, 67, 63],
          [60, 48, 67, 63, 72],
        ]) {
          await page.evaluate((keys) => window.liveKeys.setState({ midiHeldKeys: new Set(keys) }), notes)
          await page.waitForTimeout(900)
        }
        await page.screenshot({ path: tmp + '/' + (android ? 'phone' : 'desktop') + '.png' })
        await page.evaluate(() => window.liveKeys.setState({ midiHeldKeys: new Set([60]) }))
      }
      if (touch) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await touch.detach()
      } else await page.mouse.up()
      await page.waitForFunction(() => !window.liveKeys.getState().midiHeldKeys.size)
      await page.waitForTimeout(300)
      const released = await pixels()
      if (!await key.evaluate((el,base)=>getComputedStyle(el).background===base,base))
        throw Error('White key did not return to idle on release')
      if (touch && await page.evaluate(()=>window.keyClicks)) throw Error('Duplicate key click after touch release')
      if (released.below < 3) throw Error('Glow missing below released note')
      // Track the solid bar even when its fading light still touches the keyboard.
      if (released.bodyEnd >= held.bodyEnd || (held.bodyStart > 0 && released.bodyStart >= held.bodyStart))
        throw Error('Note did not rise after release')
      await page.locator('.free-play-trails[data-playing]').waitFor({ state: 'detached' })
      await page.evaluate(() => window.liveKeys.setState({ midiHeldKeys: new Set([60]) }))
      await page.locator('.free-play-trails[data-playing]').waitFor()
      await page.evaluate(() => window.liveKeys.setState({ midiHeldKeys: new Set() }))
      await page.waitForTimeout(300)
      const tap = await pixels()
      if (tap.above < 3 || tap.below < 3) throw Error('Short note lost its glow ' + JSON.stringify(tap))
      if (await page.locator('.free-play :is(button, select)').count()) throw Error('Unexpected controls over Free Play')
      if (android) await checkBlackKeyChord()
      else await checkTypingChords()
      await page.evaluate(() => { window.cachedBars.restore(); window.surface.setState(window.savedSurface) })
      await page.locator('[data-trail-renderer="webgl2"]').waitFor()
      await page.evaluate(() => {
        window.cachedBars.bars.destroy()
        window.cachedBars.app.destroy()
        delete window.cachedBars
      })
      await page.locator('[data-shared-keys]').waitFor()
      if (profile) await profile(page,'Free Play')
      console.log('Free play passed', android ? 'Android' : 'desktop')
    }
    await click('Learning preferences')
    await settings.getByRole('combobox', { name: 'Starting level' }).waitFor()
    await checkSettings('Learning')
    const learningTab = settings.getByRole('tab', { name: 'Learning' })
    if (await learningTab.count()) {
      await learningTab.focus()
      await page.keyboard.press('ArrowLeft')
    } else await settings.getByLabel('Section', {exact:true}).selectOption('0')
    await setting('practiceAutoStartWait').waitFor()
    await checkSettings('Practice')
    await page.keyboard.press('Control+f')
    if (!(await search.evaluate((el) => el === document.activeElement)))
      throw Error('Settings search shortcut')
    await search.fill('mastery goals')
    await settings.locator('[data-settings-result=learningPreferences]').waitFor()
    await settings.getByRole('button', { name: 'Clear search' }).click()
    await setting('practiceAutoStartWait').waitFor()
    await settings.getByRole('button', { name: 'Close', exact: true }).click()
    if (
      await page
        .locator(
          '[data-ui=tab-settings],.settings-quick,#pf-toggle,.android-transport-actions [aria-label="Playback controls"]',
        )
        .count()
    )
      throw Error('Old controls still visible')
    const openGroup = async (group) =>
      page.evaluate((g) => window.store.getState().openSettingsWindow(g), group)
    const closeSettings = async () => settings.getByRole('button', { name: 'Close', exact: true }).click()
    await page.evaluate(() => window.store.setState({ hitEffectsEnabled: false }))
    await openGroup('advanced')
    const quality = setting('graphicsQuality')
    for (const mode of ['Performance', 'Balanced', 'High', 'Ultra', 'Automatic']) {
      await quality.getByRole('button', { name: mode, exact: true }).click()
      await page.waitForFunction(q => window.store.getState().graphicsQuality === q, mode)
    }
    const meter = setting('performanceMeter').getByRole('switch', { name: 'Performance meter' })
    await meter.click()
    await page.locator('[data-frame-meter]').first().waitFor({ state: 'attached' })
    await meter.click()
    await page.locator('[data-frame-meter]').first().waitFor({ state: 'detached' })
    await openGroup('piano-roll')
    if (await setting('visualEffects').getByRole('combobox', {name:'Pattern'}).count() ||
        await setting('visualEffects').getByRole('slider').count()) throw Error('Unexpected custom effect controls')
    const preset = setting('visualEffects').getByRole('combobox', { name: 'Waterfall effects' })
    await preset.selectOption({label:'Cinematic'})
    await page.waitForFunction(() => window.store.getState().visualPreset === 'cinematic')
    await preset.selectOption({label:'Off'})
    await page.waitForFunction(() => !window.store.getState().hitEffectsEnabled)
    for (const [label, id] of [['Subtle', 'classic'], ['Glow', 'neon'], ['Mist', 'neonMist'], ['Cinematic', 'cinematic']]) {
      await preset.selectOption({label})
      await page.waitForFunction(expected => {
        const s = window.store.getState()
        return s.hitEffectsEnabled && s.visualPreset === expected
      }, id)
    }
    const scope = setting('visualEffects').getByRole('combobox', { name: 'Apply to' })
    if (await scope.count()) throw Error('Unexpected visual effect track selector')
    const infoSection = settings.locator('.settings-disclosure > button').filter({hasText:'Musical information'})
    if (await infoSection.count()) await infoSection.click()
    for (const name of ['Octave guides', 'Live notation']) {
      const toggle = setting('musicalInfo').getByRole('switch', { name })
      const initial = await toggle.isChecked()
      await toggle.click()
      if (await toggle.isChecked() === initial) throw Error(name + ' toggle failed')
      await toggle.click()
    }
    const distance = setting('playbar').getByRole('slider', { name: 'Distance above keys' })
    if ((await distance.inputValue()) !== '0') throw Error('Playbar default distance')
    await distance.press('End')
    if ((await distance.inputValue()) !== '40') throw Error('Playbar maximum distance')
    await distance.press('Home')
    await checkSettings('Visuals')
    await closeSettings()
    if (android) {
      for (const [width, height] of [
        [640, 320],
        [812, 375],
        [1024, 768],
      ]) {
        await page.setViewportSize({ width, height })
        await page.evaluate(() => window.store.getState().openSettingsWindow('practice'))
        const waitSwitch = setting('practiceAutoStartWait').getByRole('switch')
        await waitSwitch.waitFor()
        if (!(await waitSwitch.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight)))
          throw Error('Wait obscured at ' + width)
        await checkSettings('Practice ' + width)
        if (width === 640) {
          await page.keyboard.press('Control+f')
          await search.fill('mastery')
          await settings.getByRole('button', {name:'Cancel',exact:true}).click()
          await settings.getByRole('combobox', { name: 'Category' }).selectOption('audio')
          if (await settings.locator('[data-settings-search]').inputValue()) throw Error('Category retained search')
        } else if (await settings.locator('.settings-category').isVisible())
          await settings.locator('.settings-category').selectOption('audio')
        else await settings.getByRole('button', { name: 'Audio', exact: true }).click()
        await setting('soundEngine').waitFor()
        await checkSettings('Audio ' + width)
        for (const [id, name, card] of [
          ['piano-roll', 'Visuals', 'visualEffects'],
        ]) {
          if (await settings.locator('.settings-category').isVisible())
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
            await click('Studio')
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
      await setting('soundEngine').waitFor()
      if (await page.getByText('VST3', { exact: true }).count()) throw Error('Android displayed VST3')
    } else {
      const homePositions = await coordinates()
      async function checkNav(screen) {
        await page.evaluate(
          () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
        )
        if (await page.locator('[data-player-menu]:visible').count() !== 1)
          throw Error('Expected one menu on ' + screen)
        if (await page.locator('.ws-navigation :is(.sync-indicator,[aria-label="Settings"])').count())
          throw Error('Unexpected navigation controls on ' + screen)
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
      await page.locator('[data-player-menu]').click()
      await page.locator('dialog.ws-player-menu').getByRole('button', { name: 'Settings', exact: true }).click()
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
      await page.locator('.library-content').getByRole('button',{name:/^Filters/}).click()
      const filters = page.locator('dialog.file-filters')
      await filters.getByRole('combobox',{name:'Difficulty'}).selectOption('1')
      await filters.getByRole('combobox',{name:'Sort by'}).selectOption('recent')
      await filters.getByRole('button',{name:'Done'}).click()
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
      await page.locator('.player-drawer').waitFor({state:'detached'})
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
        () => document.querySelector('.free-play-trails')?.getBoundingClientRect().height >= 519,
      )
      if ((await page.locator('.free-play-trails').boundingBox()).height < 519)
        throw Error('Waterfall height regression')
      await openGroup('piano-roll')
      await dock.getByRole('combobox', { name: 'Keyboard information' }).selectOption('input')
      await page.locator('.pf-info').waitFor()
      const notation = dock.getByRole('switch', { name: 'Live notation' })
      if (!(await notation.isChecked())) await notation.click()
      await dock.locator('.pf-staff').waitFor()
      await page.evaluate(() => window.liveKeys.setState({ midiHeldKeys: new Set([48, 60, 63, 67]) }))
      await page.locator('.pf-info .pf-staff ellipse').nth(3).waitFor()
      if (process.env.PRAXIANO_PREVIEW) await page.screenshot({ path: tmp + '/desktop-dock.png' })
      await page.evaluate(() => window.liveKeys.setState({ midiHeldKeys: new Set() }))
      await dock.getByRole('button', { name: 'Reset layout' }).click()
      await closeSettings()
      await bar.getByRole('button', { name: 'Fullscreen', exact: true }).click()
      await bar.getByRole('button', { name: 'Exit fullscreen', exact: true }).click()
      if (await bar.locator('[data-ui="chord-name"]').count()) throw Error('Chord still in toolbar')
      if (await page.locator('[data-keyboard-header]').count()) throw Error('Duplicate Play chord strip')
      if (await bar.locator('[popovertarget="pf-piano-menu"]').count()) throw Error('Piano menu visible in Free Play')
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
      await drawer.getByRole('button', { name: 'Close Library' }).press('Enter')
      const reopen = playerNav.locator('[data-library-toggle]')
      await reopen.waitFor()
      if (!(await reopen.evaluate((el) => el === document.activeElement))) throw Error('Drawer focus lost')
      await reopen.press('Enter')
      if ((await drawerWidth()) !== wide) throw Error('Reopening lost drawer width')
      await resize.dblclick()
      if ((await drawerWidth()) !== minimum) throw Error('Drawer reset failed')
      await drawer.getByRole('button', { name: 'Files', exact: true }).click()
      await drawer.getByRole('button', { name: 'Close Library' }).click()
      await checkNav('Play without drawer')
      await playerNav.getByRole('button', { name: 'Practice', exact: true }).click()
      await selected.filter({ hasText: 'Practice' }).waitFor()
      await checkNav('Practice')
      await page.locator('[data-practice-picker]').waitFor()
      await playerNav.getByRole('button', { name: 'Play', exact: true }).click()
      await page.locator('[data-practice-picker]').waitFor({ state: 'hidden' })
      await page.setViewportSize({ width: 900, height: 480 })
      const compactMenu = page.locator('[data-player-menu]')
      await compactMenu.click()
      const compactDialog = page.getByRole('dialog', { name: 'Menu', exact: true })
      await compactDialog.getByRole('button', { name: 'Practice', exact: true }).click()
      await page.locator('[data-practice-picker]').waitFor()
      await compactMenu.click()
      await compactDialog.getByRole('button', { name: 'Play', exact: true }).click()
      await page.setViewportSize({ width: 1440, height: 820 })
      await compactMenu.waitFor({ state: 'visible' })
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
      await page.locator('[data-player-menu]').click()
      await detail('audio')
      const instrument = page.getByRole('button', { name: 'Instrument', exact: true })
      await page.evaluate(() => window.mockInstrument(true, false, true))
      await page.waitForFunction(() => !!window.finishOpening)
      if (await instrument.count()) throw Error('Instrument exposed during VST3 load')
      await page.evaluate(() => window.finishOpening())
      await page.locator('[data-hint="Instrument editor"]').waitFor()
      if ((await page.locator('[data-endpoint=audio]').first().textContent()).trim() !== 'VST3')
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
    const output = page.locator('[data-endpoint=audio]').first()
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
        await choose('WASAPI Shared')
        await page.waitForFunction(()=>window.testBank==='generaluser-gs')
        await setting('soundFonts').getByRole('button',{name:/^Long imported/}).click()
        await page.waitForFunction(()=>window.testBank==='test.sf2')
        await choose('WASAPI Exclusive')
        await page.waitForFunction(()=>window.testDriver==='exclusive')
        await setting('soundEngine').getByRole('button',{name:'Basic',exact:true}).click()
        await engine.click()
        await driver.getByRole('button',{name:'WASAPI Exclusive',pressed:true}).waitFor()
        await choose('Standard')
        await setting('soundFonts').getByRole('button',{name:/^Long imported/,pressed:true}).waitFor()
        await setting('soundFonts').getByRole('button',{name:/GeneralUser GS/}).click()
      }
      await checkSettings('Audio ' + label)
      if (process.env.PRAXIANO_PREVIEW && label === 'SoundFont') await page.screenshot({path:tmp+'/'+(android?'phone':'desktop')+'-studio.png'})
    }
    await closeSettings()
    const previous = await page.evaluate(() => window.store.getState().keyboardSize)
    for (const size of [25, 32, 37, 49, 61, 73, 76, 88, 97, previous]) {
      await page.evaluate((n) => {
        const s = window.store.getState()
        s.setKeyboardSize(n)
      }, size)
      await page.waitForFunction(
        (n) => document.querySelectorAll('[data-android-note]').length === n,
        size,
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
    await page.evaluate(() => {
      if (window.engine.current().name !== 'play') throw Error('Song mode missing')
      window.songCanvas = document.querySelector('[data-waterfall]')
      window.songKeyboard = document.querySelector('[data-keyboard-keys]')
    })
    if (android) {
      await page.locator('[data-player-menu]').click()
      await detail('playback')
      const playback = page.locator('[data-playback-controls="play"]')
      await playback.locator('[data-ui="tempo"]').waitFor()
      const loop = playback.locator('[data-ui="loop"] button')
      for (const enabled of [true, false]) {
        await loop.click()
        if (await page.evaluate(() => window.store.getState().loopRegionActive) !== enabled)
          throw Error('Mobile loop did not update the playback clock')
      }
      await page.locator('.ws-player-menu [data-menu-close]').click()
    }
    // Focused input must follow release even in normal song playback.
    const focusedKey = page.locator('[data-android-note="61"]').first()
    await focusedKey.focus()
    await page.keyboard.down('Enter')
    await page.waitForFunction(() => window.liveKeys.getState().midiHeldKeys.has(61))
    await page.keyboard.up('Enter')
    await page.waitForFunction(() => !window.liveKeys.getState().midiHeldKeys.has(61))
    await focusedKey.evaluate(key => key.blur())
    if (!android) {
      const key = await page.locator('[data-android-note="60"]').first().boundingBox()
      await page.mouse.move(key.x + key.width / 2, key.y + key.height * 0.85)
      await page.mouse.down()
      await page.waitForTimeout(620)
      if (!(await page.evaluate(() => window.liveKeys.getState().midiHeldKeys.has(60))))
        throw Error('Mouse note stopped before release')
      await page.mouse.up()
      await page.waitForFunction(() => !window.liveKeys.getState().midiHeldKeys.has(60))
    }
    // DOM and WebGL checks alone cannot detect an opaque waterfall
    // composited over otherwise healthy keys. Sample the final screenshot.
    async function checkVisibleKeys(label) {
      const bounds = await page.locator('[data-keyboard-keys]').first().evaluate(el => {
        const area = el.getBoundingClientRect()
        return [...el.querySelectorAll('[data-android-note]')].map(key => {
          const r = key.getBoundingClientRect()
          return { black: key.hasAttribute('data-black-key'), x: Math.floor(r.left+r.width/2),
            y: Math.floor(r.top+r.height*.78) }
        }).filter(k => k.x > area.left && k.x < area.right)
      })
      const png = new PNG(await page.screenshot({ scale: 'css' }))
      const pixels = await new Promise(resolve => png.decode(resolve))
      let white = 0, black = 0
      for (const key of bounds) {
        const i = (key.y * png.width + key.x) * 4
        const brightness = (pixels[i] + pixels[i+1] + pixels[i+2]) / 3
        if (!key.black && brightness > 160) white++
        if (key.black && brightness < 110) black++
      }
      if (white < 3 || black < 2) throw Error(label + ' keys obscured: ' + JSON.stringify({white,black}))
      console.log(label, 'visible keys', white, black)
    }
    const capture = async (name) => {
      if (process.env.PRAXIANO_PREVIEW)
        await page.screenshot({ path: tmp + '/' + (android ? 'phone' : 'desktop') + '-' + name + '.png' })
    }
    async function checkToolbarAlignment() {
      const windowModeFree = await page.evaluate(() => window.engine.current().name === 'free')
      const items = await page.locator(android ? '.android-transport-actions' : '.pf-bar').evaluate(bar =>
        [...bar.querySelectorAll('button:has(> .toolbar-label)')].filter(b => b.offsetWidth).map(b => {
          const label = b.querySelector('.toolbar-label')
          const icon = b.querySelector('svg').getBoundingClientRect()
          const button = b.getBoundingClientRect()
          return { name: label.textContent, top: icon.top, height: icon.height, caption: label.offsetWidth > 1,
            offset: icon.left + icon.width / 2 - button.left - button.width / 2 }
        }))
      const caption = await page.locator('.ws-player-nav [data-fullscreen-toggle]').isVisible()
      if (items.length + Number(caption) < (windowModeFree ? 1 : 2) || items.some(i => i.height !== 20 || Math.abs(i.offset) > 1 ||
        Math.abs(i.top - items[0].top) > 1 || i.caption))
        throw Error('Toolbar alignment ' + JSON.stringify(items))
    }
    await checkToolbarAlignment()
    if (!android) {
      if (await page.locator('[data-ui="tracks-panel"]').count()) throw Error('Unexpected Tracks rail')
      await page.locator('[data-player-menu]').click()
      await detail('audio')
      const mixer = page.locator('.ws-player-menu [data-hint="Console Mixer"]')
      await mixer.click()
      await page.waitForFunction(() => window.store.getState().mixerOpen)
      await page.evaluate(() => window.store.getState().setMixerOpen(false))
      await page.locator('.ws-player-nav [aria-label="Studio"]').click()
      await page.locator('.ws-studio').getByRole('button', { name: 'Tracks', exact: true }).click()
      await page.locator('[data-ui="tracks-panel"]').waitFor()
      await page.evaluate(() => window.store.getState().setTrackPanelOpen(false))
      await page.locator('[data-ui="tracks-panel"]').waitFor({ state: 'detached' })
    }
    await capture('dense')
    await checkBlackRow('Play')
    await checkBlackKeyChord()
    if (await page.locator('[data-keyboard-header]').count()) throw Error('Unexpected Play strip')
    await page.locator('[data-piano-roll-area] .pf-chord [data-ui="chord-name"]').waitFor({state:'attached'})
    if (!(await page.evaluate(() => window.startTestPractice()))) throw Error('Could not enter Practice')
    await page.waitForTimeout(300)
    const state = await page.evaluate(() => {
      const p = window.testPractice.getState()
      return [p.active, p.songReady, p.waitOn, p.notReady]
    })
    if (!state[0] || !state[1] || !state[2]) throw Error('Wait entry ' + state)
    const originalHands = await page.evaluate(() => ({
      hand: window.testPractice.getState().hand,
      auto: window.store.getState().practiceAutoLeftHand,
    }))
    await page.locator('[data-player-menu]').click()
    await page.locator('.ws-player-menu').getByRole('button', {name:'Practice Controls',exact:true}).click()
    const quickHands = page.locator('.coach-options .hand-choice')
    for (const enabled of [true, false]) {
      await page.evaluate(auto => {
        window.testPractice.setState({hand:'B'})
        window.store.setState({practiceAutoLeftHand:auto})
      }, enabled)
      await quickHands.getByRole('button', { name: enabled ? 'Right' : 'Both', pressed:true }).waitFor()
      await page.locator('.coach-options').getByRole('button',{name:'Auto left',pressed:enabled}).waitFor()
    }
    await page.locator('.practice-coach').getByRole('button',{name:'Close',exact:true}).first().click()
    await page.evaluate(({hand, auto}) => {
      window.testPractice.setState({hand})
      window.store.setState({practiceAutoLeftHand:auto})
    }, originalHands)
    await checkToolbarAlignment()
    await page.evaluate(() => {
      if (!window.songCanvas || document.querySelector('[data-waterfall]') !== window.songCanvas)
        throw Error('Practice replaced the renderer')
      if (!window.songKeyboard || document.querySelector('[data-keyboard-keys]') !== window.songKeyboard)
        throw Error('Mode switch replaced the keyboard')
      if (window.engine.current().clock !== 'player') throw Error('Wait clock not selected')
      document.activeElement?.blur()
    })
    await page.keyboard.press('Space')
    await page.waitForFunction(() => window.testWait.getState().holding)
    const slider = page.locator(android ? '.android-song-position input' : '.pf-time input').first()
    const bounds = await slider.boundingBox()
    if (!bounds) throw Error('Missing song slider')
    const cue = await page.evaluate(() => window.store.getState().currentTime)
    const y = bounds.y + bounds.height / 2
    await page.mouse.move(bounds.x + 2, y)
    await page.mouse.down()
    await page.mouse.move(bounds.x + bounds.width * .6, y, { steps: 3 })
    if (Math.abs(Number(await slider.inputValue()) - cue) < .01) throw Error('Scrub preview did not move')
    if (await page.evaluate(() => window.store.getState().currentTime) !== cue)
      throw Error('Dragging committed an intermediate practice cue')
    await page.mouse.move(bounds.x + 2, y)
    await page.mouse.up()
    await page.waitForFunction(() => window.testWait.getState().holding)
    await slider.blur()
    await page.keyboard.press('Space')
    await page.waitForFunction(() => !window.testWait.getState().holding)
    if (await page.evaluate(() => window.store.getState().playbackState === 'playing'))
      throw Error('Space resumed song audio instead of pausing Wait')
    await page.keyboard.press('Space')
    await page.waitForFunction(() => window.testWait.getState().holding)
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !window.testWait.getState().holding)
    await page.evaluate(() => {
      const s = window.store.getState()
      if (s.playbackState !== 'paused' || s.currentTime !== (s.loopRegionActive ? s.loopStart ?? 0 : 0))
        throw Error('Escape did not stop practice at the passage start')
      if (document.querySelector('[data-waterfall]') !== window.songCanvas ||
          document.querySelector('[data-keyboard-keys]') !== window.songKeyboard)
        throw Error('Practice stop replaced the instrument')
    })
    await capture('wait')
    await checkVisibleKeys('Practice')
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
    if (await page.locator('.practice-coach').getByRole('button', { name: 'Practice Controls' }).count())
      throw Error('Practice Controls covers notes')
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
      await checkBlackRow('Practice')
      if ((await readPassage()) !== originalPassage) throw Error('Resize changed practice at ' + width)
      if (width === 1024) await capture('tablet-wait')
      if (width === 640) await capture('compact-wait')
      if (android && width === 812) {
        const key = page.locator('[data-black-key][data-android-note="61"]').first()
        const rect = await key.boundingBox()
        if (!rect) throw Error('Missing landscape C sharp')
        const base = () => key.evaluate(el => {
          const style = getComputedStyle(el)
          return [style.background, style.boxShadow, style.border].join('|')
        })
        const idle = await base()
        const touch = await page.context().newCDPSession(page)
        try {
          for (let i = 0; i < 3; i++) {
            await touch.send('Input.dispatchTouchEvent', {type:'touchStart',
              touchPoints:[{x:rect.x+rect.width/2,y:rect.y+rect.height*.5}]})
            await page.waitForFunction(()=>window.liveKeys.getState().midiHeldKeys.has(61))
            await page.waitForFunction(()=>document.querySelector('[data-black-lit][data-android-note="61"]'))
            if (!await key.evaluate(el=>getComputedStyle(el,'::after').backgroundImage.includes('linear-gradient')))
              throw Error('Missing black key colour overlay')
            if (await base() !== idle) throw Error('Black key base changed on attack')
            await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
            await page.waitForFunction(()=>!window.liveKeys.getState().midiHeldKeys.size &&
              !document.querySelector('[data-black-lit][data-android-note="61"]'))
            if (await base() !== idle) throw Error('Black key base changed on release')
          }
        } finally { await touch.detach() }
        if (profile) await profile(page,'Practice')
        console.log('Landscape Practice black key releases passed')
      }
      const row = page.locator(android ? '.android-transport-actions' : '.pf-bar')
      const overflow = await row.evaluate((el) => el.scrollWidth - el.clientWidth)
      if (overflow > 2) throw Error('Compact transport overflow ' + width + ' by ' + overflow)
    }
    await page.evaluate(() => window.store.setState({ hitEffectsEnabled: false }))
    await capture('effects-off')
    await checkVisibleKeys('Practice effects off')
    await page.locator('[data-player-menu]').click()
    await detail('playback')
    await page.locator('[data-playback-controls="practice"]').waitFor()
    await page.locator('.ws-player-menu [data-menu-close]').click()
    if (!(await page.evaluate(() => window.testPractice.getState().waitOn)))
      throw Error('Playback Controls changed Wait')
    if (!android) {
      await openGroup('piano-roll')
      await setting('musicalInfo').getByRole('combobox', { name: 'Waterfall labels' }).selectOption('notes')
      await closeSettings()
      if (!(await page.evaluate(() => window.testPractice.getState().waitOn)))
        throw Error('Controls changed Wait')
    }
    await page.evaluate(() => window.store.setState({ hitEffectsEnabled: true, visualPreset: 'neonMist' }))
    if (process.env.PRAXIANO_PREVIEW) {
      await page.exposeFunction('capturePulse', () => capture('pulse'))
      await page.exposeFunction('captureHeld', () => capture('held-chord'))
    }
    console.log('Wait waterfall positions', await page.evaluate(() => window.checkWaitScroll()))
    const freePlay = page.getByRole('button', { name: 'Free Play', exact: true })
    if (await freePlay.count()) throw Error('Free Play visible during Practice')
    await page.locator('[data-player-menu]').click()
    await detail('playback')
    await page.locator('[data-playback-controls="practice"] [data-ui="practice-tempo"]').waitFor()
    await page.evaluate(() => { window.endTestPractice(); window.store.getState().resetBpm() })
    await page.locator('[data-playback-controls="play"] [data-ui="tempo"]').waitFor()
    await page.locator('.ws-player-menu header [aria-label="Close"]').click()
    await freePlay.click({ timeout: 5000 })
    await page.locator('.free-play-trails').waitFor({ timeout: 5000 })
    if (!android) {
      await page.locator('.pf-bar[data-free]').waitFor()
    }
    if (await freePlay.count() || await page.evaluate(() => !!window.store.getState().midi))
      throw Error('Free Play did not close the current song')
    await page.evaluate(() => {
      if (window.engine.current().name !== 'free' || document.querySelector('[data-waterfall]') !== window.songCanvas)
        throw Error('Free Play did not reuse the song renderer')
      if (!window.songKeyboard || document.querySelector('[data-keyboard-keys]') !== window.songKeyboard)
        throw Error('Mode switch replaced the keyboard')
    })
    // Re-enter Free Play with fresh input. A song's GPU slots must never be
    // mistaken for the previous set of rising trails.
    await page.evaluate(() => window.liveKeys.setState({ midiHeldKeys: new Set([60, 61]) }))
    await page.locator('.free-play-trails[data-playing]').waitFor({timeout:5000})
    await page.evaluate(() => window.liveKeys.setState({ midiHeldKeys: new Set() }))
    if (!android) {
      await page.evaluate(() => {
        window.showTestSong()
        window.store.getState().setKeyboardMode('floating')
      })
      const floatingKeys = page.locator('[data-floating-keyboard] [data-keyboard-keys]')
      await floatingKeys.waitFor({ timeout: 5000 })
      await page.evaluate(() => {
        if (document.querySelector('[data-floating-keyboard] [data-keyboard-keys]') !== window.songKeyboard)
          throw Error('Undocking replaced the keyboard')
        if (!window.startTestPractice()) throw Error('Practice from floating failed')
      })
      await page.locator('[data-training-dock] [data-keyboard-keys]').waitFor({timeout:5000})
      await page.evaluate(() => {
        if (document.querySelector('[data-keyboard-keys]') !== window.songKeyboard)
          throw Error('Entering practice from floating replaced the keyboard')
        window.endTestPractice()
      })
      await floatingKeys.waitFor({timeout:5000})
      await page.evaluate(() => {
        if (document.querySelectorAll('[data-keyboard-keys]').length !== 1 ||
            document.querySelector('[data-keyboard-keys]') !== window.songKeyboard ||
            document.querySelector('[data-waterfall]') !== window.songCanvas)
          throw Error('Leaving practice did not restore the same floating instrument')
      })
      console.log('Floating keyboard round trip passed')
    }
    if (errors.length) throw Error(errors.join('\n'))
    console.log(android ? 'Android shell passed' : 'Desktop shell passed')
    await page.close()
  }
} finally {
  await browser.close()
  server.close()
}
