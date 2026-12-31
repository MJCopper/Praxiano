import PDFDocument from 'pdfkit'
import { build } from 'vite'
import { readdirSync } from 'node:fs'

import pkg from '@tonejs/midi'
const { Midi } = pkg
const tmp = process.env.PRAXIANO_TEST_STAGE
if (!tmp || tmp !== process.env.TMPDIR)
  throw Error('Run scripts/check-workspace.sh from the repository root.')
const song = new Midi()
const tr = song.addTrack()
tr.addNote({ midi: 60, time: 0, duration: 0.6 })
const base64 = Buffer.from(song.toArray()).toString('base64')
const pdf = new PDFDocument()
const pages = []
pdf.on('data', (part) => pages.push(part))
const finished = new Promise((resolve) => pdf.on('end', resolve))
pdf.rect(30, 30, 50, 50).stroke()
pdf.addPage().circle(70, 70, 25).stroke()
pdf.addPage().rect(100, 100, 80, 80).stroke()
pdf.end()
await finished
const code = `
import '/src/index.css'
import React from 'react'
import {createRoot} from 'react-dom/client'
window.electronAPI=new Proxy({
sheetState:async()=>null,saveSheet:async()=>{},sheetBytes:async()=>Uint8Array.from(atob('${Buffer.concat(pages).toString('base64')}'),c=>c.charCodeAt(0)),
versionsOf:async()=>({original:null,versions:[]}),
recognition:{available:async()=>({score:false,piano:false,letters:false,mixed:false}),cancel:()=>{}},
i18nBoot:()=>null,getPrefs:async()=>({}),setPrefs:async prefs=>{if(window.failMark&&Object.keys(prefs).some(k=>k.startsWith('score.marks.')))throw Error('Mock write error')},
saveExport:async(path,folder,name,bytes)=>{window.savedFingers=bytes;return name},lessonCheckpoints:async()=>window.lessonRows||[],practiceDashboard:async()=>({takes:[],attempts:[]}),
statFiles:async paths=>paths.map(path=>({path,mtime:1,size:10})),
openMidiFile:async()=>({filePath:'Pop/test.mid',fileName:'test.mid',base64:'${base64}'}),
loadMidiFromPath:async path=>({filePath:path,fileName:'test.mid',base64:'${base64}'}),
catalogue:async ({write})=>(write||[]).map((r,i)=>({...r,id:i,title:'A very long title that should wrap onto several lines if necessary',category:'Pop',level:i,group:'one',progress:{count:0,passes:0}}))
},{get:(o,k)=>o[k]||(()=>Promise.resolve(null))})
const {useStore,libraryRestored}=await import('/src/store')
await libraryRestored
const {useCourse,blank}=await import('/src/store/curriculum')
window.largeLibrary=()=>{
 const previous=useCourse.getState()
 const items=Array.from({length:5000},(_,index)=>blank('Pop/Artist - Study '+Math.floor(index/2)+' - '+(index%2?'Easy':'Simple')+'.mid'))
 items[0].progress.last=100
 items[5].progress.last=200
 window.restoreSmallLibrary=()=>useCourse.setState(previous)
 useCourse.setState({items,ready:true,busy:false,offset:0,search:''})
}
const {TrainingPanel}=await import('/src/components/Training/Training')
const {useTraining}=await import('/src/practice/training')
useStore.setState({libraryFiles:['Simple','Easy'].map(name=>({path:'Pop/Exercise - '+name+'.mid',name}))})
useTraining.setState({open:true})
const {PlayerNavigation}=await import('/src/components/Workspace/Shell')
const {PlayerMenu}=await import('/src/components/Workspace/PlayerMenu')
const {ReferenceView}=await import('/src/components/Workspace/ReferenceView')
const {usePractice}=await import('/src/practice/practiceMode')
const {default:SessionPanel}=await import('/src/components/Practice/SessionPanel')
const {openProgress}=await import('/src/components/Practice/PracticeProgress')
const {madeUpWeeks}=await import('/src/components/Settings/defs/practice')
const {showCardFor,useSession,currentSession}=await import('/src/practice/session')
const {useReview}=await import('/src/practice/reviewState')
const {closeReview}=await import('/src/practice/review')
window.testRecent=()=>{
 window.testSong()
 useStore.setState({barStarts:[0,1,2,3]})
 const base={...madeUpWeeks()[0],hand:'R',way:'practise',wait:false,fromBar:1,toBar:3,input:'midi',played:[[0,60,80,0,0]]}
 currentSession().session.takes.push({...base,at:100,speed:65},{...base,at:200,speed:90},{...base,at:300,played:undefined})
 openProgress()
}
window.clearRecent=()=>{closeReview();currentSession().session.takes.length=0}
window.testReview=()=>{
 const takes=[65,80,100].map(speed=>({...madeUpWeeks()[0],speed,fromBar:1,toBar:12,hand:'R'}))
 useStore.setState({barStarts:Array.from({length:12},(_,i)=>i)})
 useReview.setState({open:true,takes,idx:2,unit:'bar',from:1,to:1})
}
window.endReview=()=>useReview.setState({open:false,takes:[],idx:0,unit:'screen'})
window.testRevisit=()=>{
 window.testSong()
 const take={...madeUpWeeks()[0],hand:'R',way:'wait',wait:false,input:'midi',bestStreak:12}
 useStore.setState({barStarts:[0,1,2,3]})
 usePractice.setState({active:true,hand:'B',waitOn:false})
 showCardFor(take)
 useSession.setState(s=>({card:{...s.card,focus:{from:2,to:3}}}))
}
window.revisited=()=>usePractice.getState().hand==='R'&&usePractice.getState().waitOn&&useStore.getState().currentTime===1&&useStore.getState().loopEnd===3
window.testSession=()=>{useTraining.setState({open:false});usePractice.setState({active:true});const takes=madeUpWeeks();showCardFor(takes[0]);openProgress(takes)}
window.testSong=()=>useStore.setState({midi:{fileName:'Test.mid',_filePath:'Test.mid',duration:20,tracks:[{index:0,notes:[{time:0,midi:60},{time:1,midi:64}]}]},tracks:[{index:0,muted:false,isDrum:false}]})
const {showQuickPractice}=await import('/src/components/Workspace/CoachSlot')
window.openQuickPractice=()=>showQuickPractice(true)
const {PracticeFeedback}=await import('/src/components/Practice/PracticeFeedback')
const {useFeedback}=await import('/src/practice/roundFeedback')
const {useMidiSettings}=await import('/src/store/midiSettings')
const {useMic}=await import('/src/practice/acoustic')
window.testInputs=()=>useMidiSettings.setState({listenMode:'all',devices:['Keys 25','Studio 49','Disconnected'].map((key,i)=>({key,name:key,connected:i<2,portIds:[]}))})
window.previewActive=()=>useMic.getState().preview
window.testSize=keyboardSize=>useStore.setState({keyboardSize})
const {useListen}=await import('/src/practice/listen')
window.testRange=()=>useListen.setState({reach:{low:48,high:72,L:{below:2,above:0},R:{below:0,above:1}}})
window.testHand=onlyHand=>usePractice.setState({onlyHand})
window.guideMix=()=>useStore.getState().tracks.map(t=>t.muted)
window.testCoach=()=>{useStore.setState({practiceMix:new Map(),tracks:[
{index:0,practicePart:true,practiceHand:'R',muted:false},
{index:1,trackName:'Organ',group:'organ',program:16,muted:false},
{index:2,trackName:'Strings'.repeat(12),group:'strings',program:48,muted:false},
{index:3,isDrum:true,muted:false},{index:4,practicePart:true,practiceHand:'L',muted:false}
]});usePractice.setState({songReady:true,trial:false,onlyHand:null,hand:'B',hearMine:false});useFeedback.setState({round:{...madeUpWeeks()[0],trial:true,end:'end'}})}
const {default:FirstLessonNotice}=await import('/src/components/Practice/FirstLessonNotice')
const {default:PracticePickSong}=await import('/src/components/Practice/PracticePickSong')
window.pickerLibrary=()=>useStore.getState().settingsPanelOpen
window.testPickerFiles=()=>{
 useStore.setState({settingsPanelOpen:false,queue:{paths:['Pop/Study One.mid','Rock/Study Two.mid','Pop/Another.mid'],index:0}})
 registerQueueOpener(async path=>{window.pickerSelection=path;return 'opened'})
}
window.testPicker=()=>usePractice.setState({songReady:false,notReady:'no-piano'})
window.testNotice=()=>{window.testSong();useStore.setState(s=>({midi:{...s.midi,_arranged:{mode:'test',original:'Test.mid'}},lessonNoticeSeen:[],playbackState:'stopped'}));usePractice.setState({active:true,songReady:true})}
const {default:LoopBars}=await import('/src/components/Practice/LoopBars')
const {TempoOptions}=await import('/src/components/Practice/TempoOptions')
const {default:LessonVersions}=await import('/src/components/Practice/LessonVersions')
const {default:ResumeLesson}=await import('/src/components/Practice/ResumeLesson')
const {useLessonIndex}=await import('/src/store/lessonIndex')
const {useSongVersions}=await import('/src/practice/songVersions')
const {registerQueueOpener}=await import('/src/utils/queueControl')
const {QuickArrangements}=await import('/src/components/Practice/ArrangementPicker')
window.testArrangements=()=>{
 const path=useStore.getState().midi._filePath
 useStore.setState({currentTime:3,barStarts:[0,2,4,6],loopStart:2,loopEnd:6,loopRegionActive:true})
 useSongVersions.setState({of:path,current:'written',kinds:{
 written:{path,kind:'written',ready:true,n:0},
 easier:{path:'Easier.mid',kind:'easier',ready:true,n:1},
 tune:{path:'Tune.mid',kind:'tune',ready:false,n:2}
 }})
 registerQueueOpener(async target=>{
 if(target==='Tune.mid')return 'failed'
 useStore.setState(s=>({midi:{...s.midi,_filePath:target},barStarts:[0,3,6,9]}))
 return 'opened'
 })
 const panel=document.createElement('div')
 panel.style.cssText='position:fixed;inset:0 auto auto 0;width:270px;max-height:100dvh;overflow:auto;z-index:9300;background:var(--bg-panel)'
 document.body.append(panel)
 createRoot(panel).render(<QuickArrangements close={()=>{window.switched=true}}/>)
}
window.loopAfterSwitch=()=>{const s=useStore.getState();return [s.currentTime,s.loopStart,s.loopEnd,s.loopRegionActive]}
window.testPlaylist=async()=>{
 const {QueueButton}=await import('/src/components/Transport/QueueButton')
 usePractice.setState({active:false})
 const paths=Array.from({length:30},(_,i)=>'Library/Study '+(i+1)+'.mid')
 useStore.setState(s=>({midi:{...s.midi,_filePath:paths[22]},queueEnabled:true,queue:{paths,index:22},queueViews:{playback:'songs',practice:'lessons'}}))
 registerQueueOpener(async path=>{window.playlistSelection=path;return 'opened'})
 const panel=document.createElement('div')
 panel.id='playlist-test'
 panel.style.cssText='position:fixed;right:0;top:0;z-index:999'
 document.body.append(panel)
 createRoot(panel).render(<QueueButton/>)
}
window.testNotation=async()=>{
 const {default:Score}=await import('/src/components/Practice/ScoreView')
 const {parseMidiBuffer}=await import('/src/utils/midiParser')
 const bytes=Uint8Array.from(atob('${base64}'),c=>c.charCodeAt(0))
 useStore.getState().setMidi(parseMidiBuffer(bytes.buffer,'Sample.mid','Sample.mid'))
 window.readFingering=()=>parseMidiBuffer(window.savedFingers.slice().buffer,'Saved.mid').tracks[0].notes[0].finger
 window.enableEditing=()=>{
   usePractice.setState({active:true,songReady:true,trial:false})
   useStore.setState(s=>({currentTime:0,tracks:s.tracks.map(tr=>({...tr,practicePart:true,practiceHand:'R'}))}))
 }
 const panel=document.createElement('div')
 panel.id='notation'
 panel.style.cssText='position:fixed;inset:0;z-index:11000'
 document.body.append(panel)
 const {usePracticing}=await import('/src/piano/usePianoTransport')
 function WorkspaceScore() {
   const practicing=usePracticing()
   return <Score practicing={practicing} split={false}/>
 }
 createRoot(panel).render(<WorkspaceScore/>)
}
window.testPDF=async()=>{
 const {default:Reader}=await import('/src/components/Practice/SheetReader')
 const panel=document.createElement('div')
 panel.style.cssText='position:fixed;inset:0;z-index:10000'
 document.body.append(panel)
 createRoot(panel).render(<Reader path="Sample.mid" reference={false}/>)
}
window.testPairing=()=>{
  const path='Pop/Exercise - Simple.mid'
  window.lessonRows=[{path,progress:{step:'right',speed:75,ready:false}}]
  useLessonIndex.setState({ready:true,links:{}})
  useStore.setState(s=>({midi:{...s.midi,_filePath:path},libraryFiles:[{path},...Array.from({length:14},(_,i)=>({path:'Folder'.repeat(18)+'/Variation '+i+'.mid'}))]}))
  const panel=document.createElement('div')
  panel.style.cssText='position:fixed;inset:0 auto auto 0;width:280px;z-index:9200;background:var(--bg-panel)'
  document.body.append(panel)
  createRoot(panel).render(<><ResumeLesson/><LessonVersions/></>)
}
window.testNumbers=()=>{usePractice.setState({active:false,ramp:false});useStore.setState({barStarts:Array.from({length:20},(_,i)=>i),currentTime:0,loopStart:null,loopEnd:null});createRoot(document.getElementById('numbers')).render(<><LoopBars/><TempoOptions/></>)}
function Fixture(){
const picker=usePractice(s=>s.active&&!s.songReady&&s.notReady==="no-piano")
const ready=usePractice(s=>s.songReady)
const view=usePractice(s=>s.view)
const open=useTraining(s=>s.open)
return <>{picker&&<PracticePickSong/>}<FirstLessonNotice/>{ready&&<PracticeFeedback pdf={false}/>}<SessionPanel/><div style={{display:'flex',flexDirection:'column',height:open?'100dvh':'auto'}}><PlayerNavigation/>{open&&<div style={{position:'relative',flex:1}}><TrainingPanel/></div>}</div>{!open&&<><PlayerMenu/><div style={{position:'relative',height:120}}>{['letters','video','keyboard'].includes(view)&&<ReferenceView view={view}/>}</div></>}</>
}
createRoot(document.getElementById('root')).render(<Fixture/>)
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
    target: 'esnext',
    publicDir: false,
    outDir: tmp + '/web',
    rollupOptions: { input: 'virtual:smoke', output: { entryFileNames: 'index.js' } },
  },
})
const { chromium } = await import(tmp + '/node_modules/playwright-core/index.mjs')
const browser = await chromium.launch({
  executablePath: process.env.PRAXIANO_BROWSER || '/usr/bin/brave-browser',
  args: ['--disable-gpu', '--disable-background-networking'],
})
try {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 812, height: 300 } })
  page.on('pageerror', (e) => {
    process.exitCode = 1
    console.log(e.stack.slice(0, 460))
  })
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 180))
  })
  const css = readdirSync(tmp + '/web/assets')
    .filter((f) => f.endsWith('.css'))
    .map((f) => '<link rel="stylesheet" href="/assets/' + f + '">')
    .join('')
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.hostname !== 'praxiano.test') return route.abort()
    if (url.pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        body:
          '<!doctype html>' +
          css +
          '<div id="root"></div><div id="numbers" style="position:fixed;inset:0 auto auto 0;width:280px;max-height:100dvh;overflow:auto;z-index:9000;background:var(--bg-panel)"></div><script type="module" src="/index.js"></script>',
      })
    if (!/^\/(assets\/)?[\w.-]+$/.test(url.pathname)) return route.abort()
    return route.fulfill({ path: tmp + '/web' + url.pathname })
  })
  await page.goto('https://praxiano.test/')
  page.setDefaultTimeout(10000)
  const click = async (name) => {
    const button = page.getByRole('button', { name, exact: true }).first()
    if (['Play','Home','Library','Progress','Exercises','Studio'].includes(name) && !await button.count())
      await page.locator('[data-player-menu]').click()
    await button.click()
  }
  await page.getByRole('navigation').waitFor()
  const audit = async (label) => {
    for (const width of [320, 568, 812, 1024, 1440]) {
      await page.setViewportSize({ width, height: width > 900 ? 700 : 240 })
      await page.waitForTimeout(60)
      const bad = await page.evaluate(() =>
        Array.from(document.querySelectorAll('section,section *'))
          .filter(
            (e) =>
              e.clientWidth && e.scrollWidth > e.clientWidth + 2 && !['INPUT', 'SELECT'].includes(e.tagName),
          )
          .map((e) => e.tagName + '.' + e.className)
          .slice(0, 5),
      )
      if (bad.length) {
        console.log(label, width, bad)
        process.exitCode = 1
      }
    }
  }
  const aboveFold = async (name) => {
    await page.setViewportSize({ width: 640, height: 320 })
    const button = page.getByRole('button', { name, exact: true })
    await button.waitFor()
    if (!(await button.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight)))
      throw Error(name + ' is below the fold')
  }
  await aboveFold('Start lesson')
  await click('Plan today')
  await audit('today')
  await click('Library')
  await audit('Learn')
  await page.evaluate(() => window.largeLibrary())
  await page.getByText('1–30 / 2500', { exact: true }).waitFor()
  if ((await page.locator('.pf-song-actions').count()) !== 60) throw Error('Arrangement paging')
  await page.getByRole('button', { name: 'Next', exact: true }).first().click()
  await page.getByText('31–60 / 2500', { exact: true }).waitFor()
  await page.getByRole('searchbox', { name: 'Search lessons' }).fill('Study 2499')
  await page.waitForFunction(() => document.querySelectorAll('.pf-song-actions').length === 2)
  await page.getByRole('searchbox', { name: 'Search lessons' }).fill('')
  await click('Filters')
  await page.getByRole('checkbox', { name: 'Recently practised' }).check()
  await page.waitForFunction(() => document.querySelectorAll('.pf-song-actions').length === 2)
  const titles = await page.locator('.course').innerText()
  if (!titles.includes('Study 2') || !titles.includes('Study 0') || titles.indexOf('Study 2') > titles.indexOf('Study 0'))
    throw Error('Recently practised order')
  await page.evaluate(() => window.restoreSmallLibrary())
  await click('Filters')
  console.log('5,000 arrangements, grouping, paging and search passed')
  await click('Simple · New')
  await audit('Practice')
  await page.setViewportSize({ width: 640, height: 320 })
  await page.locator('.ws-song-actions').waitFor()
  await page.waitForTimeout(150)
  if (
    !(await page
      .locator('.ws-song-actions')
      .evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight))
  )
    throw Error('Playback actions should fit above the fold on a phone')
  await page.getByText('Song details and practice goals', { exact: true }).click()
  await audit('Song details')
  const search = page.getByRole('searchbox', { name: 'Search lessons' })
  await search.fill('no matches here')
  if (await page.locator('.ws-inspector').count()) throw Error('Stale arrangement after filtering')
  await search.fill('')
  await click('Filters')
  await audit('Library filters')
  const difficulty = page.getByRole('combobox', { name: 'Difficulty', exact: true })
  await difficulty.selectOption('lesson')
  if (await page.locator('.ws-inspector').count()) throw Error('Stale arrangement after grade change')
  await difficulty.selectOption('0')
  const hands = page.getByRole('combobox', { name: 'Hands', exact: true })
  const fit = page.getByRole('checkbox', { name: 'Fits my keyboard' })
  await fit.check()
  await hands.selectOption('unknown')
  if (await fit.isChecked()) throw Error('Range unknown cannot require a measured fit')
  await fit.check()
  if (await hands.inputValue()) throw Error('Fit must clear unknown range')
  await fit.uncheck()
  await click('Filters')
  await page.getByRole('button', { name: 'Clear filters', exact: true }).first().click()
  await click('Filters')
  if (await difficulty.inputValue()) throw Error('Clear did not reset grade')
  await click('Filters')
  await click('Simple · New')
  await click('Build a drill')
  await page.waitForTimeout(200)

  await audit('drill')
  await click('Back')
  await click('Exercises')
  await aboveFold('Start exercise')
  await audit('exercises')
  await click('Start exercise')
  const settings = page.getByRole('button', { name: 'Exercise options', exact: true })
  if ((await settings.getAttribute('aria-expanded')) !== 'false')
    throw Error('Round started with settings open')
  await settings.click()
  await page.getByRole('combobox', { name: 'Hand used for training' }).waitFor()
  await settings.click()
  await audit('playing')
  await click('Exercises')
  await page.getByRole('button', { name: 'Start exercise', exact: true }).waitFor()
  await click('Studio')
  await audit('Studio')
  await click('Create lessons and simplify chords')
  await page.locator('.ws-tool .ws-studio-song').waitFor()
  await audit('Choose source')
  await click('Open file')
  await page.locator('.ws-tool-title').getByText('test.mid').waitFor()
  await page.getByText('Simplify chords', { exact: true }).click()
  await page.getByRole('spinbutton', { name: 'First bar' }).waitFor()
  await page.getByText('These chords already fit the selected limit.', { exact: true }).waitFor()
  await audit('Lesson creation')
  await click('Studio')
  await click('Transcribe to MIDI')
  await page.getByText('Scan a printed score · experimental', { exact: true }).click()
  await page.getByText('Keyboard video to MIDI · experimental', { exact: true }).click()
  await page.getByLabel('Audio file', { exact: true }).waitFor()
  await audit('Transcription')
  await click('Progress')
  await page.waitForTimeout(400)
  await audit('progress')
  await page.getByText('Practice goals', { exact: true }).click()
  await page.getByRole('combobox', { name: 'Daily goal' }).selectOption('20')
  await page.getByText('Today · 0 / 20 min', { exact: true }).waitFor()
  await click('Filters')
  const playMode = page.getByRole('combobox', { name: 'Mode', exact: true })
  await playMode.selectOption('1')
  await audit('Progress options')
  await click('Skills')
  if ((await playMode.count()) || (await page.locator('.ws-stats').count()))
    throw Error('Skills shows song controls')
  await click('Songs')
  if ((await playMode.inputValue()) !== '1') throw Error('Lost song filters')
  await click('Clear filters')
  if (await playMode.inputValue()) throw Error('Progress filters not cleared')
  await click('Filters')
  for (const name of ['Songs', 'Skills', 'History', 'Overview']) {
    await click(name)
    await audit(name)
  }
  console.log('Course navigation passed')
  await page.setViewportSize({ width: 812, height: 375 })
  await click('Play')
  await page.evaluate(() => window.testSong())
  for (const name of ['Letter notes', 'Keyboard only', 'Video reference', 'Waterfall']) {
    await page.locator('[data-player-menu]').click()
    await page.locator('[data-menu-page=view]').click()
    await click(name)
    if (name === 'Letter notes') await page.locator('.ws-letters').waitFor()
    if (name === 'Video reference') await page.locator('.ws-video').waitFor()
  }
  await page.locator('[data-player-menu]').click()
  const menu = page.locator('dialog.ws-player-menu')
  await page.locator('[data-menu-page=view]').click()
  const playbar = menu.getByRole('checkbox', { name: 'Playbar', exact: true })
  const dim = menu.getByRole('checkbox', { name: 'Dim below playbar' })
  await page.evaluate(() => window.testSize(88))
  await playbar.check()
  await dim.check()
  await playbar.uncheck()
  if (await dim.isEnabled()) throw Error('Dimming without playbar')
  for (const size of [25, 37, 49]) {
    await page.evaluate((size) => window.testSize(size), size)
    await menu.getByText('The playbar stays on for 25, 37 and 49 keys.').waitFor()
    if ((await playbar.isEnabled()) || !(await playbar.isChecked()) || !(await dim.isChecked()))
      throw Error('Portable playbar state')
  }
  await page.evaluate(() => window.testSize(88))
  await playbar.check()
  await dim.uncheck()
  for (const [width, height] of [
    [320, 480],
    [568, 320],
    [640, 320],
    [812, 375],
    [1024, 768],
    [1440, 820],
  ]) {
    await page.setViewportSize({ width, height })
    await menu.getByRole('group', { name: 'View' }).waitFor()
    const overflow = await menu.evaluate((el) =>
      [el, ...el.querySelectorAll('button')].some((node) => node.scrollWidth > node.clientWidth + 1),
    )
    if (overflow) throw Error('Player menu overflow at ' + width)
    const accessible = await menu.evaluate((el) => {
      const header = el.querySelector('header')
      const top = header.getBoundingClientRect().top
      const body = el.querySelector('.ws-player-menu-body')
      const sections = [...body.querySelectorAll('section')]
      for (const panel of [body, ...sections]) panel.scrollTop = panel.scrollHeight
      const last = [...sections.at(-1).querySelectorAll('button')].at(-1)
      const bounds = last.getBoundingClientRect()
      return (
        header.getBoundingClientRect().top === top &&
        bounds.bottom <= el.getBoundingClientRect().bottom + 1 &&
        bounds.top >= header.getBoundingClientRect().bottom - 1 &&
        sections.every((section) => section.scrollWidth <= section.clientWidth + 1)
      )
    })
    if (!accessible) throw Error('Player menu controls unreachable at ' + width)
  }
  await page.keyboard.press('Escape')
  await menu.locator('[data-menu-page=view]').waitFor()
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  await page.locator('[data-player-menu]').click()
  await menu.locator('[data-menu-page=view]').waitFor()
  if (await menu.getByRole('group', { name: 'Navigation' }).count())
    throw Error('View duplicates full navigation')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 812, height: 375 })
  await page.locator('[data-player-menu]').click()
  await click('Home')
  await page.getByRole('navigation').waitFor()
  console.log('Player navigation passed')
  await page.evaluate(() => window.testSession())
  const sessionPanel = page.getByRole('dialog', { name: 'Practice Review', exact: true })
  await sessionPanel.getByRole('button', { name: 'Right hand', exact: true }).click()
  await sessionPanel.getByRole('button', { name: 'Wait', exact: true }).click()
  await sessionPanel.getByRole('button', { name: 'Continuous' }).click()
  await sessionPanel.getByText('Note accuracy', { exact: true }).first().waitFor()
  for (const [width, height] of [
    [320, 480],
    [568, 320],
    [812, 375],
    [1440, 820],
  ]) {
    await page.setViewportSize({ width, height })
    const fits = await sessionPanel.evaluate((panel) => {
      const body = panel.querySelector('[role=tabpanel]')
      body.scrollTop = body.scrollHeight
      return (
        panel.getBoundingClientRect().bottom <= innerHeight &&
        panel.querySelector('[role=tablist]').getBoundingClientRect().top >= 0 &&
        [panel, body].every((el) => el.scrollWidth <= el.clientWidth + 1)
      )
    })
    if (!fits) throw Error('Session overflow at ' + width)
  }
  await page.evaluate(() => window.testRecent())
  const recentButtons = sessionPanel.locator('.progress-take button')
  await recentButtons.first().waitFor()
  if ((await recentButtons.count()) !== 2) throw Error('Review offered for missing notes')
  await page.setViewportSize({ width: 320, height: 480 })
  await recentButtons.last().click()
  await sessionPanel.locator('.review-summary').filter({ hasText: '65%' }).waitFor()
  await page.evaluate(() => window.clearRecent())
  await page.setViewportSize({ width: 1440, height: 820 })
  await page.evaluate(() => window.testReview())
  const reviewBody = sessionPanel.locator('.session-review')
  await reviewBody.getByRole('combobox', { name: 'Take' }).selectOption('0')
  await reviewBody.getByText(/65%/).waitFor()
  await reviewBody.getByRole('button', { name: 'Next take' }).click()
  await reviewBody.getByText(/80%/).waitFor()
  await reviewBody.getByRole('button', { name: 'Next bars' }).click()
  await reviewBody.getByText('Bar 2', { exact: true }).waitFor()
  await reviewBody.getByRole('button', { name: 'Score', exact: true }).click()
  await reviewBody.locator('button[aria-pressed=true]').filter({ hasText: 'Score' }).waitFor()
  for (const [width, height] of [
    [320, 480],
    [568, 320],
    [812, 375],
    [1440, 820],
  ]) {
    await page.setViewportSize({ width, height })
    if (
      !(await reviewBody.evaluate((el) =>
        [el.parentElement, el, ...el.querySelectorAll('button,.review-summary')].every(
          (n) => n.scrollWidth <= n.clientWidth + 1,
        ),
      ))
    )
      throw Error('Review overflow at ' + width)
  }
  await page.evaluate(() => window.endReview())
  await page.evaluate(() => window.testSession())
  console.log('Session review passed')
  await sessionPanel.getByRole('tab', { name: 'Progress' }).press('Home')
  await page.locator('[data-session-panel=overview]').waitFor()
  await sessionPanel.getByRole('button', { name: 'Close', exact: true }).click()
  await sessionPanel.waitFor({ state: 'hidden' })
  await page.evaluate(() => window.testRevisit())
  await sessionPanel.getByText('Best streak', { exact: true }).waitFor()
  for (const [width, height] of [
    [320, 480],
    [568, 320],
    [1440, 820],
  ]) {
    await page.setViewportSize({ width, height })
    if (
      !(await sessionPanel
        .locator('#session-content')
        .evaluate((el) =>
          [el, ...el.querySelectorAll('.round-metrics div,button')].every(
            (n) => n.scrollWidth <= n.clientWidth + 1,
          ),
        ))
    )
      throw Error('Overview overflow at ' + width)
  }
  await sessionPanel.getByRole('button', { name: 'Revisit bars 2–3' }).click()
  await page.waitForFunction(() => window.revisited())
  await sessionPanel.waitFor({ state: 'hidden' })
  console.log('Session layout passed')
  await page.evaluate(() => window.testCoach())
  const coach = page.locator('.practice-coach')
  await coach.getByRole('button', { name: 'Dismiss' }).click()
  await page.evaluate(() => window.openQuickPractice())
  const modes = coach.locator('.practice-modes')
  await modes.getByRole('button', { name: 'Spotlight', exact: true }).click()
  for (const name of ['Maestro', 'Virtuoso', 'Apprentice']) {
    const level = modes.getByRole('button', { name: new RegExp(name) })
    await level.click()
    if ((await level.getAttribute('aria-pressed')) !== 'true') throw Error('Spotlight level missing: ' + name)
  }
  if (await modes.getByRole('button', { name: 'Wait', exact: true }).count())
    throw Error('Wait shown during Spotlight')
  for (const [width, height] of [
    [320, 480],
    [568, 320],
    [1440, 820],
  ]) {
    await page.setViewportSize({ width, height })
    if (
      await modes.evaluate((el) =>
        [el, ...el.querySelectorAll('button')].some((n) => n.scrollWidth > n.clientWidth + 1),
      )
    )
      throw Error('Spotlight overflow at ' + width)
  }
  await modes.getByRole('button', { name: 'Play along', exact: true }).click()
  await modes.getByRole('button', { name: 'Wait', exact: true }).waitFor()
  const waitButton = modes.getByRole('button', { name: 'Wait', exact: true })
  const wasWaiting = await waitButton.getAttribute('aria-pressed') === 'true'
  if (wasWaiting) await waitButton.click()
  const guideAudio = modes.getByRole('checkbox', { name: /Guide audio/ })
  await guideAudio.check()
  await page.waitForFunction(() => window.guideMix().every(muted => !muted))
  await guideAudio.uncheck()
  await page.waitForFunction(() => window.guideMix().join() === 'true,false,false,false,true')
  await waitButton.click()
  await guideAudio.waitFor({ state: 'hidden' })
  if (!wasWaiting) await waitButton.click()
  console.log('Practice modes and guide audio passed')
  const mix = coach.locator('.practice-mixer')
  await mix.locator('summary').click()
  await mix.getByRole('button', { name: 'Focus', exact: true }).click()
  await mix.getByRole('button', { name: /^Unmute Strings/ }).waitFor()
  await mix.getByRole('button', { name: 'Mute Organ', exact: true }).click()
  await mix.getByText('Your mix', { exact: true }).waitFor()
  await mix.getByRole('button', { name: 'Show Organ on the piano roll' }).click()
  await mix.getByRole('button', { name: 'Hide Organ from the piano roll', pressed: true }).waitFor()
  await mix.getByRole('button', { name: 'Piano', exact: true }).click()
  await mix.getByRole('button', { name: 'Unmute Track 4' }).waitFor()
  await mix.getByRole('button', { name: 'Band', exact: true }).click()
  await mix.getByRole('button', { name: 'Mute Organ', exact: true }).waitFor()
  console.log('Practice mixer passed')
  const handButtons = coach.getByRole('group', { name: 'Hands', exact: true })
  const autoLeft = coach.getByRole('button', { name: 'Auto left', exact: true })
  await handButtons.getByRole('button', { name: 'Both' }).click()
  await autoLeft.click()
  await handButtons.getByRole('button', { name: 'Right', pressed: true }).waitFor()
  await handButtons.getByRole('button', { name: 'Left' }).click()
  await handButtons.getByRole('button', { name: 'Left', pressed: true }).waitFor()
  if ((await autoLeft.getAttribute('aria-pressed')) !== 'false') throw Error('Auto left still active')
  await handButtons.getByRole('button', { name: 'Both' }).click()
  await page.evaluate(() => window.testRange())
  await coach.getByText(/^Keyboard range/).click()
  await coach.getByText(/2 left-hand notes are below/).waitFor()
  await coach.getByRole('checkbox', { name: 'Play them an octave in' }).waitFor()
  console.log('Hand controls passed')
  await coach.getByText('Guided practice', { exact: true }).click()
  const guide = coach.locator('.lesson-guide')
  await guide.getByText('Listen to the passage', { exact: true }).waitFor()
  if ((await guide.locator('li').count()) !== 8) throw Error('Missing guided steps')
  await page.evaluate(() => window.testHand('R'))
  await guide.getByText('Wait for each note', { exact: true }).waitFor()
  if ((await guide.locator('li').count()) !== 6) throw Error('Unexpected single hand steps')
  await page.evaluate(() => window.testHand(null))
  await guide.getByText('Practice rules', { exact: true }).click()
  const advance = guide.getByRole('checkbox', { name: 'Auto advance' })
  const before = await advance.isChecked()
  await advance.click()
  if ((await advance.isChecked()) === before) throw Error('Auto advance toggle failed')
  await advance.click()
  await guide.locator('.tempo-options summary').click()
  console.log('Guided practice passed')
  await coach.getByText('Fingering and hand guides', { exact: true }).click()
  const fingers = coach.locator('.finger-options')
  const hints = fingers.getByRole('checkbox', { name: 'Suggested fingering' })
  const keys = fingers.getByRole('button', { name: 'Keyboard' })
  await hints.uncheck()
  if ((await keys.getAttribute('aria-pressed')) === 'true') await keys.click()
  await fingers.getByRole('button', { name: 'Left hand guide' }).click()
  await fingers.getByText('Turn on Keyboard to see the hand guides.').waitFor()
  await keys.click()
  if (await hints.isChecked()) throw Error('Keyboard changed suggested fingering')
  await fingers.getByRole('slider', { name: 'Preview' }).press('ArrowRight')
  await fingers.getByText('300 ms', { exact: true }).waitFor()
  await fingers.getByRole('slider', { name: 'Opacity' }).press('ArrowLeft')
  await fingers.getByText('70%', { exact: true }).waitFor()
  await fingers.getByRole('button', { name: 'Right hand guide' }).click()
  await fingers.getByRole('button', { name: 'Left hand guide', pressed: true }).waitFor()
  console.log('Hand guides passed')
  await coach.getByText('View · Waterfall', { exact: true }).click()
  await coach.getByRole('button', { name: 'Waterfall', pressed: true }).waitFor()
  const grid = coach.getByRole('checkbox', { name: 'Bar numbers & grid lines' })
  const gridBefore = await grid.isChecked()
  await grid.click()
  if ((await grid.isChecked()) === gridBefore) throw Error('Grid toggle failed')
  await grid.click()
  console.log('View controls passed')
  await page.evaluate(() => window.testInputs())
  const inputs = coach.locator('.practice-inputs')
  await coach.getByText('Input · Every keyboard', { exact: true }).click()
  await inputs.getByRole('button', { name: 'Computer keyboard' }).click()
  await inputs.getByRole('button', { name: 'Raise octave' }).click()
  await inputs.getByText('Octave 5', { exact: true }).waitFor()
  await inputs.getByRole('button', { name: 'Lower octave' }).click()
  await inputs.getByRole('button', { name: 'Computer keyboard' }).click()
  await inputs.getByRole('button', { name: 'Preview microphone' }).click()
  await inputs.getByRole('button', { name: 'Stop microphone preview' }).waitFor()
  await coach.getByText('Input · Every keyboard', { exact: true }).click()
  await page.waitForFunction(() => !window.previewActive())
  await coach.getByText('Input · Every keyboard', { exact: true }).click()
  if (await inputs.getByText('Disconnected').count()) throw Error('Disconnected input listed')
  await coach.getByText('Loops and guidance', { exact: true }).click()
  await coach.getByText('Feedback', { exact: true }).click()
  for (const [width, height] of [
    [320, 480],
    [568, 320],
    [1440, 820],
  ]) {
    await page.setViewportSize({ width, height })
    const fits = await coach
      .locator('.coach-options')
      .evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth + 1 &&
          el.getBoundingClientRect().right <= innerWidth &&
          el.clientWidth >= 250,
      )
    if (!fits) throw Error('Practice Controls overflow at ' + width)
  }
  await coach.getByRole('button', { name: 'Close', exact: true }).click()
  await page.evaluate(() => window.openQuickPractice())
  await coach.getByText('Fingering and hand guides', { exact: true }).click()
  await fingers.getByRole('button', { name: 'Right hand guide', pressed: true }).waitFor()
  await fingers.getByText('300 ms', { exact: true }).waitFor()
  await coach.getByRole('button', { name: 'Close', exact: true }).click()
  await page.evaluate(() => window.openQuickPractice())
  await coach.getByText('Input · Every keyboard', { exact: true }).click()
  await inputs.getByRole('button', { name: 'Studio 49' }).click()
  await page.evaluate(() => window.openQuickPractice())
  await coach.getByText('Input · Studio 49', { exact: true }).click()
  await inputs.getByRole('button', { name: 'Studio 49', pressed: true }).waitFor()
  await inputs.getByRole('button', { name: 'Every keyboard' }).click()
  console.log('Practice inputs passed')
  console.log('Practice Controls passed')
  await page.evaluate(() => window.testNotice())
  const notice = page.getByRole('dialog', { name: 'A lesson Praxiano arranged' })
  await notice.waitFor()
  for (const [width, height] of [
    [320, 480],
    [568, 256],
    [812, 375],
    [1440, 820],
  ]) {
    await page.setViewportSize({ width, height })
    const fits = await notice.evaluate((el) => {
      const body = el.querySelector('.lesson-notice-copy')
      body.scrollTop = body.scrollHeight
      return (
        el.querySelector('header').getBoundingClientRect().top >= 0 &&
        el.querySelector('footer').getBoundingClientRect().bottom <= innerHeight &&
        body.clientHeight > 60 &&
        [body, el].every((n) => n.scrollWidth <= n.clientWidth + 1)
      )
    })
    if (!fits) throw Error('Lesson notice overflow at ' + width)
  }
  await notice.getByRole('button', { name: 'Got it' }).click()
  await notice.waitFor({ state: 'hidden' })
  console.log('Lesson notice passed')
  await page.evaluate(() => window.testPicker())
  const pickerPanel = page.locator('[data-practice-picker]')
  await pickerPanel.waitFor()
  await pickerPanel.getByRole('button', { name: 'Library', exact: true }).click()
  await page.waitForFunction(() => window.pickerLibrary())
  await page.evaluate(() => window.testPickerFiles())
  await pickerPanel.getByRole('button', { name: /To prepare/ }).click()
  for (const [width, height] of [
    [320, 480],
    [568, 320],
    [1440, 820],
  ]) {
    await page.setViewportSize({ width, height })
    const fits = await pickerPanel.evaluate(
      (el) =>
        el.getBoundingClientRect().bottom <= innerHeight &&
        el.clientHeight > 100 &&
        [el, ...el.querySelectorAll('.lesson-notice-copy,button')].every(
          (n) => n.scrollWidth <= n.clientWidth + 1,
        ),
    )
    if (!fits) throw Error('Practice picker overflow at ' + width)
  }
  const pickerSearch = pickerPanel.getByRole('searchbox')
  await pickerSearch.fill('Rock')
  await pickerPanel.locator('.picker-song').waitFor()
  await pickerSearch.press('Escape')
  if ((await pickerSearch.inputValue()) || (await pickerPanel.locator('.picker-song').count()) !== 3)
    throw Error('Picker search did not reset')
  await pickerSearch.fill('Rock')
  await pickerSearch.press('Enter')
  await page.waitForFunction(() => window.pickerSelection === 'Rock/Study Two.mid')
  console.log('Practice picker passed')
  await page.evaluate(() => window.testNumbers())
  await page.locator('#numbers button').first().click()
  const loopPanel = page.getByRole('menu', { name: 'Loop', exact: true })
  const firstBar = loopPanel.getByRole('spinbutton', { name: 'First bar' })
  await firstBar.fill('12')
  await firstBar.press('Enter')
  const lastBar = loopPanel.getByRole('spinbutton', { name: 'Last bar' })
  if ((await lastBar.inputValue()) !== '12') throw Error('Loop end did not follow first bar')
  await loopPanel.getByRole('button', { name: 'Increase Last bar' }).click()
  if ((await lastBar.inputValue()) !== '13') throw Error('Last bar step failed')
  await page.setViewportSize({ width: 320, height: 360 })
  await page.waitForFunction(
    () =>
      document.querySelector('.practice-numbers').closest('[role=menu]').getBoundingClientRect().bottom <=
      innerHeight,
  )
  if (await loopPanel.evaluate((n) => n.scrollWidth > n.clientWidth + 1)) throw Error('Loop overflow')
  await page.keyboard.press('Escape')
  await page.locator('#numbers summary').click()
  const accuracy = page.getByRole('spinbutton', { name: 'Accuracy %' })
  await accuracy.fill('')
  const applyRule = page.getByRole('button', { name: 'Apply accuracy rule' })
  if (await applyRule.isEnabled()) throw Error('Empty accuracy accepted')
  await accuracy.fill('85')
  await applyRule.click()
  await page.locator('#numbers summary').filter({ hasText: '85%' }).waitFor()
  console.log('Practice numbers passed')
  await page.evaluate(() => window.testPairing())
  await page.getByRole('button', { name: /Resume lesson.*Right hand.*75%/ }).waitFor()
  const pair = page.getByRole('button', { name: 'Pair versions', exact: true })
  await pair.click()
  const pairing = page.getByRole('dialog', { name: 'Pair versions' })
  const pairSearch = pairing.getByRole('searchbox')
  await pairSearch.fill('missing')
  await pairing.getByRole('status').waitFor()
  await pairSearch.fill('Variation')
  for (const [width, height] of [
    [320, 480],
    [568, 260],
    [1440, 820],
  ]) {
    await page.setViewportSize({ width, height })
    const fits = await pairing.evaluate((el) => {
      const results = el.querySelector('.pair-results')
      results.scrollTop = results.scrollHeight
      return (
        results.clientHeight >= 48 &&
        el.getBoundingClientRect().bottom <= innerHeight &&
        [el, results, ...results.querySelectorAll('button')].every((n) => n.scrollWidth <= n.clientWidth + 1)
      )
    })
    if (!fits) throw Error('Pairing overflow at ' + width)
  }
  await pairSearch.fill('Variation 13')
  await pairing.getByRole('button', { name: /Variation 13/ }).click()
  await pairing.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Variation 13.mid', exact: true }).waitFor()
  await pair.click()
  await pairing.getByRole('button', { name: 'Restore automatic pairing' }).click()
  await pairing.waitFor({ state: 'hidden' })
  console.log('Lesson library passed')
  await page.evaluate(() => window.testArrangements())
  await page.getByText('Version · Original', { exact: true }).click()
  const arrangements = page.getByRole('group', { name: 'Version of the song' })
  await arrangements.getByRole('button', { name: /Melody on top.*Needs preparation/ }).click()
  await arrangements.getByRole('alert').waitFor()
  if (await arrangements.evaluate((el) => el.scrollWidth > el.clientWidth + 1))
    throw Error('Arrangement overflow')
  await arrangements.getByRole('button', { name: /Simple piano.*Ready/ }).click()
  await page.waitForFunction(() => window.switched)
  const restored = await page.evaluate(() => window.loopAfterSwitch())
  if (JSON.stringify(restored) !== '[4.5,3,9,true]') throw Error('Wrong version loop ' + restored)
  console.log('Arrangement switch passed')
  await page.evaluate(() => window.testPlaylist())
  await page.locator('#playlist-test button').click()
  const playlist = page.getByRole('dialog', { name: 'Practice queue' })
  const filterQueue = playlist.getByRole('searchbox', { name: 'Search playlist' })
  await playlist.locator('[aria-current=true]').waitFor()
  if (!(await playlist.locator('.playlist-list').evaluate((n) => n.scrollTop > 0)))
    throw Error('Current song missed')
  await filterQueue.fill('study 2')
  for (const [width, height] of [
    [320, 480],
    [568, 260],
    [812, 375],
    [1440, 820],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(80)
    const fits = await playlist.evaluate((el) => {
      const box = el.getBoundingClientRect()
      return (
        box.left >= 0 &&
        box.right <= innerWidth &&
        box.bottom <= innerHeight &&
        el.querySelector('.playlist-list').clientHeight >= 48
      )
    })
    if (!fits || (await filterQueue.inputValue()) !== 'study 2') throw Error('Playlist layout at ' + width)
  }
  await playlist.getByRole('button', { name: 'Next song', exact: true }).click()
  await page.waitForFunction(() => window.playlistSelection === 'Library/Study 24.mid')
  await playlist.getByRole('button', { name: 'Previous song', exact: true }).click()
  await page.waitForFunction(() => window.playlistSelection === 'Library/Study 23.mid')
  await filterQueue.fill('missing')
  await playlist.getByText('No matching songs in this tab.').waitFor()
  await filterQueue.press('Escape')
  if (await filterQueue.inputValue()) throw Error('Playlist search not cleared')
  await filterQueue.fill('study 27')
  await filterQueue.press('Enter')
  await page.waitForFunction(() => window.playlistSelection === 'Library/Study 27.mid')
  await playlist.waitFor({ state: 'hidden' })
  console.log('Playlist passed')
  await page.evaluate(() => window.testPDF())
  const reader = page.locator('[data-sheet-reader]')
  const jump = reader.getByRole('textbox', { name: 'Page number' })
  await jump.fill('3')
  await jump.press('Enter')
  if (await reader.getByRole('button', { name: 'Next page' }).isEnabled())
    throw Error('Jump to last page failed')
  await reader.getByRole('button', { name: 'Previous page' }).click()
  if ((await jump.inputValue()) !== '2') throw Error('Previous page failed')
  await reader.getByRole('button', { name: 'Zoom in' }).click()
  const zoom = reader.getByRole('combobox', { name: 'Score size' })
  if ((await zoom.inputValue()) !== '1.25') throw Error('PDF zoom failed')
  await reader.getByRole('button', { name: 'PDF tools' }).click()
  await reader.getByRole('button', { name: 'Fit width' }).click()
  if ((await zoom.inputValue()) !== '1') throw Error('PDF fit failed')
  for (const [width, height] of [
    [320, 480],
    [568, 260],
    [812, 375],
    [1440, 820],
  ]) {
    await page.setViewportSize({ width, height })
    const fits = await reader.evaluate((el) =>
      [el, ...el.querySelectorAll('.score-controls,.score-tools')].every(
        (n) => n.scrollWidth <= n.clientWidth + 1,
      ),
    )
    if (!fits) throw Error('PDF controls overflow at ' + width)
  }
  console.log('PDF toolbar passed')
  await page.evaluate(() => window.testNotation())
  const notation = page.locator('#notation')
  await notation.locator('[data-score-sheet]').waitFor()
  await notation.getByRole('button', { name: 'Zoom in' }).click()
  if ((await notation.getByLabel('Score size').inputValue()) !== '1.5') throw Error('Score zoom failed')
  await notation.getByRole('button', { name: 'Score tools' }).click()
  await notation.getByRole('button', { name: 'Score settings' }).waitFor()
  for (const [width, height] of [
    [320, 480],
    [568, 260],
    [812, 375],
  ]) {
    await page.setViewportSize({ width, height })
    const fits = await notation.evaluate(
      (el) =>
        [...el.querySelectorAll('.score-controls,.score-tools')].every(
          (n) => n.scrollWidth <= n.clientWidth + 1,
        ) && el.querySelector('[data-score-sheet]').clientHeight > 50,
    )
    if (!fits) throw Error('Notation overflow at ' + width)
  }
  console.log('Notation toolbar passed')
  await notation.getByRole('button', { name: 'Bookmark', exact: true }).click()
  const barNote = notation.getByRole('textbox', { name: 'Bar note' })
  await barNote.fill('Practise slowly')
  await page.evaluate(() => {
    window.failMark = true
  })
  await barNote.press('Enter')
  await notation.getByText('Could not save the bookmark. Try again.').waitFor()
  if ((await barNote.inputValue()) !== 'Practise slowly') throw Error('Bookmark draft lost')
  await page.evaluate(() => {
    window.failMark = false
  })
  await barNote.press('Enter')
  await notation.getByRole('button', { name: 'Edit bookmark' }).waitFor()
  await page.evaluate(() => window.enableEditing())
  const editFingers = notation.getByRole('button', { name: 'Edit fingers' })
  await editFingers.click()
  const editor = notation.getByRole('region', { name: 'Finger editor' })
  const finger = editor.getByRole('combobox').first()
  for (const [width, height] of [
    [320, 480],
    [568, 260],
    [812, 375],
  ]) {
    await page.setViewportSize({ width, height })
    if (
      (await editor.evaluate((el) => el.scrollWidth > el.clientWidth + 1)) ||
      (await notation.locator('[data-score-sheet]').evaluate((el) => el.clientHeight < 50))
    )
      throw Error('Fingering layout at ' + width)
  }
  await finger.selectOption('3')
  await notation.getByRole('button', { name: 'Score tools' }).click()
  await editor.waitFor({ state: 'hidden' })
  await editFingers.click()
  if ((await finger.inputValue()) !== '3') throw Error('Finger draft lost')
  await editor.getByRole('button', { name: 'Close finger editor' }).click()
  await editor.getByRole('button', { name: 'Keep editing' }).click()
  await editor.getByRole('button', { name: 'Save fingerings' }).click()
  await editor.getByText(/Saved a MIDI copy/).waitFor()
  if ((await page.evaluate(() => window.readFingering())) !== 3)
    throw Error('Fingering missing from saved copy')
  await finger.selectOption('4')
  await editor.getByRole('button', { name: 'Undo' }).click()
  if (await editor.getByRole('button', { name: 'Save fingerings' }).isEnabled())
    throw Error('Undo should restore the saved fingering')
  await editor.getByRole('button', { name: 'Close finger editor' }).click()
  await editor.waitFor({ state: 'hidden' })
  console.log('Score editing passed')
} finally {
  await browser.close()
}
