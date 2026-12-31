import { contextBridge, ipcRenderer, webUtils } from 'electron'

// ── zoom:changed needs more than one live listener at once — App.tsx (the
// hint toast) and SettingsPanel.tsx (the live Appearance readout) are both
// mounted simultaneously. removeAllListeners (the offX pattern every other
// push-event channel here uses) is only safe when a channel has at most one
// listener for the app's whole lifetime; with two, either side's cleanup
// effect re-running (e.g. on a hot-reload update to just one of them) wipes
// out the OTHER one's listener too. This map lets offZoomChanged remove
// only the one it was given. ────────────────────────────────────────────
const zoomListeners = new Map<(data: any) => void, (e: unknown, data: any) => void>()

// ── Native audio engine: main hands us one end of a MessageChannel; pass it
// to the page (a MessagePort can't cross contextBridge, window.postMessage can) ──
ipcRenderer.on('audio:port', (e) => { window.postMessage('praxiano-audio-port', '*', e.ports) })

contextBridge.exposeInMainWorld('electronAPI', {
  fullscreenLocked: process.platform === 'darwin',
  // Native audio engine (beta)
  connectNativeAudio:     () => ipcRenderer.invoke('audio:connect'),
  video: {
    available: () => ipcRenderer.invoke('video:available'),
    start: (width:number,fps:number,wav?:Uint8Array) => ipcRenderer.invoke('video:start',width,fps,wav),
    frame: (pixels:Uint8Array) => ipcRenderer.invoke('video:frame',pixels),
    finish: () => ipcRenderer.invoke('video:finish'),
    cancel: () => ipcRenderer.send('video:cancel'),
  },
  recognition: {
    available: () => ipcRenderer.invoke('recognition:available'),
    open: (mode: string, pages = '') => ipcRenderer.invoke('recognition:open', mode, pages),
    cancel: () => ipcRenderer.send('recognition:cancel'),
  },
  vst: {
    available: () => ipcRenderer.invoke('vst:available'),
    scan: () => ipcRenderer.invoke('vst:scan'),
    open: (id: string) => ipcRenderer.invoke('vst:open', id),
    command: (cmd: string | number[]) => ipcRenderer.send('vst:command', cmd),
    onLatency: (fn:(id:string,us:number)=>void)=>{
      const listener=(_event:unknown,id:string,us:number)=>fn(id,us)
      ipcRenderer.on('vst:latency',listener)
      return ()=>{ipcRenderer.removeListener('vst:latency',listener)}
    },
    onExit: (fn: (id: string) => void) => {
      const listener = (_event: unknown, id: string) => fn(id)
      ipcRenderer.on('vst:exit', listener)
      return () => { ipcRenderer.removeListener('vst:exit', listener) }
    },
  },
  nativeSoundfontPaths:   (extraId: string | null) => ipcRenderer.invoke('audio:soundfontPaths', extraId),
  onNativeAudioHostExit:  (fn: (code: number) => void) => { ipcRenderer.removeAllListeners('audio:host-exit'); ipcRenderer.on('audio:host-exit', (_e, code) => fn(code)) },
  // Existing
  openMidiFile:       () => ipcRenderer.invoke('dialog:openMidi'),
  windowMinimize:     () => ipcRenderer.invoke('window:minimize'),
  windowMaximize:     () => ipcRenderer.invoke('window:maximize'),
  windowClose:        () => ipcRenderer.invoke('window:close'),
  // Prefs
  getPrefs:           (keys?: string[]) => ipcRenderer.invoke('prefs:get', keys),
  setPrefs:           (data: any) => ipcRenderer.invoke('prefs:set', data),
  importClientPrefs:  (prefs: Record<string, unknown>) => ipcRenderer.invoke('prefs:client', prefs),
  setLanguage:        (code: string) => ipcRenderer.invoke('language:set', code),
  i18nBoot:           () => ipcRenderer.sendSync('i18n:boot'),
  i18nRefresh:        (force?: boolean) => ipcRenderer.invoke('i18n:refresh', force),
  i18nDownload:       (code: string) => ipcRenderer.invoke('i18n:download', code),
  i18nRememberReady:  (codes: string[]) => ipcRenderer.invoke('i18n:remember-ready', codes),
  i18nDev:            (overrides: unknown) => ipcRenderer.invoke('i18n:dev', overrides),
  // Library
  openFolder:         () => ipcRenderer.invoke('dialog:openFolder'),
  scanMidiFolder:     (path: string) => ipcRenderer.invoke('fs:scanMidiFolder', path),
  originalOf:         (path: string) => ipcRenderer.invoke('library:originalOf', path),
  findMovedSongs:     (wanted: string[], library: string[], dryRun?: boolean) => ipcRenderer.invoke('library:findMoved', wanted, library, dryRun),
  versionsOf:         (path: string) => ipcRenderer.invoke('library:versionsOf', path),
  removeVersion:      (path: string) => ipcRenderer.invoke('library:removeVersion', path),
  getDemoFolder:      () => ipcRenderer.invoke('app:getDemoFolder'),
  readLicenses:       () => ipcRenderer.invoke('app:readLicenses'),
  loadMidiFromPath:   (path: string) => ipcRenderer.invoke('fs:loadMidiFromPath', path),
  saveExport: async (songPath: string, libraryFolder: string | null, fileName: string, bytes: Uint8Array) => {
    const path = await ipcRenderer.invoke('export:save', songPath, libraryFolder, fileName, bytes)
    if (/\.(mid|midi|kar)$/i.test(fileName)) window.dispatchEvent(new CustomEvent('praxiano-midi-saved', { detail: path }))
    return path
  },
  statFiles:          (paths: string[]) => ipcRenderer.invoke('fs:statFiles', paths),
  checkLyrics:        (paths: string[]) => ipcRenderer.invoke('lyrics:check', paths),
  // MIDI Editor
  saveFileDialog:     (opts: any) => ipcRenderer.invoke('dialog:saveFile', opts),
  saveMidiEditor:     (payload: any) => ipcRenderer.invoke('editor:save', payload),
  saveMixerChannels:  (payload: any) => ipcRenderer.invoke('mixer:save', payload),
  openExternal:       (url: string) => ipcRenderer.invoke('shell:openExternal', url),
  openFolderInExplorer: (folderPath: string) => ipcRenderer.invoke('shell:openFolder', folderPath),
  showItemInFolder:   (filePath: string) => ipcRenderer.invoke('shell:showItemInFolder', filePath),
  listLibraryFolders: (libraryFolder: string) => ipcRenderer.invoke('fs:listLibraryFolders', libraryFolder),
  createLibraryFolder: (libraryFolder: string, name: string) => ipcRenderer.invoke('fs:createLibraryFolder', libraryFolder, name),
  renameLibraryFolder: (libraryFolder: string, oldName: string, newName: string) => ipcRenderer.invoke('fs:renameLibraryFolder', libraryFolder, oldName, newName),
  deleteLibraryFolder: (libraryFolder: string, name: string) => ipcRenderer.invoke('fs:deleteLibraryFolder', libraryFolder, name),
  renameLibraryFile: (filePath: string, newName: string) => ipcRenderer.invoke('fs:renameLibraryFile', filePath, newName),
  getFileLog:  (filePath: string) => ipcRenderer.invoke('fileinfo:getLog', filePath),
  courseYear: (year:number,rules:unknown)=>ipcRenderer.invoke('practice:courseYear',year,rules),
  catalogue: (req:unknown)=>ipcRenderer.invoke('practice:catalogue',req),
  practiceDashboard: (page?:number) => ipcRenderer.invoke('practice:dashboard',page),
  saveTrainingAttempt: (attempt: unknown) => ipcRenderer.invoke('practice:training', attempt),
  sheetState: (path:string)=>ipcRenderer.invoke('sheet:state',path),
  saveSheet: (path:string,data:unknown)=>ipcRenderer.invoke('sheet:save',path,data),
  sheetBytes: (path:string,link?:string)=>ipcRenderer.invoke('sheet:bytes',path,link),
  sheetPrintPage:(id:string,index:number,bytes:Uint8Array)=>ipcRenderer.invoke("sheet:print-page",id,index,bytes),
  sheetPrintFinish:(id:string,count:number)=>ipcRenderer.invoke("sheet:print-finish",id,count),
  importSheet: (bytes:Uint8Array)=>ipcRenderer.invoke('sheet:import',bytes),
  lessonCheckpoints: (path?: string) => ipcRenderer.invoke('practice:checkpoints', path),
  saveLessonCheckpoint: (path: string, data: unknown) => ipcRenderer.invoke('practice:checkpoint', path, data),
  syncLocal: (action:string,input?:unknown)=>ipcRenderer.invoke('sync:local',action,input),
  practiceLoad: (song: string) => ipcRenderer.invoke('practice:load', song),
  practiceSave: (song: string, data: unknown, checkpoint?: unknown) => ipcRenderer.invoke('practice:save', song, data, checkpoint),
  practiceForget: (song: string) => ipcRenderer.invoke('practice:forget', song),
  practiceSaveCsv: (name: string, text: string) => ipcRenderer.invoke('practice:saveCsv', name, text),
  logFileEvent: (filePath: string, type: string, summary: string) => ipcRenderer.invoke('fileinfo:logEvent', filePath, type, summary),
  listFileVersions: (filePath: string) => ipcRenderer.invoke('fileinfo:listVersions', filePath),
  moveLibraryFiles: (filePaths: string[], libraryFolder: string, destFolderName: string | null) => ipcRenderer.invoke('fs:moveLibraryFiles', filePaths, libraryFolder, destFolderName),
  transcriptGenerate: (midiPath: string, noteNaming: string, accidentals: string) => ipcRenderer.invoke('transcript:generate', midiPath, noteNaming, accidentals),
  // Note Editor
  saveNoteEditor:      (payload: any) => ipcRenderer.invoke('noteEditor:save', payload),
  saveTempoKey:        (payload: any) => ipcRenderer.invoke('tempoKey:save', payload),
  showMessageBox:      (opts: any)    => ipcRenderer.invoke('dialog:messageBox', opts),
  confirmClose:        ()             => ipcRenderer.invoke('app:confirm-close'),
  setFullScreen:       (value: boolean) => ipcRenderer.invoke('window:setFullScreen', value),
  // answers main at once ("heard"), so a close is never mistaken for a stuck page
  // while an unsaved-changes question is open (electron/main.ts, CLOSE_ANSWER_MS)
  onSaveBeforeClose:   (fn: () => void) => ipcRenderer.on('app:save-before-close', () => { ipcRenderer.send('app:close-heard'); fn() }),
  offSaveBeforeClose:  ()             => ipcRenderer.removeAllListeners('app:save-before-close'),
  // Drag-and-drop file import
  getPathForFile:     (file: File) => webUtils.getPathForFile(file),
  // Open with Praxiano: a song double-clicked in the system
  takeOpenWithFile:   () => ipcRenderer.invoke('openWith:take'),
  onOpenWithFile:     (fn: (filePath: string) => void) => { ipcRenderer.removeAllListeners('app:open-file'); ipcRenderer.on('app:open-file', (_e, filePath) => fn(filePath)) },
  simulateOpenWith:   () => ipcRenderer.invoke('openWith:simulate'),
  setHandModel:       (on: boolean) => ipcRenderer.invoke('hands:model', on),
  handReadsLoad:      () => ipcRenderer.invoke('handReads:load'),
  handReadsAdd:       (readings: [string, string][], done: string[]) => ipcRenderer.invoke('handReads:add', readings, done),
  handReadsForget:    () => ipcRenderer.invoke('handReads:forget'),
  resetSettings:      (opts: { keyboards: boolean }) => ipcRenderer.invoke('reset:settings', opts),
  resetLibrary:       (parts: string[]) => ipcRenderer.invoke('reset:library', parts),
  devFreshWindow:     () => ipcRenderer.invoke('dev:freshWindow'),
  devIsFreshWindow:   () => ipcRenderer.invoke('dev:isFreshWindow'),
  saveHandShare:      (name: string, bytes: Uint8Array) => ipcRenderer.invoke('hands:saveShare', name, bytes),
  copyMidiToLibrary:  (sourcePath: string, libraryFolder: string) => ipcRenderer.invoke('fs:copyMidiToLibrary', sourcePath, libraryFolder),
  // Foreign format import cache
  getCachedImport:    (sourcePath: string, cachePath: string) => ipcRenderer.invoke('fs:getCachedImport', sourcePath, cachePath),
  writeCachedImport:  (destPath: string, base64: string) => ipcRenderer.invoke('fs:writeCachedImport', destPath, base64),
  // Downloadable extra soundfonts
  listSoundfonts:     () => ipcRenderer.invoke('soundfont:list'),
  downloadSoundfont:  (id: string) => ipcRenderer.invoke('soundfont:download', id),
  deleteSoundfont:    (id: string) => ipcRenderer.invoke('soundfont:delete', id),
  readSoundfont:      (id: string) => ipcRenderer.invoke('soundfont:read', id),
  importSoundfont:    () => ipcRenderer.invoke('soundfont:import'),
  onSoundfontProgress: (fn: (data: { id: string; progress: number }) => void) => ipcRenderer.on('soundfont:progress', (_e, data) => fn(data)),
  offSoundfontProgress: () => ipcRenderer.removeAllListeners('soundfont:progress'),
  // Auto-update (GitHub Releases)
  getUpdateInfo:      () => ipcRenderer.invoke('update:info'),
  checkForUpdates:    () => ipcRenderer.invoke('update:check'),
  getNewVersion:      () => ipcRenderer.invoke('update:new-version'),
  installUpdate:       () => ipcRenderer.invoke('update:install'),
  onUpdateStatus:      (fn: (data: any) => void) => ipcRenderer.on('update:status', (_e, data) => fn(data)),
  offUpdateStatus:     () => ipcRenderer.removeAllListeners('update:status'),
  // Microsoft Store review
  isStoreReviewAvailable: () => ipcRenderer.invoke('review:available'),
  requestReview:      () => ipcRenderer.invoke('review:request'),
  // App zoom (Ctrl +/−/0)
  getZoom:             () => ipcRenderer.invoke('zoom:get'),
  setZoom:             (percent: number) => ipcRenderer.invoke('zoom:set', percent),
  setFitToWindow:      (on: boolean) => ipcRenderer.invoke('zoom:fit', on),
  onZoomChanged:       (fn: (data: { percent: number; capped: boolean }) => void) => {
    const wrapped = (_e: unknown, data: any) => fn(data)
    zoomListeners.set(fn, wrapped)
    ipcRenderer.on('zoom:changed', wrapped)
  },
  offZoomChanged:      (fn: (data: { percent: number; capped: boolean }) => void) => {
    const wrapped = zoomListeners.get(fn)
    if (wrapped) { ipcRenderer.off('zoom:changed', wrapped); zoomListeners.delete(fn) }
  },
})
