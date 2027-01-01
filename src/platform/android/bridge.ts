import { readManifest, manifestEntry, planImports, revision, type ChooseImport, type Planned, type Policy } from '../../practice/songImport'
import { checkedSheet, maxSheetBytes, siblingPdf } from '../../practice/sheets'
import { prefKeys } from '../../practice/librarySql'
import { clientPref, setClientPref } from '../../utils/clientPrefs'
import { androidStorage as practice } from './storage'
import { base64ToBytes, bytesToBase64, detectForeignFormat } from '../../utils/foreignFormatImport'
import { syncAndroidBars, withAndroidSystemBars, useAndroidWindow } from './window'
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { App as AndroidApp } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Directory, Filesystem } from '@capacitor/filesystem'
import type { LibraryFile, MidiFileResult } from '../../types'
import { basename, dirname, extname, join } from './path'

type AndroidImportResult = { manifest?: string; paths: string[]; imported: number; existing: number; failed: number; skipped: number }

export async function importAndroidLibrary(folder: boolean, choose: ChooseImport) {
  const report = await withAndroidSystemBars(() => folder ? files.importFolder() : files.importFiles({ multiple: true }))
  const saved = await collectImports(report.paths, false, false, choose, report.manifest)
  return { ...report, moves: saved.moves, skipped: report.skipped + saved.skipped, paths: saved.paths, existing: saved.existing, imported: saved.paths.length - saved.existing, failed: report.failed + saved.failed }
}

const library = '/Library'
const midiExtension = /\.(mid|midi|kar)$/i
const files = registerPlugin<{
  printPages(options:{id:string;count:number}):Promise<void>
  takePending(): Promise<{ paths: string[] }>
  importFiles(options?: { multiple: boolean }): Promise<AndroidImportResult>
  importFolder(): Promise<AndroidImportResult>
  addListener(event: 'fileOpened', listener: () => void): Promise<PluginListenerHandle>
}>('PraxianoFiles')

function fileOptions(path: string) {
  if (!path.startsWith(library + '/') && path !== library) throw new Error('Invalid library path')
  if (path.split('/').some(part => part === '..' || part === '.') || path.includes('\\')) throw new Error('Invalid library path')
  return { path: path.slice(1), directory: Directory.Data }
}
function childPath(parent: string, name: string) {
  if (!name.trim() || /[\\/]/.test(name) || name === '.' || name === '..') throw new Error('Invalid file name')
  return join(parent, name)
}
// Native document pickers stage copies in app-private storage. Never remove
// the selected document. Verify the database copy before retiring a staged file.
let imports = Promise.resolve()
const recovered = new Map<string, string>()
const ios = Capacitor.getPlatform() === 'ios'
function stagingOptions(path: string, legacy: boolean) {
  const options = fileOptions(path)
  if (ios && !legacy) options.path = 'MidiInbox' + path.slice(library.length)
  return options
}
function collectImports(paths: string[], recovering = false, legacy = false, choose?: ChooseImport, manifest?: string) {
  const result = imports.then(async () => {
    const saved = { paths: [] as string[], existing: 0, failed: 0, skipped: 0, moves: [] as {oldPath:string; newPath:string}[] }
    const plans = new Map<string, Planned>()
    let policy: Policy = 'both'
    if (choose && paths.length) {
      const lessons = readManifest(manifest)
      const candidates = []
      for (const path of paths) {
        const { data } = await Filesystem.readFile(stagingOptions(path, false))
        if (typeof data !== 'string') throw Error('Invalid staged file')
        const hash = await crypto.subtle.digest('SHA-256', base64ToBytes(data))
        const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('')
        const lesson = manifestEntry(lessons.get(path.split('/').slice(3).join('/')), digest)
        candidates.push({ path, digest, lesson })
      }
      const result = planImports(candidates, await practice.importInventory())
      for (const plan of result.plans) plans.set(plan.source ?? plan.path, plan)
      policy = await choose(result.summary)
    }
    for (const path of paths) {
      try {
        const options = stagingOptions(path, legacy)
        if (recovered.has(path) && !await Filesystem.stat(options).catch(() => null)) {
          saved.paths.push(recovered.get(path)!)
          recovered.delete(path)
          saved.existing++
          continue
        }
        const plan = plans.get(path)
        const target = plan?.path ?? path
        const previous = plan?.match
        if (policy === 'cancel' || (policy === 'skip' && previous)) {
          await Filesystem.deleteFile(options)
          saved.skipped++
          continue
        }
        if (plan && previous?.from === target && previous.digest === plan.digest &&
            (await practice.songInfo(target))?.digest === plan.digest) {
          if (plan.lesson && JSON.stringify(previous.lesson) !== JSON.stringify(plan.lesson))
            await practice.sync('lesson', { path: target, digest: plan.digest, lesson: revision(plan) })
          saved.paths.push(target)
          saved.existing++
          await Filesystem.deleteFile(options).catch(console.error)
          continue
        }
        const info = await Filesystem.stat(options)
        const { data } = await Filesystem.readFile(options)
        if (typeof data !== 'string') throw Error('Invalid staged file')
        const update = plan && (!previous || policy === 'update')
          ? { previous, lesson: revision(plan), digest: plan.digest } : undefined
        const entry = await practice.importSong(target, data, info.mtime, update)
        if (update && previous && previous.from !== target) saved.moves.push({ oldPath: previous.from, newPath: target })
        if (await practice.readSong(entry.path) !== data) throw Error('MIDI verification failed')
        if (recovering && !legacy && entry.path !== path) recovered.set(path, entry.path)
        saved.paths.push(entry.path)
        if (entry.existing) saved.existing++
        if (!legacy) await Filesystem.deleteFile(options).catch(console.error)
      } catch (error) {
        if (await practice.songInfo(path) && !await Filesystem.stat(stagingOptions(path, legacy)).catch(() => null)) {
          saved.paths.push(path)
          saved.existing++
        } else {
          saved.failed++
          console.error('[Praxiano] Import will retry on startup', error)
        }
      }
    }
    return saved
  })
  imports = result.then(() => {}, () => {})
  return result
}
async function recoverImports(legacy = false) {
  let failed = 0
  const directories = [library]
  for (const parent of directories) {
    const entries = await Filesystem.readdir(stagingOptions(parent, legacy))
    const staged: string[] = []
    for (const entry of entries.files) {
      const path = childPath(parent, entry.name)
      if (entry.type === 'directory') directories.push(path)
      else if (midiExtension.test(entry.name) || detectForeignFormat(entry.name)) staged.push(path)
    }
    if (staged.length) failed += (await collectImports(staged, true, legacy)).failed
  }
  return failed
}
async function scan(path: string): Promise<LibraryFile[]> {
  fileOptions(path)
  return (await practice.songs()).filter(s => s.path.startsWith(path + '/')).sort((a,b) => a.name.localeCompare(b.name))
}
async function load(path: string): Promise<MidiFileResult | null> {
  fileOptions(path)
  const base64 = await practice.readSong(path)
  return base64 ? { fileName: basename(path), filePath: path, base64 } : null
}
function statFiles(paths: string[]) {
  for (const path of paths) fileOptions(path)
  return practice.songStats(paths)
}

async function exists(path: string) {
  try { await Filesystem.stat(fileOptions(path)); return true }
  catch { return false }
}
async function move(path: string, target: string) {
  if (path === target) return
  fileOptions(path)
  fileOptions(target)
  if (await exists(target) || await practice.songInfo(target)) throw new Error('That name is already in use')
  await practice.move(path, target)
}
async function copy(path: string, folder: string) {
  if (dirname(path) === folder) return path
  const result = await load(path)
  if (!result) throw new Error('Could not read the MIDI file')
  const target = childPath(folder, basename(path))
  fileOptions(target)
  return (await practice.importSong(target, result.base64)).path
}

const unsupported = async (): Promise<never> => { throw new Error('This action is unavailable on Android') }
const noop = () => {}
const defaultPrefs = { libraryFolder: library, audioEngine: 'samples', samplesIntroduced: true, portableKeyboards: true }

export async function installAndroidBridge() {
  useAndroidWindow.setState({ orientation: clientPref('androidOrientation') === 'landscape' ? 'landscape' : 'system' })
  if (!(await exists(library))) await Filesystem.mkdir({ ...fileOptions(library), recursive: true })
  if (ios) {
    // Documents/Library may include user-owned originals. Read it once and
    // keep it intact. Only copies in the dedicated inbox are disposable.
    await Filesystem.mkdir({ ...stagingOptions(library, false), recursive: true }).catch(() => {})
    if (!await practice.legacySongsImported() && !await recoverImports(true)) await practice.markLegacySongsImported()
  }
  await recoverImports()
  let openListener: ((path: string) => void) | undefined
  let initialIntentRead = false
  let incoming = Promise.resolve()
  async function collectPending(): Promise<string | null> {
    const { paths } = await collectImports((await files.takePending()).paths)
    if (paths.length) window.dispatchEvent(new Event('praxiano-library-changed'))
    return paths.at(-1) ?? null
  }
  await files.addListener('fileOpened', () => {
    if (!initialIntentRead) return
    incoming = incoming.then(async () => {
      const path = await collectPending()
      if (path) openListener?.(path)
    }).catch(console.error)
  })
  let updateCloseListener: (() => void) | undefined
  await AndroidApp.addListener('appStateChange', ({ isActive }) => {
    if (!isActive) {
      window.dispatchEvent(new Event('praxiano-background'))
      updateCloseListener?.()
    }
  })
  const vault=registerPlugin<{wifi():Promise<{connected:boolean}>;credential(input:{value?:string;clear?:boolean}):Promise<{value?:string}>}>('PraxianoPracticeDb')
  window.electronAPI = {
    fullscreenLocked: !ios,
    async syncLocal(action,input){
      if(action==='wifi')return ios?(navigator as any).connection?.type==='wifi':(await vault.wifi()).connected
      if(action==='credential') return (await vault.credential({value:input})).value
      if(action==='disconnect')await vault.credential({clear:true})
      if(action==='restoreFile'){
        const path=library+'/'+input.path
        fileOptions(path)
        return practice.importSong(path,input.bytes,undefined,{lesson:input.lesson})
      }
      if(action==='archive'){
        const path='Praxiano-'+Date.now()+'.zip'
        const result=await Filesystem.writeFile({path,directory:Directory.Documents,data:bytesToBase64(input)})
        return result.uri
      }
      if(action==='read')return practice.readSong(input.path)
      if(action==='import'||action==='rename'){
        const path=library+'/'+(action==='import'?input.path:input.to)
        fileOptions(path)
        if(action==='import')return practice.importSong(path,input.bytes,undefined,{previous:input.previous,lesson:input.lesson})
        return move(input.path,path)
      }
      const result=await practice.sync(action,input)
      if(action==='inventory')return result.map((r:any)=>({...r,absolute:r.path,path:r.path.slice(library.length+1)}))
      return result
    },
    async openMidiFile() {
      const result = await collectImports((await withAndroidSystemBars(() => files.importFiles())).paths)
      if (result.failed) throw Error('Could not store the song in the library')
      if (result.paths.length) window.dispatchEvent(new Event('praxiano-library-changed'))
      return result.paths[0] ? load(result.paths[0]) : null
    },
    async getPrefs(keys) {
      const selected = prefKeys(keys)
      const prefs = { ...defaultPrefs, ...await practice.prefs(selected), libraryFolder: library }
      return selected ? Object.fromEntries(selected.filter(key => Object.hasOwn(prefs, key))
        .map(key => [key, (prefs as Record<string, unknown>)[key]])) : prefs
    },
    async setPrefs(values) { await practice.savePrefs(values) },
    async openFolder() { return library },
    scanMidiFolder: scan,
    async getDemoFolder() { return null },
    async readLicenses() {
      const [praxiano, thirdParty] = await Promise.all(['LICENSE.md', 'THIRD_PARTY_LICENSES.md'].map(async name => (await fetch('./' + name)).text()))
      return { praxiano, thirdParty }
    },
    loadMidiFromPath: load,
    statFiles,
    async checkLyrics(paths) {
      const { fileHasLyrics } = await import('../../utils/lyricsCheck')
      const results: { path: string; size: number; mtime: number; lyrics: boolean }[] = []
      const stats = await statFiles(paths.slice(0, 50).filter(path => midiExtension.test(path)))
      for (const info of stats) {
        const { path } = info
        if (info.size > 5_000_000) { results.push({ ...info, lyrics: false }); continue }
        const file = await load(path)
        if (!file) continue
        const bytes = base64ToBytes(file.base64)
        results.push({ ...info, size: bytes.length, lyrics: fileHasLyrics(bytes) })
      }
      return results
    },
    async originalOf() { return null },
    async findMovedSongs() { return [] },
    async versionsOf() { return { original: null, versions: [] } },
    async listFileVersions() { return [] },
    async removeVersion() { return { ok: false, message: 'Version management is unavailable on Android' } },
    async listLibraryFolders(path) {
      const { files: entries } = await Filesystem.readdir(fileOptions(path))
      return entries.filter(entry => entry.type === 'directory').map(entry => entry.name)
    },
    async createLibraryFolder(path, name) {
      await Filesystem.mkdir(fileOptions(childPath(path, name)))
      return name
    },
    async renameLibraryFolder() { return { ok: false, reason: 'Folder renaming is unavailable on Android' } },
    async deleteLibraryFolder(path, name) {
      try {
        const folder = childPath(path, name)
        if ((await scan(folder)).length) throw Error('Folder is not empty')
        await Filesystem.rmdir(fileOptions(folder)); return { ok: true }
      }
      catch { return { ok: false, reason: 'The folder must be empty' } }
    },
    async renameLibraryFile(path, name) {
      try {
        const target = childPath(dirname(path), midiExtension.test(name)||detectForeignFormat(name) ? name : name + extname(path))
        await move(path, target)
        return { ok: true, newPath: target }
      } catch (error) { return { ok: false, reason: String(error) } }
    },
    async moveLibraryFiles(paths, root, folder) {
      const parent = folder ? childPath(root, folder) : root
      const changed = []
      for (const oldPath of paths) {
        const newPath = childPath(parent, basename(oldPath))
        await move(oldPath, newPath)
        changed.push({ oldPath, newPath })
      }
      return changed
    },
    copyMidiToLibrary: copy,
    async getFileLog(path) { fileOptions(path); return practice.fileLog(path) },
    async logFileEvent(path, type, summary) {
      fileOptions(path)
      await practice.appendFileLog(path, { type, summary, timestamp: Date.now() })
    },
    courseYear(year,rules){return practice.courseYear(year,rules)},
    catalogue(req){return practice.catalogue(req)},
    practiceDashboard(page) { return practice.dashboard(page) },
    saveTrainingAttempt(attempt) { return practice.training(attempt) },
    sheetState(path) { fileOptions(path);return practice.sheet(path) },
    saveSheet(path,data) { fileOptions(path);return practice.saveSheet(path,checkedSheet(data)) },
    async sheetPrintPage(id,index,bytes){
      if(!/^[0-9a-f-]{36}$/.test(id)||!Number.isSafeInteger(index)||index<0)throw Error("Invalid print job")
      await Filesystem.writeFile({directory:Directory.Cache,path:"print-"+id+"/"+index+".jpg",data:bytesToBase64(bytes),recursive:true})
    },
    async sheetPrintFinish(id,count){
      if(!/^[0-9a-f-]{36}$/.test(id))throw Error("Invalid print job")
      if(count)await files.printPages({id,count})
      else await Filesystem.rmdir({directory:Directory.Cache,path:"print-"+id,recursive:true})
    },
    async importSheet(bytes) {
      if (bytes.length>maxSheetBytes||new TextDecoder().decode(bytes.subarray(0,5))!=='%PDF-') throw Error('Invalid PDF')
      const id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes))),v=>v.toString(16).padStart(2,'0')).join('')
      await Filesystem.writeFile({directory:Directory.Data,path:'SheetMusic/'+id+'.pdf',recursive:true,data:bytesToBase64(bytes)})
      return id
    },
    async sheetBytes(path,link) {
      fileOptions(path)
      if (link && !/^[a-f0-9]{64}$/.test(link)) throw Error('Invalid document')
      let options={directory:Directory.Data,path:'SheetMusic/'+link+'.pdf'}
      if (!link) {
        const folder=dirname(path)
        if (!await exists(folder)) return null
        const entries=await Filesystem.readdir(fileOptions(folder))
        const match=siblingPdf(path,entries.files.filter(f=>f.type==='file').map(f=>f.name))
        if (!match) return null
        options=fileOptions(childPath(folder,match))
      }
      if ((await Filesystem.stat(options)).size>maxSheetBytes) throw Error('Invalid PDF size')
      const {data}=await Filesystem.readFile(options)
      return typeof data==='string'?base64ToBytes(data):new Uint8Array(await data.arrayBuffer())
    },
    lessonCheckpoints(path) { return practice.checkpoints(path) },
    saveLessonCheckpoint(path, progress) { fileOptions(path); return practice.checkpoint(path, progress) },
    async practiceLoad(song) { fileOptions(song); return practice.load(song) },
    async practiceSave(song, data, checkpoint) { fileOptions(song); await practice.save(song, data, checkpoint); return true },
    async practiceForget(song) { fileOptions(song); await practice.forget(song) },
    practiceSaveCsv: unsupported,
    async handReadsLoad() { return practice.handCache() },
    async handReadsAdd(readings, done) { await practice.saveHandCache({ readings, done }) },
    async handReadsForget() { await practice.clearHandCache() },
    setHandModel: async () => {},
    async takeOpenWithFile() {
      initialIntentRead = true
      return collectPending()
    },
    onOpenWithFile(listener) { openListener = listener },
    async simulateOpenWith() {
      const file = await window.electronAPI.openMidiFile()
      if (file?.filePath) openListener?.(file.filePath)
    },
    getPathForFile: () => '',
    async setLanguage(code) { await practice.savePrefs({ language: code }) },
    i18nBoot: () => ({ locale: navigator.language, texts: 0, seenReady: [], downloaded: {}, stats: null, fetchedAt: null, remote: null }),
    async i18nRefresh() { return { stats: null, remote: null, fetchedAt: null, offline: true } },
    async i18nDownload() { return 'failed' },
    i18nRememberReady: unsupported, i18nDev: unsupported,
    async setFullScreen() {
      await syncAndroidBars()
    },
    onSaveBeforeClose(listener) { updateCloseListener = listener },
    offSaveBeforeClose() { updateCloseListener = undefined },
    confirmClose: async () => {},
    async openExternal(url) {
      if (new URL(url).protocol !== 'https:') throw new Error('Only HTTPS links can be opened')
      await Browser.open({ url })
    },
    async showMessageBox(options) {
      const accepted = window.confirm([options.message, options.detail].filter(Boolean).join('\n\n'))
      return { response: accepted ? options.defaultId ?? 0 : options.cancelId ?? options.buttons.length - 1 }
    },
    async getZoom() { return { percent: 100, steps: [100], max: 100 } },
    async setZoom() { return null },
    onZoomChanged: noop, offZoomChanged: noop,
    async getUpdateInfo() { return { mode: 'manual', downloadUrl: 'https://github.com/MJCopper/Praxiano/releases' } },
    async getNewVersion() { return null },
    checkForUpdates: unsupported, installUpdate: unsupported, onUpdateStatus: noop, offUpdateStatus: noop,
    async isStoreReviewAvailable() { return false },
    requestReview: unsupported,
    async listSoundfonts() { return [] },
    async readSoundfont() { return null },
    downloadSoundfont: unsupported, deleteSoundfont: unsupported, importSoundfont: unsupported,
    onSoundfontProgress: noop, offSoundfontProgress: noop,
    async connectNativeAudio() { return { ok: false, reason: 'Android uses the Samples engine' } },
    async nativeSoundfontPaths() { return [] },
    onNativeAudioHostExit: noop,
    windowMinimize: unsupported, windowMaximize: unsupported, windowClose: unsupported,
    saveFileDialog: unsupported, async saveExport(_song, _folder, name, bytes) {
      if (!/^Lesson-\d+ - (Simple|Easy|Medium|Hard)\.mid$/.test(name)&&!/^(Recording|Transcription|Arrangement|Fingering)-\d+\.mid$/.test(name)) throw new Error('Unsupported export')
      const target = childPath(library + '/Recordings', name.startsWith('Lesson-')?name:name.replace('.mid', '-' + crypto.randomUUID() + '.mid'))
      const saved = await practice.importSong(target, bytesToBase64(bytes))
      window.dispatchEvent(new Event('praxiano-library-changed'))
      return saved.path
    }, saveMidiEditor: unsupported, saveMixerChannels: unsupported,
    saveTempoKey: unsupported, saveNoteEditor: unsupported, transcriptGenerate: unsupported, saveHandShare: unsupported,
    showItemInFolder: unsupported, openFolderInExplorer: unsupported,
    resetSettings: unsupported, resetLibrary: unsupported, devFreshWindow: unsupported,
    async devIsFreshWindow() { return false },
    async getCachedImport() { return null },
    writeCachedImport: unsupported,
  }
}

export async function deleteAndroidSong(path: string) {
  fileOptions(path)
  await practice.deleteSong(path)
}

export function updateAndroidLastSong(oldPath: string, newPath?: string) {
  if (clientPref('androidLastSong') === oldPath) {
    void setClientPref('androidLastSong', newPath).catch(console.error)
  }
}
