import { summaryText, type ChooseImport } from '../src/practice/songImport'
import "./sheetPrint"
import { checkedSheet, maxSheetBytes, siblingPdf } from '../src/practice/sheets'
import {pathToFileURL} from 'node:url'
import { relative, isAbsolute } from 'node:path'
import { realpath } from 'node:fs/promises'
import { installOfflineVideo } from './offlineVideo'
import { installRecognition } from './recognition'
import { installVstHost } from './vstHost'
import { clientPrefKeys, clientPrefsFrom } from '../src/utils/clientPrefs'
import { libraryPrefsFrom, startupPrefsFrom, prefKeys, type LegacyLibrary, type FileEvent as FileLogEvent } from '../src/practice/librarySql'
import { freshLaunch, dataHome } from './freshLaunch'
import { safeStorage, app, BrowserWindow, ipcMain, dialog, shell, Menu, utilityProcess, MessageChannelMain, type UtilityProcess } from 'electron'
import { autoUpdater } from 'electron-updater'
import { join, basename, dirname, extname, resolve } from 'path'
import { execFile, spawn } from 'child_process'
import { tmpdir } from 'os'
import { createHash } from 'crypto'
import { readFileSync, existsSync, readdirSync, createWriteStream, statSync } from 'fs'
import { readPrefsFile } from './prefsFile'
import { mkdir, access, copyFile, readdir, rmdir, writeFile, readFile, stat, lstat, rm, cp } from 'fs/promises'
import { resetSettings, SONG_KEYS, libraryParts, PART_FILES } from '../src/utils/resetPrefs'
import { Midi } from '@tonejs/midi'
import { Chord, Note } from 'tonal'
import PDFDocument from 'pdfkit'
import { assignHands, assignHandsByTrack, findStavePairs } from '../src/utils/handAssignment'
import { dropUnisons } from '../src/utils/mergeNotes'
import { joinChopped } from '../src/utils/choppedNotes'
import { setHandModelOn } from '../src/utils/handModelReader'
import { addReadings, allReadings, forgetReadings, type StoredReadings } from '../src/utils/handReadCache'
import { buildHandExportHint, withHandSuffix, nameHandFromSuffix, parseHandMapMeta, handsToRestore, RESTORED_CONFIDENCE, setHandsUnchecked } from '../src/utils/handMetadata'
import { getGMGroup } from '../src/utils/gmInstruments'
import { exportsDir, nextFreeName, safeExportBaseName } from './exportName'
import { arrangedIn, originalCandidates, originalPlaces } from '../src/practice/arrangedMark'
import { midiBytes, readMidi } from '../src/utils/midiBytes'
import { fileFromArgs } from './openWith'
import { practiceDatabase } from './practiceDatabase'
import { fileHasLyrics } from '../src/utils/lyricsCheck'
import { KEYBOARD_GROUPS } from '../src/utils/keyboardGroups'
import { nextPraxianoVersion, stripPraxianoSuffix, isPraxianoVersionBase } from '../src/utils/praxianoVersioning'
import { downloadEnding, newerRelease } from '../src/utils/newRelease'
import type { Hand } from '../src/types'
import { t, applyLanguage, chooseStartup, defaultChoice } from '../src/utils/i18n'
import { bootState, readLegacyTranslations, refresh, download, rememberReady, hasDevOverrides, devDownloadDeps, mayRemember, type DevOverrides } from './translations'
import bundledTranslations from '../src/i18n/translations.json'
import type { Snapshot } from '../src/i18n/readiness'

// ── Electron defaults app.getName() to package.json's "name" ("praxiano"),
// not "productName" ("Praxiano") — that name feeds app.getPath('userData'),
// so without this every userData path (prefs, Demo/, soundfonts/, file
// log) lands in a lowercase %APPDATA%\praxiano\ folder. Must run before any
// app.getPath('userData') call anywhere in this file. ──────────────────────
app.setName('Praxiano')

// ── Module-level window reference — needed by the close handler and IPC send ──────
let mainWin: BrowserWindow | null = null

// ── File windows belong to Praxiano's window: a sheet on macOS, modal everywhere.
// Without a parent they float free, and Praxiano stays clickable behind them. ────
const openDialog = (options: Electron.OpenDialogOptions) =>
  mainWin ? dialog.showOpenDialog(mainWin, options) : dialog.showOpenDialog(options)
const saveDialog = (options: Electron.SaveDialogOptions) =>
  mainWin ? dialog.showSaveDialog(mainWin, options) : dialog.showSaveDialog(options)
// ── Linux: Wayland with an NVIDIA card draws through XWayland (issue #18) ──
// On some of these (Fedora 45, KDE Plasma, Wayland, NVIDIA's own driver) the
// window drew once and then never again: the song played, the screen stayed
// put, and the next start came up black. Running through XWayland (X11 inside
// Wayland) draws normally. Only that combination is changed; starting Praxiano
// with your own --ozone-platform=… (wayland to try native Wayland) wins.
// Must be set before the app is ready.
if (process.platform === 'linux') {
  const wayland = process.env.XDG_SESSION_TYPE === 'wayland' || !!process.env.WAYLAND_DISPLAY
  const nvidia = existsSync('/proc/driver/nvidia/version')
  const chosen = app.commandLine.hasSwitch('ozone-platform') || process.argv.some(a => a.startsWith('--ozone-platform'))
  if (wayland && nvidia && !chosen) app.commandLine.appendSwitch('ozone-platform', 'x11')
}

// ── Set by app:confirm-close so the renderer-triggered re-close passes through ──
let allowClose = false
// ── A close always gets through. The page answers at once (app:close-heard)
// and may then ask about unsaved changes for as long as you need. Without an
// answer Praxiano would stay running with no way to close it, and the next start
// would only bring that dead window back (single-instance lock). A page that is
// only busy can't answer either, and closing it could lose unsaved changes, so
// after CLOSE_ANSWER_MS Praxiano asks (a system dialog, drawn even when the page
// isn't): Wait, or Close Praxiano. An answer arriving meanwhile takes the question
// away and the usual close goes on. A crashed page closes at once. ───────────
const CLOSE_ANSWER_MS = 5000
let closePending = false                     // asked the page, no answer yet
let closeAnswerTimer: ReturnType<typeof setTimeout> | null = null
let closeQuestion: AbortController | null = null
let pageGone = false
function closeRegardless(win: BrowserWindow) {
  if (closeAnswerTimer) { clearTimeout(closeAnswerTimer); closeAnswerTimer = null }
  allowClose = true
  if (!win.isDestroyed()) win.destroy()
}
async function askToCloseRegardless(win: BrowserWindow) {
  closeAnswerTimer = null
  if (win.isDestroyed() || !closePending || closeQuestion) return
  closeQuestion = new AbortController()
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning', noLink: true, defaultId: 0, cancelId: 0, signal: closeQuestion.signal,
    buttons: [t`Wait`, t`Close Praxiano`],
    message: t`Praxiano isn't responding`,
    detail: t`It may still be busy and answer in a moment. If you close it now, changes you haven't saved are lost.`,
  })
  closeQuestion = null
  if (response === 1 && closePending) closeRegardless(win)
}
ipcMain.on('app:close-heard', () => {
  closePending = false
  if (closeAnswerTimer) { clearTimeout(closeAnswerTimer); closeAnswerTimer = null }
  closeQuestion?.abort()   // it answered after all: the usual close goes on
})

// Remove only unchanged files that earlier releases copied into Demo.
const bundledDemoHashes = new Map([
  ['Mozart - Rondo Alla Turca.mid', new Set([
    '6479bb6cf5ddb33f6ce66df3305d721e00eaaac37937c0c908fb3c5d99fe48a5',
    'c14299cbdd34c8b2081da84dc06519ef8a52a0d589ee53c758d28b8e3d727d1c',
  ])],
  ['Scott Joplin - The Entertainer.mid', new Set([
    '09652cd130c9be3d121ac6c402c908135acf587043851a11e476a999d38107bd',
    '33e4e81ee64ffb2edf90d1c6a1ddee7276507296bfb915c2bb775231a467f066',
  ])],
  ['Vivaldi - Summer (Presto).mid', new Set([
    'd6e8b3523b367455f0a3fa0080009bddddb742042d5b9b2c0432a25d5c8273b3',
  ])],
])

async function removeBundledDemos(libraryRoot: string): Promise<void> {
  const folder = join(libraryRoot, 'Demo')
  if (!(await lstat(folder).catch(() => null))?.isDirectory()) return
  for (const [name, hashes] of bundledDemoHashes) {
    const path = join(folder, name)
    if (!(await lstat(path).catch(() => null))?.isFile()) continue
    const bytes = await readFile(path).catch(() => null)
    if (bytes && hashes.has(createHash('sha256').update(bytes).digest('hex'))) {
      await shell.trashItem(path).catch(error => console.error('[Praxiano] Could not trash bundled demo:', path, error))
    }
  }
  // Edited MIDIs and lesson versions keep the folder in place.
  if ((await readdir(folder)).length === 0) await rmdir(folder)
}

// ── Resolve (and auto-create) the Praxiano output subfolder for a given source file ──
// If the source is already inside an Praxiano/ subfolder, step up to its parent so
// output always lands in a single Praxiano/ level — never Praxiano/Praxiano/.
function getPraxianoOutputDir(sourceFilePath: string): string {
  const sourceDir = dirname(sourceFilePath)
  const baseDir   = basename(sourceDir).toLowerCase() === 'praxiano' ? dirname(sourceDir) : sourceDir
  const praxianoDir  = join(baseDir, 'Praxiano')
  library().folder(praxianoDir)
  return praxianoDir
}

// ── Next available _PRAXIANO_vN output path — scans the actual Praxiano/ folder
// for existing versions instead of trusting nextPraxianoVersion(rawBase) alone.
// praxianoVersioning.ts computes the next number purely from the currently-
// loaded file's OWN name — correct only if you always keep editing the
// freshly-reloaded result. Reopen an unversioned original later (e.g. via
// Favorites, which still points at the original after prior sessions
// already produced v1/v2/v3) and it computes "v1" again — writeFileSync had
// no existence check, so it silently overwrote the old v1.mid with today's
// completely different edits. The file that "went missing" was never
// missing — it just clobbered an old version under the same name instead
// of ever creating a new one. Scanning the directory for the real max in
// use makes every save land on a genuinely unused filename. ────────────────
function nextAvailablePraxianoPath(praxianoDir: string, rawBase: string): string {
  const strippedBase = stripPraxianoSuffix(rawBase)
  const escaped = strippedBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const versionRe = new RegExp(`^${escaped}_PRAXIANO_v(\\d+)\\.mid$`, 'i')
  let existingMax = 0
  try {
    for (const name of libraryNames(praxianoDir)) {
      const m = name.match(versionRe)
      if (m) existingMax = Math.max(existingMax, parseInt(m[1], 10))
    }
  } catch {}
  const version = Math.max(existingMax + 1, nextPraxianoVersion(rawBase))
  return join(praxianoDir, `${strippedBase}_PRAXIANO_v${version}.mid`)
}

// ── Where a save lands (see isPraxianoVersionBase, src/utils/praxianoVersioning.ts):
// a change to the music → the next free _PRAXIANO_vN; anything else → the same
// edit file, when the song open is already one of Praxiano's versions. The
// original is never overwritten. ────────────────────────────────────────────
function saveOutputPath(sourcePath: string, newVersion: boolean): string {
  const praxianoDir = getPraxianoOutputDir(sourcePath)
  const rawBase  = basename(sourcePath).replace(/\.midi?$/i, '')
  const same = (a: string) => resolve(a).toLowerCase()   // either slash, any case (resolve also drops a trailing slash)
  const inPraxianoDir = same(dirname(sourcePath)) === same(praxianoDir)
  if (!newVersion && inPraxianoDir && isPraxianoVersionBase(rawBase)) return sourcePath
  return nextAvailablePraxianoPath(praxianoDir, rawBase)
}

// ── Main window ────────────────────────────────────────────────────────────
function createWindow() {
  const win = new BrowserWindow({
    // smallest: the room a 1920 laptop at 150 % Windows scaling gives (1280 wide,
    // about 690 tall above the taskbar); 900 × 600 was too small to use (22. 11.)
    width: 1400, height: 900, minWidth: 1280, minHeight: 680,
    backgroundColor: '#111116',
    show: false,
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin'
      ? { frame: false, fullscreenable: false, maximizable: false }
      : { titleBarOverlay: { color: '#111116', symbolColor: '#b09aff', height: 40 } }),
    webPreferences: {
      preload: join(__dirname, '../preload/preload.cjs'),
      contextIsolation: true, nodeIntegration: false, webSecurity: false,
    },
  })
  mainWin = win

  // ── App zoom — restore persisted level (re-clamped to THIS window's own
  // current size/cap, in case the window is smaller than when it was last
  // saved), disable pinch/visual zoom (that's a separate Chromium gesture
  // path setZoomFactor doesn't touch), and intercept the shortcuts before
  // Chromium's own accelerator handling sees them. ─────────────────────────
  const trustedMedia=(contents:Electron.WebContents|null,url:string)=>{
    if (!contents || contents!==mainWin?.webContents) return false
    const dev=process.env.ELECTRON_RENDERER_URL
    try {
      const current=new URL(contents.getURL())
      return dev ? current.origin===new URL(dev).origin && new URL(url).origin===current.origin :
        current.href.split(/[?#]/)[0]===pathToFileURL(join(__dirname,'../renderer/index.html')).href && url.startsWith('file:')
    } catch { return false }
  }
  win.webContents.session.setPermissionCheckHandler((contents,permission,origin,details)=>
    permission!=='media'||trustedMedia(contents,details.requestingUrl||origin))
  win.webContents.session.setPermissionRequestHandler((contents,permission,callback,details)=>{
    if (permission==='media') return callback(details.isMainFrame && trustedMedia(contents,details.requestingUrl))
    callback(['midi','midiSysex','fullscreen','clipboard-sanitized-write','pointerLock'].includes(permission))
  })
  win.webContents.setVisualZoomLevelLimits(1, 1)
  {
    fitToWindow = practice().pref('fitToWindow') !== false
    const saved = practice().pref('appZoom')
    applyZoom(win, typeof saved === 'number' && ZOOM_STEPS.includes(saved) ? saved : 100, false)
  }
  // ── Shrinking the window below what the current zoom needs is the same
  // smallest-window-size violation the cap exists to prevent — re-clamp rather
  // than only checking at the moment of a zoom action. ────────────────────
  win.on('resize', () => {
    if (currentZoomPercent > maxAllowedZoomPercent(win)) applyZoom(win, currentZoomPercent)
    else setFactor(win)   // the fit follows the window's size (FIT_DESIGN)
  })
  // a page load starts at Chromium's own zoom for the page: set ours again
  win.webContents.on('did-finish-load', () => { appliedFactor = 0; setFactor(win) })
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    if (process.platform === 'darwin' && (input.key === 'F11' || (input.control && input.meta && input.code === 'KeyF'))) {
      event.preventDefault()
      return
    }
    // ── Developer tools (Ctrl+Shift+I or F12) — the user manual asks for
    // them in bug reports. Electron's default menu normally provides the
    // shortcut, but that menu is switched off (Menu.setApplicationMenu(null),
    // see app.whenReady), so the installed app needs it here. ────────────────
    if (input.key === 'F12' || ((input.control || input.meta) && input.shift && !input.alt && input.code === 'KeyI')) {
      event.preventDefault(); win.webContents.toggleDevTools(); return
    }
    if (!(input.control || input.meta) || input.shift || input.alt) return
    if (input.key === '+' || input.key === '=' || input.code === 'NumpadAdd') {
      event.preventDefault(); stepZoom(win, 1)
    } else if (input.key === '-' || input.code === 'NumpadSubtract') {
      event.preventDefault(); stepZoom(win, -1)
    } else if (input.key === '0' || input.code === 'Numpad0') {
      event.preventDefault(); applyZoom(win, 100)
    }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
  // ── Show maximized once renderer is ready — avoids white flash on launch ───
  win.once('ready-to-show', () => {
    if (process.platform === 'darwin') {
      win.setWindowButtonVisibility(false)
      win.setSimpleFullScreen(true)
    } else win.maximize()
    win.show()
  })
  // A reload starts the page over: hold songs until it asks for them again
  win.webContents.on('did-start-loading', () => { rendererTakesSongs = false })
  // ── Intercept close: delegate all confirm dialogs to the renderer ─────────
  // Prevents the close, tells the renderer to resolve any pending state
  // (Note Editor unsaved edits, pending imported file), then waits for the
  // renderer to call app:confirm-close when it is safe to actually close.
  win.on('close', (e) => {
    if (allowClose) return // set by app:confirm-close — let it through
    e.preventDefault()
    if (pageGone) { closeRegardless(win); return }   // nobody left to ask
    // asked once is enough: a busy page gets it when it's free again
    if (!closePending) { closePending = true; win.webContents.send('app:save-before-close') }
    if (!closeAnswerTimer && !closeQuestion) closeAnswerTimer = setTimeout(() => askToCloseRegardless(win), CLOSE_ANSWER_MS)
  })
  // a crashed page can't answer; a reloaded one can again
  win.webContents.on('render-process-gone', () => { pageGone = true })
  win.webContents.on('did-finish-load', () => { pageGone = false; closePending = false })
}

// ── Prefs ──────────────────────────────────────────────────────────────────
function getPrefsPath() { return join(app.getPath('userData'), 'praxiano-prefs.json') }
const readLegacyPrefs = () => readPrefsFile(getPrefsPath())
function savePrefs(data: Record<string, unknown>) { practice().savePrefs(data) }
ipcMain.handle('prefs:get', (_e, keys?: unknown) => practice().prefs(prefKeys(keys)))

// File pickers open where you last were for that kind of file (Electron opens
// them in Downloads otherwise, and Windows no longer remembers the folder);
// first time: the library folder
function dialogDir(kind: string): string | undefined {
  const dirs = practice().pref('dialogDirs') as Record<string, string> | undefined
  return dirs?.[kind]
}
function rememberDialogDir(kind: string, dir: string) {
  savePrefs({ dialogDirs: { ...practice().pref('dialogDirs') as Record<string, string> | undefined, [kind]: dir } })
}
ipcMain.handle('prefs:set', async (_e, data) => { if (!resetting) savePrefs(data) })

// ── Starting over (src/utils/resetPrefs.ts) ─────────────────────────────────
// The page keeps saving for a moment after a reset (the playlist after a second,
// the keyboard settings after 300 ms): from the reset until the page has
// reloaded, those saves are let go, so nothing old is written back.
let resetting = false
function reloadAfterReset(win: BrowserWindow | null) {
  if (!win || win.isDestroyed()) { resetting = false; return }
  win.webContents.once('did-navigate', () => { resetting = false })
  win.webContents.reloadIgnoringCache()
}
/** Reset settings: every option as a new install has it; your work with the songs stays */
ipcMain.handle('reset:settings', async (e, opts: { keyboards?: boolean }) => {
  resetting = true
  try {
    const database = practice()
    const next = resetSettings(database.prefs(opts?.keyboards ? [] : ['midiSettings']), { keyboards: !!opts?.keyboards })
    database.replacePrefs(next, [...SONG_KEYS, 'devToolsUnlocked', 'devAutoPlug'])
  }
  catch { resetting = false; return false }
  const win = BrowserWindow.fromWebContents(e.sender)
  if (win) applyZoom(win, 100, false)
  applyChoice(defaultChoice())
  reloadAfterReset(win)
  return true
})
/** This Praxiano is a fresh-install window (opened from Dev Tools, its own empty memory) */
const isFreshWindow = process.env.PRAXIANO_FRESH_INSTALL === '1'
ipcMain.handle('dev:isFreshWindow', () => isFreshWindow)
/** Reset Library (Dev Tools): forgets the parts chosen. A copy of everything it
 *  takes goes to "Reset backups" beside the settings first. Song files are never
 *  touched. Only in a fresh-install window (6. 12., the user): never your everyday memory. */
ipcMain.handle('reset:library', async (e, asked: unknown) => {
  const parts = libraryParts(asked)
  if (!parts.length || !isFreshWindow) return false
  resetting = true
  const dir = app.getPath('userData')
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
  const backup = join(dir, 'Reset backups', stamp)
  try {
    await mkdir(backup, { recursive: true })
    const database = practice()
    await database.backup(join(backup, 'history.sqlite'))
    const files = ['praxiano-prefs.json', ...parts.flatMap(p => PART_FILES[p]).filter(file => file !== 'practice')]
    for (const f of files) if (existsSync(join(dir, f))) await cp(join(dir, f), join(backup, f), { recursive: true })
    database.clearLibrary(parts)
    if (parts.includes('folder')) savePrefs({ libraryFolder: library().root() })
    if (parts.includes('folder')) { forgetReadings(); handReadsLoaded = false }
  } catch (err) { console.error('[Praxiano] reset:library failed:', err); resetting = false; return false }
  reloadAfterReset(BrowserWindow.fromWebContents(e.sender))
  return true
})
/** Dev Tools: Praxiano starts again like a new install — its own empty memory
 *  folder, made new each time — and this window closes (6. 12., the user: the
 *  fresh one must not depend on this one; how it starts: freshLaunch.ts). Songs
 *  it saves still go into the real Library on disk. */
ipcMain.handle('dev:freshWindow', async () => {
  const root = join(tmpdir(), 'praxiano-fresh-install')
  try { await rm(root, { recursive: true, force: true }) } catch { /* one still open holds it: a new name */ }
  const home = existsSync(root) ? `${root}-${Date.now()}` : root
  await mkdir(home, { recursive: true })
  const env: NodeJS.ProcessEnv = { ...process.env, PRAXIANO_FRESH_HOME: home, PRAXIANO_FRESH_INSTALL: '1' }
  // its own page server, never this window's
  delete env.ELECTRON_RENDERER_URL
  // for checking the fresh window from outside (test scripts): its own debugging port
  const debugPort = process.env.PRAXIANO_FRESH_DEBUG_PORT
  delete env.PRAXIANO_FRESH_DEBUG_PORT
  const how = freshLaunch({
    isPackaged: app.isPackaged, execPath: process.execPath, appPath: app.getAppPath(),
    portableFile: process.env.PORTABLE_EXECUTABLE_FILE, nodePath: process.env.npm_node_execpath, debugPort,
  }, join)
  const child = spawn(how.command, how.args, { cwd: how.cwd, env, detached: true, stdio: 'ignore', windowsHide: how.hidden })
  child.unref()
  // a moment for the new one to get going, then this window closes
  setTimeout(() => app.quit(), 1500)
  return home
})

// ── App zoom (Ctrl +/−/0) ────────────────────────────────────────────────
// Behaves like browser zoom — separate from both Windows display scaling
// and the piano roll's own note-fall zoom (`zoomLevel` in the renderer
// store, an unrelated pre-existing feature). Owned entirely here: the
// keyboard shortcut (via before-input-event, set up in createWindow) and
// the Settings → Appearance control (via the zoom:set IPC handler below)
// both funnel through applyZoom, so they can never disagree, and prefs
// persistence reuses the existing praxiano-prefs.json read/write above rather
// than round-tripping through the renderer's own store. ───────────────────
const ZOOM_STEPS = [80, 90, 100, 110, 125, 150, 175, 200]
let currentZoomPercent = 100

// ── Fit to a small window — the whole app is laid out at FIT_DESIGN (in
// CSS pixels) and scaled down to fill a smaller window, the way the Settings
// window scales its cards: fonts, icons, bars, keyboard, everything in
// proportion, down to the window's minimum size, instead of cutting off what
// doesn't fit (a 1366-pixel laptop clipped the queue button and practice
// mode's tempo arrows). A window at or above FIT_DESIGN draws at 1:1. The
// player's own zoom (Ctrl +/−, Settings) multiplies on top and is what's
// saved and shown; the fit is never saved. ─────────────────────────────────
const FIT_DESIGN = { w: 1720, h: 720 }   // the width the top bar needs to show everything (its three thirds), measured 22. 11.
// the window's own buttons (minimise, maximise, close) keep their size while
// the app shrinks around them, so they're left out of what's scaled
const CAPTION_BUTTONS_W = 150
// Only as much as needed so nothing is cut off: about 76 % on a 1366 laptop,
// 75 % at 1330 wide, about 72 % at the smallest window (1280 wide) — the user's
// choice (22. 11.) over a 75 % floor that cut off the top bar's right end in
// windows narrower than 1330. Settings › Appearance › Fit to small windows
// switches the shrinking off (prefs fitToWindow, on by default).
let fitToWindow = true
function fitFactorFor(width: number, height: number): number {
  if (!fitToWindow || width <= 0 || height <= 0) return 1
  return Math.min(1, (width - CAPTION_BUTTONS_W) / (FIT_DESIGN.w - CAPTION_BUTTONS_W), height / FIT_DESIGN.h)
}
function fitFactor(win: BrowserWindow): number {
  const [w, h] = win.getContentSize()
  return fitFactorFor(w, h)
}
let appliedFactor = 0
function setFactor(win: BrowserWindow) {
  // a minimised window reports its size as 0 × 0: nothing to fit, and a zero or
  // negative factor makes setZoomFactor throw (an error box from the main process)
  if (win.isDestroyed() || win.isMinimized()) return
  const [w, h] = win.getContentSize()
  if (w <= 0 || h <= 0) return
  const f = Math.max(0.25, (currentZoomPercent / 100) * fitFactor(win))
  if (Math.abs(f - appliedFactor) < 0.0005) return
  appliedFactor = f
  win.webContents.setZoomFactor(f)
}

// ── Highest step whose logical viewport (window size ÷ zoom) still fits
// the window's own documented minimum size — read live via
// getMinimumSize() rather than duplicating the smallest size from createWindow's
// BrowserWindow options, so the two can never drift apart. ────────────────
function maxAllowedZoomPercent(win: BrowserWindow): number {
  const [minW, minH] = win.getMinimumSize()
  const { width, height } = win.getBounds()
  let max = ZOOM_STEPS[0]
  for (const step of ZOOM_STEPS) {
    const fit = fitFactorFor(width, height)
    const logicalW = width  / (step / 100 * fit)
    const logicalH = height / (step / 100 * fit)
    if (logicalW >= minW && logicalH >= minH) max = step
  }
  return max
}

function applyZoom(win: BrowserWindow, requestedPercent: number, persist = true) {
  const cap = maxAllowedZoomPercent(win)
  const percent = Math.min(requestedPercent, cap)
  const capped = percent < requestedPercent
  currentZoomPercent = percent
  setFactor(win)
  if (persist) savePrefs({ appZoom: percent })
  // Sent unconditionally, even when the value didn't actually change (e.g.
  // repeatedly hitting the cap) — the renderer's transient hint needs to
  // fire either way, per "when the cap is hit, keep the current zoom and
  // show the hint".
  win.webContents.send('zoom:changed', { percent, capped })
  return { percent, capped }
}

function stepZoom(win: BrowserWindow, direction: 1 | -1) {
  const cap = maxAllowedZoomPercent(win)
  const idx = ZOOM_STEPS.indexOf(currentZoomPercent)
  const nextIdx = Math.max(0, Math.min(ZOOM_STEPS.length - 1, (idx === -1 ? ZOOM_STEPS.indexOf(100) : idx) + direction))
  applyZoom(win, ZOOM_STEPS[nextIdx])
}

ipcMain.handle('zoom:get', async () => {
  if (!mainWin) return { percent: currentZoomPercent, steps: ZOOM_STEPS, max: 200 }
  return { percent: currentZoomPercent, steps: ZOOM_STEPS, max: maxAllowedZoomPercent(mainWin) }
})
ipcMain.handle('zoom:fit', async (_e, on: boolean) => {
  fitToWindow = on !== false
  if (mainWin) { appliedFactor = 0; setFactor(mainWin) }
})
ipcMain.handle('zoom:set', async (_e, percent: number) => {
  if (!mainWin) return null
  return applyZoom(mainWin, percent)
})

// ── File info change log — two sources, merged on read.
//
// Content-changing saves (mixer:save, tempoKey:save, noteEditor:save) embed
// their own history entries directly into the .mid file as PRAXIANO_HISTORY
// text meta-events (see historyMetaText/parseHistoryFromMidi below) — same
// convention as PRAXIANO_KEY/PRAXIANO_TRACK_NAME. This used to be sidecar-only
// (a JSON file in userData, keyed by path), which meant the history was
// only ever as durable as one specific install: switching between the
// portable build (userData redirected next to the exe — see
// PORTABLE_EXECUTABLE_DIR below) and an installed build, or uninstalling
// with "delete my data" checked, silently orphaned it. A real MIDI file
// carries its own history with it now, no matter which build opens it or
// where it gets copied.
//
// Renames/moves stay sidecar-only below — they don't rewrite the file's
// bytes, so embedding them would mean an extra full re-encode just to log
// a filename change. Lower stakes than losing actual edits, so left as-is.
function appendFileLogEvent(filePath: string, event: FileLogEvent) {
  try { practice().appendFileLog(filePath, event) }
  catch (error) { console.error('[Praxiano] Could not save file event:', error) }
}
// ── Embedded history meta-events — text format is
// "PRAXIANO_HISTORY:<timestamp>:<type>:<summary>". summary is free text (may
// itself contain colons, e.g. quoted filenames), so parsing splits on the
// first two colons only and takes the rest verbatim, same approach as
// every other PRAXIANO_* text-meta convention in this file.
function historyMetaText(event: FileLogEvent): string {
  return `PRAXIANO_HISTORY:${event.timestamp}:${event.type}:${event.summary}`
}
function parseHistoryFromMidi(midi: Midi): FileLogEvent[] {
  const meta: any[] = (midi.header as any).meta ?? []
  const events: FileLogEvent[] = []
  for (const m of meta) {
    if (typeof m.text !== 'string' || !m.text.startsWith('PRAXIANO_HISTORY:')) continue
    const rest = m.text.slice('PRAXIANO_HISTORY:'.length)
    const firstColon = rest.indexOf(':')
    const secondColon = firstColon >= 0 ? rest.indexOf(':', firstColon + 1) : -1
    if (firstColon < 0 || secondColon < 0) continue
    const timestamp = parseInt(rest.slice(0, firstColon), 10)
    const type = rest.slice(firstColon + 1, secondColon)
    const summary = rest.slice(secondColon + 1)
    if (!isNaN(timestamp)) events.push({ type, timestamp, summary })
  }
  return events.sort((a, b) => a.timestamp - b.timestamp)
}

// ── Practice numbers per song (practice mode): their own files, see practiceHistory.ts ──
// histories from before keys.json find a moved song by the key the Library scan
// remembered for its old place (Settings › Tempo warnings' scan, libraryTrustIndex)
function scanKeys(ix: unknown): Map<string, string> {
  const out = new Map<string, string>()
  if (ix && typeof ix === 'object') for (const [k, v] of Object.entries(ix as Record<string, { songKey?: unknown }>)) {
    if (typeof v?.songKey === 'string') out.set(k.replace(/\\/g, '/').toLowerCase(), v.songKey)
  }
  return out
}
function readLegacyLibrary(): LegacyLibrary {
  const dir = app.getPath('userData')
  function readLegacy<T>(name: string, fallback: T): T {
    try { return JSON.parse(readFileSync(join(dir, name), 'utf-8')) ?? fallback }
    catch { return fallback }
  }
  const prefs = libraryPrefsFrom(readLegacyPrefs())
  const hands = readLegacy<{ version?: number; readings?: [string, string][]; done?: string[] }>('hand-reads.json', {})
  return {
    prefs,
    logs: Object.entries(readLegacy<Record<string, FileLogEvent[]>>('praxiano-file-log.json', {})),
    signatures: readLegacy('library-keys.json', {}),
    handCache: hands.version === 1 ? {
      readings: Array.isArray(hands.readings) ? hands.readings : [],
      done: Array.isArray(hands.done) ? hands.done : [],
    } : undefined,
  }
}
let practiceDb: ReturnType<typeof practiceDatabase> | undefined
function practice() {
  return practiceDb ??= practiceDatabase(join(app.getPath('userData'), 'practice'), {
    legacyLibrary: readLegacyLibrary,
    legacyPrefs: () => startupPrefsFrom(readLegacyPrefs()),
    legacyTranslations: () => readLegacyTranslations(join(app.getPath('userData'), 'translations')),
    legacyKey: (() => {
      let keys: ReturnType<typeof scanKeys> | undefined
      return path => (keys ??= scanKeys(readLegacyPrefs().libraryTrustIndex)).get(path)
    })(),
  })
}
ipcMain.handle('sync:local',async (_e,action:string,input:any)=>{
  const lib=library()
  if(action==='credential'){
    if(!safeStorage.isEncryptionAvailable() || (process.platform==='linux' && safeStorage.getSelectedStorageBackend()==='basic_text')) throw Error('Secure storage unavailable')
    if(input!==undefined)return practice().sync('set',{key:'secret',value:safeStorage.encryptString(input).toString('base64')})
    const secret=await practice().sync('meta',{key:'secret'})
    return secret?safeStorage.decryptString(Buffer.from(secret,'base64')):null
  }
  if(action==='restoreFile'){
    const path=join(lib.root(),input.path)
    if(!lib.inside(path)||lib.info(path))throw Error('Invalid restore location')
    return lib.replaceSong(path,Buffer.from(input.bytes,'base64'),undefined,input.lesson)
  }
  if(action==='archive'){
    const result=await saveDialog({defaultPath:join(app.getPath('documents'), 'Praxiano-'+Date.now()+'.zip'),filters:[{name:'ZIP',extensions:['zip']}]})
    if(result.canceled||!result.filePath)return null
    await writeFile(result.filePath,Buffer.from(input))
    return result.filePath
  }
  if(action==='read')return lib.read(input.path).toString('base64')
  if(action==='import'||action==='rename'){
    const path=join(lib.root(),action==='import'?input.path:input.to)
    if(!lib.inside(path)||!/[.](midi?|kar)$/i.test(path))throw Error('Invalid song')
    if(action==='import')return lib.replaceSong(path,Buffer.from(input.bytes,'base64'),input.previous,input.lesson)
    if(lib.info(input.path)?.digest!==input.digest)throw Error('Song changed')
    return lib.move([{oldPath:input.path,newPath:path}])
  }
  const result=await practice().sync(action,input)
  if(action==='inventory')return result.map((r:any)=>({...r,absolute:r.path,path:relative(lib.root(),r.path).replace(/\\/g,'/')}))
  return result
})

function library() { return practice().library }
function libraryNames(dir: string) {
  return library().names(dir)
}
function songBytes(path: string) { return library().read(path) }

// a new version of a song carries on its practice history (practiceHistory.ts carry)
function carryPracticeHistory(from: string | undefined, to: string): void {
  if (from) try { practice().carry(from, to) } catch {}
}
ipcMain.handle('practice:courseYear',(_e,year,rules)=>resetting?null:practice().courseYear(year,rules))
ipcMain.handle('practice:catalogue',(_e,req)=>resetting?[]:practice().catalogue(req))
ipcMain.handle('practice:dashboard', (_e, page?:number) => resetting ? { takes: [], attempts: [], more:false } : practice().dashboard(page))
ipcMain.handle('practice:training', (_e, attempt) => { if (!resetting) practice().training(attempt) })
const sheetDir=()=>join(app.getPath('userData'),'SheetMusic')
ipcMain.handle('sheet:state',(_e,path:string)=>practice().sheet(path))
ipcMain.handle('sheet:save',(_e,path:string,data:unknown)=>{
  if (!resetting) practice().saveSheet(path,checkedSheet(data))
})
ipcMain.handle('sheet:import',async (_e,bytes:Uint8Array)=>{
  if (!(bytes instanceof Uint8Array)||bytes.length>maxSheetBytes||Buffer.from(bytes.subarray(0,5)).toString()!=='%PDF-') throw Error('Invalid PDF')
  const id=createHash('sha256').update(bytes).digest('hex')
  await mkdir(sheetDir(),{recursive:true})
  await writeFile(join(sheetDir(),id+'.pdf'),bytes)
  return id
})
ipcMain.handle('sheet:bytes',async (_e,path:string,link?:string)=>{
  let pdf:string
  if (link) {
    if (!/^[a-f0-9]{64}$/.test(link)) throw Error('Invalid document')
    pdf=join(sheetDir(),link+'.pdf')
  } else {
    const root=practice().pref('libraryFolder')
    if (typeof root!=='string'||!root||!(/\.(mid|midi|kar)$/i.test(path))) return null
    const folder=await realpath(dirname(path)).catch(() => null)
    if (!folder) return null
    const rel=relative(await realpath(root),folder)
    if (rel.startsWith('..')||isAbsolute(rel)) return null
    const names=(await readdir(folder,{withFileTypes:true})).filter(entry=>entry.isFile()).map(entry=>entry.name)
    const match=siblingPdf(path,names)
    if (!match) return null
    pdf=join(folder,match)
  }
  const info=await lstat(pdf)
  if (!info.isFile()||info.size>maxSheetBytes) throw Error('Invalid PDF size')
  return new Uint8Array(await readFile(pdf))
})
ipcMain.handle('practice:checkpoints', (_e, path?: string | string[]) => resetting ? [] : practice().checkpoints(path))
ipcMain.handle('practice:checkpoint', (_e, path: string, progress: unknown) => {
  if (!resetting) practice().checkpoint(path, progress)
})
ipcMain.handle('practice:load', (_e, song: string) => resetting ? null : practice().load(song))
ipcMain.handle('practice:save', async (_e, song: string, data: unknown, checkpoint) => { if (resetting) return false; try { practice().save(song, data, checkpoint); return true } catch { return false } })
ipcMain.handle('practice:forget', (_e, song: string) => { if (!resetting) practice().forget(song) })
ipcMain.handle('practice:saveCsv', async (_e, name: string, text: string) => {
  const result = await saveDialog({ defaultPath: join(app.getPath('documents'), name), filters: [{ name: 'CSV', extensions: ['csv'] }] })
  if (result.canceled || !result.filePath) return null
  await writeFile(result.filePath, '\ufeff' + text, 'utf-8')   // the mark tells spreadsheets it's UTF-8
  return result.filePath
})

// Share my hands for improving Praxiano (practice/shareHands.ts): the compressed file of
// anonymous numbers, saved where the player chooses (Documents by default)
ipcMain.handle('hands:saveShare', async (_e, name: string, bytes: Uint8Array) => {
  const result = await saveDialog({ defaultPath: join(app.getPath('documents'), name), filters: [{ name: 'Praxiano hands', extensions: ['gz'] }] })
  if (result.canceled || !result.filePath) return null
  await writeFile(result.filePath, Buffer.from(bytes))
  return result.filePath
})

ipcMain.handle('fileinfo:getLog', async (_e, filePath: string) => {
  let sidecar: FileLogEvent[] = []
  try { sidecar = practice().fileLog(filePath) } catch {}
  let embedded: FileLogEvent[] = []
  try { embedded = parseHistoryFromMidi(new Midi(songBytes(filePath))) } catch {}
  return [...embedded, ...sidecar].sort((a, b) => a.timestamp - b.timestamp)
})
ipcMain.handle('fileinfo:logEvent', async (_e, filePath: string, type: string, summary: string) => {
  appendFileLogEvent(filePath, { type, timestamp: Date.now(), summary })
})

// ── Version chain — no separate storage, just siblings in the same folder
// that share the stripped base name (see src/utils/praxianoVersioning.ts).
// version 0 = the original, unsuffixed file. ────────────────────────────
ipcMain.handle('fileinfo:listVersions', async (_e, filePath: string) => {
  try {
    const dir = dirname(filePath)
    const strippedTarget = stripPraxianoSuffix(basename(filePath).replace(/\.midi?$/i, ''))
    const versions: { name: string; path: string; version: number; mtime: number }[] = []
    for (const name of libraryNames(dir)) {
      if (!/\.midi?$/i.test(name)) continue
      const base = name.replace(/\.midi?$/i, '')
      if (stripPraxianoSuffix(base) !== strippedTarget) continue
      const m = base.match(/_PRAXIANO_v(\d+)$/i)
      const entryPath = join(dir, name)
      versions.push({ name, path: entryPath, version: m ? parseInt(m[1], 10) : 0, mtime: library().info(entryPath)!.mtime })
    }
    return versions.sort((a, b) => a.version - b.version)
  } catch {
    return []
  }
})
// ── Returns path to userData/Demo/ if demo files were installed, else null ───
ipcMain.handle('app:getDemoFolder', async () => {
  return null
})

// ── Licenses window: the copies that ship with the app (extraResources) ──────
ipcMain.handle('app:readLicenses', () => {
  const dir = app.isPackaged ? join(process.resourcesPath, 'licenses') : app.getAppPath()
  try {
    return {
      praxiano: readFileSync(join(dir, 'LICENSE.md'), 'utf-8'),
      thirdParty: readFileSync(join(dir, 'THIRD_PARTY_LICENSES.md'), 'utf-8'),
    }
  } catch { return null }
})

// ── Open MIDI file ─────────────────────────────────────────────────────────
ipcMain.handle('shell:openExternal', (_e, url: string) => shell.openExternal(url))
ipcMain.handle('shell:openFolder', async (_e, folderPath: string) => {
  const choice = await openDialog({ title: t`Export library to folder`, properties: ['openDirectory', 'createDirectory'] })
  if (choice.canceled || !choice.filePaths[0]) return
  const dest = join(choice.filePaths[0], 'Praxiano Library ' + Date.now())
  try {
    await library().exportFolder(resolve(folderPath), dest)
    await shell.openPath(dest)
  } catch (error) { dialog.showErrorBox(t`Export failed`, String(error)) }
})
ipcMain.handle('shell:showItemInFolder', async (_e, path: string) => {
  if (!library().info(path)) return shell.showItemInFolder(path)
  const choice = await saveDialog({ title: t`Export a copy`, defaultPath: basename(path) })
  if (!choice.canceled && choice.filePath) {
    try { await writeFile(choice.filePath, songBytes(path), { flag: 'wx' }) }
    catch (error) { dialog.showErrorBox(t`Choose a new file name`, String(error)) }
  }
})

// ── Downloadable extra soundfonts (Samples engine) ────────────────────────────
// Both are MIT-licensed GM soundfonts — safe to redistribute. Never bundled at
// build time (148MB / 38MB would bloat the installer); downloaded on demand
// into userData/soundfonts/ and loaded at runtime via soundBankManager.
const SOUNDFONT_CATALOG: Record<string, { name: string; filename: string; sizeMB: number; url: string }> = {
  'fluidr3-gm': {
    name: 'FluidR3 GM',
    filename: 'FluidR3_GM.sf2',
    sizeMB: 142,
    url: 'https://github.com/fhunleth/midi_synth/releases/download/v0.1.0/FluidR3_GM.sf2',
  },
  'musescore-general': {
    name: 'MuseScore General',
    filename: 'MuseScore_General.sf3',
    sizeMB: 38,
    url: 'https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/MuseScore_General.sf3',
  },
}
function soundfontsDir() {
  const dir = join(app.getPath('userData'), 'soundfonts')
  if (!existsSync(dir)) require('fs').mkdirSync(dir, { recursive: true })
  return dir
}
// Custom (user-uploaded) soundfonts are identified by 'custom:<filename>' rather
// than a catalog key — soundfontPath resolves both forms to the same directory.
const CUSTOM_SF_PREFIX = 'custom:'
function soundfontPath(id: string): string | null {
  if (id.startsWith(CUSTOM_SF_PREFIX)) {
    const filename = id.slice(CUSTOM_SF_PREFIX.length)
    const p = join(soundfontsDir(), filename)
    // Guard against a filename smuggling a path traversal — must resolve to a
    // direct child of soundfontsDir(), same defense used by the library-folder IPC.
    return basename(p) === filename && dirname(p) === soundfontsDir() ? p : null
  }
  const entry = SOUNDFONT_CATALOG[id]
  return entry ? join(soundfontsDir(), entry.filename) : null
}

// ── Native audio engine (beta) ────────────────────────────────────────────
// The engine runs in its own utility process (electron/audioHost.ts): a crash
// there restarts the sound, it doesn't close Praxiano. The renderer asks to
// connect; main starts the process if needed and hands each side one end of a
// MessageChannel, so commands and status never pass through main afterwards.
// Dev: native/build (scripts/build-native.mjs). Packaged: resources/native.
function nativeDir() {
  return app.isPackaged ? join(process.resourcesPath, 'native') : join(app.getAppPath(), 'native', 'build')
}
// FluidSynth reads files itself, so the bundled set must be a real file —
// unpacked from the asar in the packaged app
installOfflineVideo(() => null)
installRecognition()
installVstHost(join(nativeDir(), 'praxiano-vst.exe'))
function bundledSoundfontPath() {
  return app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', 'out', 'renderer', 'GeneralUser-GS.sf2')
    : join(app.getAppPath(), 'public', 'GeneralUser-GS.sf2')
}
let audioHost: UtilityProcess | null = null
function connectAudioHost(): { ok: boolean; reason?: string } {
  if (process.platform !== 'win32') return { ok: false, reason: 'The native engine is Windows-only for now.' }
  const addon = join(nativeDir(), 'praxiano_audio.node')
  if (!existsSync(addon)) return { ok: false, reason: `Native engine not built (${addon} missing) — run npm run native:build.` }
  if (!audioHost) {
    audioHost = utilityProcess.fork(join(__dirname, 'audioHost.js'), [], { serviceName: 'Praxiano Audio' })
    audioHost.on('exit', (code) => {
      audioHost = null
      // On quit the window is already gone — nobody left to restart the sound for
      if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('audio:host-exit', code)
    })
  }
  const { port1, port2 } = new MessageChannelMain()
  audioHost.postMessage({ t: 'init', addon, fluidDir: join(nativeDir(), 'fluidsynth') }, [port1])
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.postMessage('audio:port', null, [port2])
  return { ok: true }
}
ipcMain.handle('audio:connect', () => connectAudioHost())
// Real file paths for the sound sets to load, bundled set first
ipcMain.handle('audio:soundfontPaths', (_e, extraId: string | null) => {
  const paths = [bundledSoundfontPath()]
  if (extraId && extraId !== 'generaluser-gs') {
    const p = soundfontPath(extraId)
    if (p && existsSync(p)) paths.push(p)
  }
  return paths
})
app.on('before-quit', () => { try { audioHost?.kill() } catch {} })

ipcMain.handle('soundfont:list', () => {
  const catalogEntries = Object.entries(SOUNDFONT_CATALOG).map(([id, entry]) => ({
    id, name: entry.name, sizeMB: entry.sizeMB,
    downloaded: existsSync(join(soundfontsDir(), entry.filename)),
    custom: false,
  }))
  const knownFilenames = new Set(Object.values(SOUNDFONT_CATALOG).map(e => e.filename))
  const customEntries = readdirSync(soundfontsDir())
    .filter(f => /\.(sf2|sf3)$/i.test(f) && !knownFilenames.has(f))
    .map(f => {
      const stat = require('fs').statSync(join(soundfontsDir(), f))
      return {
        id: `${CUSTOM_SF_PREFIX}${f}`,
        name: f.replace(/\.(sf2|sf3)$/i, ''),
        sizeMB: Math.round((stat.size / (1024 * 1024)) * 10) / 10,
        downloaded: true,
        custom: true,
      }
    })
  return [...catalogEntries, ...customEntries]
})

ipcMain.handle('soundfont:delete', (_e, id: string) => {
  const p = soundfontPath(id)
  if (p && existsSync(p)) require('fs').unlinkSync(p)
})

ipcMain.handle('soundfont:read', async (_e, id: string): Promise<ArrayBuffer | null> => {
  const path = soundfontPath(id)
  if (!path) return null
  try {
    const bytes = await readFile(path)
    const buffer = bytes.buffer
    if (buffer instanceof ArrayBuffer && bytes.byteOffset === 0 && buffer.byteLength === bytes.byteLength) return buffer
    return Uint8Array.from(bytes).buffer
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
})

// ── Import a user's own .sf2/.sf3 into soundfontsDir(), collision-safe — same
// copy pattern as fs:copyMidiToLibrary. Returns the new entry's id, or null if
// the user cancelled the picker. ───────────────────────────────────────────────
ipcMain.handle('soundfont:import', async () => {
  const result = await openDialog({
    title: t`Import SoundFont`,
    defaultPath: dialogDir('soundfont'),
    filters: [{ name: 'SoundFont', extensions: ['sf2', 'sf3'] }],
    properties: ['openFile'],
  })
  if (result.canceled || !result.filePaths[0]) return null
  rememberDialogDir('soundfont', dirname(result.filePaths[0]))

  const sourcePath = result.filePaths[0]
  const origName = basename(sourcePath)
  const ext = extname(origName)
  const stem = origName.slice(0, origName.length - ext.length)
  let destName = origName
  let destPath = join(soundfontsDir(), destName)
  let counter = 2
  while (await access(destPath).then(() => true).catch(() => false)) {
    destName = `${stem} (${counter})${ext}`
    destPath = join(soundfontsDir(), destName)
    counter++
  }
  await copyFile(sourcePath, destPath)
  return `${CUSTOM_SF_PREFIX}${destName}`
})

// Follows redirects manually (GitHub release assets 302 to a signed CDN URL).
function httpsGetFollow(url: string, onResponse: (res: import('http').IncomingMessage) => void, hopsLeft = 5) {
  const https = require('https')
  https.get(url, (res: import('http').IncomingMessage) => {
    if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hopsLeft > 0) {
      res.resume()
      httpsGetFollow(res.headers.location, onResponse, hopsLeft - 1)
      return
    }
    onResponse(res)
  }).on('error', (e: Error) => onResponse({ statusCode: 0, message: e.message } as any))
}

// One download per sound set: two of the same would share a temporary file, and
// the second to finish would find it already gone
const activeSoundfontDownloads = new Map<string, Promise<{ ok: boolean; error?: string }>>()

ipcMain.handle('soundfont:download', (e, id: string) => {
  const entry = SOUNDFONT_CATALOG[id]
  const destPath = soundfontPath(id)
  if (!entry || !destPath) return Promise.resolve({ ok: false, error: 'Unknown soundfont' })
  const active = activeSoundfontDownloads.get(id)
  if (active) return active
  const download = new Promise<{ ok: boolean; error?: string }>((resolve) => {
    httpsGetFollow(entry.url, (res) => {
      if (!res.statusCode || res.statusCode >= 400) {
        resolve({ ok: false, error: t`Download failed: HTTP ${res.statusCode ?? (res as any).message ?? 'unknown'}` })
        return
      }
      const total = Number(res.headers?.['content-length'] ?? 0)
      let loaded = 0
      const tmpPath = destPath + '.download'
      const file = createWriteStream(tmpPath)
      res.on('data', (chunk: Buffer) => {
        loaded += chunk.length
        if (total > 0) e.sender.send('soundfont:progress', { id, progress: loaded / total })
      })
      res.pipe(file)
      file.on('finish', () => {
        file.close(() => {
          try {
            require('fs').renameSync(tmpPath, destPath)
          } catch (err) {
            resolve({ ok: false, error: (err as Error).message })
            return
          }
          e.sender.send('soundfont:progress', { id, progress: 1 })
          resolve({ ok: true })
        })
      })
      file.on('error', (err: Error) => resolve({ ok: false, error: err.message }))
    })
  }).finally(() => activeSoundfontDownloads.delete(id))
  activeSoundfontDownloads.set(id, download)
  return download
})
const chooseImport: ChooseImport = async summary => {
  const conflicts = summary.changed + summary.renamed
  const buttons = conflicts ? ['Update existing', 'Keep both', 'Skip existing', 'Cancel'] : ['Import', 'Cancel']
  const { response } = await dialog.showMessageBox({
    type: 'question', message: 'Import songs', buttons, cancelId: buttons.length - 1,
    defaultId: conflicts ? 2 : 0, noLink: true,
    detail: summaryText(summary) + (conflicts ? '\nUpdates keep practice history. Changed arrangements start with a fresh checkpoint.' : ''),
  })
  return conflicts ? (['update','both','skip','cancel'] as const)[response] : response === 0 ? 'update' : 'cancel'
}
ipcMain.handle('dialog:openMidi', async () => {
  const result = await openDialog({
    title: t`Open MIDI File`,
    defaultPath: dialogDir('midi'),
    filters: [
      { name: t`MIDI & Score Files`, extensions: ['mid', 'midi', 'kar', 'musicxml', 'xml', 'mxl', 'gp', 'gp3', 'gp4', 'gp5', 'gpx', 'cap'] },
    ],
    properties: ['openFile'],
  })
  if (result.canceled || !result.filePaths[0]) return null
  const filePath = result.filePaths[0]
  rememberDialogDir('midi', dirname(filePath))
  const path = await library().importFile(filePath, chooseImport)
  if (!path) return null
  return { fileName: basename(path), filePath: path, base64: songBytes(path).toString('base64') }
})

async function importDirectory(path: string, legacy = false) {
  try {
    const result = await library().importFolder(path, legacy, legacy ? undefined : chooseImport)
    if (result.cancelled) return null
    const { total, failed, inaccessible } = result
    if (failed || inaccessible || !total) await dialog.showMessageBox({
      type: 'warning', message: inaccessible ? t`Some folders could not be read.` : failed ? t`Some files could not be imported.` : t`No supported songs found.`,
      detail: t`Imported or matched ${total - failed} of ${total} files. Your originals are unchanged.`,
    })
    return { moves: result.moves, updated: result.updated }
  } catch (error) {
    dialog.showErrorBox(t`Library import incomplete`, String(error))
  }
}
ipcMain.handle('dialog:openFolder', async () => {
  const result = await openDialog({ title: t`Import folder into Praxiano`, properties: ['openDirectory'] })
  if (result.canceled || !result.filePaths[0]) return null
  const changes = await importDirectory(result.filePaths[0])
  return changes ? { root: library().root(), ...changes } : null
})
let migration: ReturnType<typeof importDirectory> | undefined
ipcMain.handle('fs:scanMidiFolder', async (_e, folderPath: string) => {
  const lib = library()
  if (lib.needsImport()) await (migration ??= importDirectory(lib.root(), true))
  if (!lib.inside(folderPath)) return []
  return lib.files(folderPath)
})

// ── Lesson versions: the original a version came from, and removing a version.
// The original: the name a rebuilt version keeps inside (practice/arrangedMark.ts),
// else the same name without _PRAXIANO_vN beside the Praxiano folder. Only an
// _PRAXIANO_vN file can be removed, and it goes to the bin, never deleted outright.
function originalOfVersion(versionPath: string): string | null {
  try {
    const kept = arrangedIn((new Midi(songBytes(versionPath)).header as any).meta)
    for (const p of kept ? originalPlaces(versionPath, kept.original) : []) if (library().info(p) && resolve(p) !== resolve(versionPath)) return p
  } catch { /* unreadable: try the name */ }
  if (!isPraxianoVersionBase(basename(versionPath).replace(/\.midi?$/i, ''))) return null
  for (const p of originalCandidates(versionPath)) if (library().info(p)) return p
  return null
}
ipcMain.handle('library:originalOf', (_e, versionPath: string) => originalOfVersion(versionPath))
// Every version of a song (practice mode's Version switch, practice/songVersions.ts):
// the original, and each _PRAXIANO_vN of it in its Praxiano folder (where saveOutputPath
// puts them), from any one of them. Only lists: nothing is created or read here
// but a version's own mark, to find its original.
ipcMain.handle('library:versionsOf', (_e, songPath: string) => {
  if (typeof songPath !== 'string' || !songPath) return { original: null, versions: [] }
  const rawBase = basename(songPath).replace(/\.midi?$/i, '')
  const isVersion = isPraxianoVersionBase(rawBase)
  const original = isVersion ? originalOfVersion(songPath) : (library().info(songPath) ? songPath : null)
  const fromDir = dirname(isVersion && original ? original : songPath)
  const praxianoDir = basename(fromDir).toLowerCase() === 'praxiano' ? fromDir : join(fromDir, 'Praxiano')
  const base = stripPraxianoSuffix(isVersion && original ? basename(original).replace(/\.midi?$/i, '') : rawBase)
  const re = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}_PRAXIANO_v(\\d+)\\.mid$`, 'i')
  const versions: { path: string; n: number }[] = []
  try {
    for (const name of libraryNames(praxianoDir)) {
      const m = name.match(re)
      if (m) versions.push({ path: join(praxianoDir, name), n: parseInt(m[1], 10) })
    }
  } catch { /* no Praxiano folder yet: no versions */ }
  // the open version itself, should it sit elsewhere
  if (isVersion && !versions.some(v => resolve(v.path).toLowerCase() === resolve(songPath).toLowerCase())) {
    versions.push({ path: songPath, n: parseInt(rawBase.match(/_PRAXIANO_v(\d+)$/i)![1], 10) })
  }
  return { original, versions }
})
ipcMain.handle('library:removeVersion', async (_e, versionPath: string) => {
  if (!isPraxianoVersionBase(basename(versionPath).replace(/\.midi?$/i, ''))) return { ok: false }
  try {
    const trash = join(app.getPath('userData'), 'Removed versions')
    await mkdir(trash, { recursive: true })
    const copy = join(trash, Date.now() + '-' + basename(versionPath))
    await writeFile(copy, songBytes(versionPath), { flag: 'wx' })
    await shell.trashItem(copy)
    library().remove(versionPath)
    return { ok: true }
  } catch (e: any) { return { ok: false, message: e?.message } }
})
// ── Size + modified time for many files at once (no reads) — lets the
// tempo-warning Library scan skip files it has already checked. ─────────
ipcMain.handle('fs:statFiles', (_e, paths: string[]) =>
  library().stats(Array.isArray(paths) ? paths : []))

// External folder changes no longer move imported songs.
ipcMain.handle('library:findMoved', () => [])

// ── Lyrics check for the Library's lyrics mark: a handful of songs per call, read
// here so no file travels to the page. Only MIDI-family files; anything over 5 MB
// or unreadable counts as no lyrics (and isn't retried until it changes). ──────
ipcMain.handle('lyrics:check', async (_e, paths: string[]) => {
  const out: { path: string; size: number; mtime: number; lyrics: boolean }[] = []
  for (const p of Array.isArray(paths) ? paths.slice(0, 50) : []) {
    if (typeof p !== 'string' || !/\.(mid|midi|kar)$/i.test(p)) continue
    try {
      const st = library().info(p)
      if (st) out.push({ path: p, size: st.size, mtime: st.mtime, lyrics: st.size <= 5_000_000 && fileHasLyrics(songBytes(p)) })
    } catch {}
  }
  return out
})

// ── Export to audio: writes the finished file to <library>/Praxiano/Exports,
// never over an existing one (wx: two exports at once can't collide either)
ipcMain.handle('export:save', async (_e, songPath: string, libraryFolder: string | null, fileName: string, bytes: Uint8Array) => {
  if (/\.(mid|midi|kar)$/i.test(fileName)) {
    return library().write(join(library().root(), 'Recordings', basename(fileName)), bytes)
  }
  const dir = exportsDir(null, app.getPath('music'))
  await mkdir(dir, { recursive: true })
  // The name arrives from the renderer: one plain name inside dir, never a path.
  const base = safeExportBaseName(dir, fileName)
  for (let tries = 0; tries < 50; tries++) {
    const name = nextFreeName(new Set(await readdir(dir)), base)
    const path = join(dir, name)
    try { await writeFile(path, bytes, { flag: 'wx' }); return path }
    catch (e: any) { if (e?.code !== 'EEXIST') throw e }
  }
  throw new Error('no free file name in Exports')
})

ipcMain.handle('fs:loadMidiFromPath', async (_e, filePath: string) => {
  try {
    const path = library().info(filePath)?.path
    if (!path) return null
    return { fileName: basename(path), filePath: path, base64: songBytes(path).toString('base64') }
  } catch { return null }
})
ipcMain.handle('fs:getCachedImport', (_e, source: string, path: string) => {
  const original = library().info(source), cached = library().info(path)
  return original && cached && cached.mtime >= original.mtime ? songBytes(path).toString('base64') : null
})
ipcMain.handle('fs:writeCachedImport', (_e, path: string, base64: string) => {
  library().write(path, Buffer.from(base64, 'base64'), true)
  appendFileLogEvent(path, { type: 'import', timestamp: Date.now(), summary: 'Imported and converted to MIDI' })
})
ipcMain.handle('fs:copyMidiToLibrary', (_e, source: string) => library().importFile(source, chooseImport))

// ── Library folder management — create/rename/delete/move, all scoped to
// libraryFolder. `Demo` and `Praxiano` are reserved: never renamed, deleted, or
// used as a move destination. ──────────────────────────────────────────────
function isProtectedFolderName(name: string): boolean {
  const n = name.toLowerCase()
  return n === 'demo' || n === 'praxiano'
}

// ── Narrower than isProtectedFolderName — for FILES inside a protected
// folder, not the folder itself. "Praxiano" isn't actually one well-known
// folder: getPraxianoOutputDir() creates one beside every source file, so
// literally every saved version lives inside a folder named "Praxiano". Using
// isProtectedFolderName for file-level checks blocked renaming/moving any
// version ever saved. Demo is genuinely read-only bundled content and stays
// blocked; Praxiano is the user's own generated output and shouldn't be. ───────
function isReadOnlyFolderName(name: string): boolean {
  return name.toLowerCase() === 'demo'
}

function taken(path: string) { return library().folderExists(path) || !!library().info(path) }
// Finds a collision-free name for `libraryFolder/<baseName>` (or its "(2)" etc. variants).
async function uniqueFolderName(libraryFolder: string, baseName: string): Promise<string> {
  let name = baseName
  let counter = 2
  while (taken(join(libraryFolder, name))) {
    name = `${baseName} (${counter})`
    counter++
  }
  return name
}

// Real subfolder names at libraryFolder root (one level) — includes empty folders,
// unlike the file-derived grouping the renderer builds from scanMidiFolder results.
ipcMain.handle('fs:listLibraryFolders', (_e, libraryFolder: string) => library().directories().filter(p => dirname(p) === libraryFolder).map(p => basename(p)))

ipcMain.handle('fs:createLibraryFolder', async (_e, libraryFolder: string, name: string) => {
  const baseName = basename(name).trim() || 'New Folder'
  const finalName = await uniqueFolderName(libraryFolder, baseName)
  library().folder(join(libraryFolder, finalName))
  return finalName
})

ipcMain.handle('fs:renameLibraryFolder', async (_e, libraryFolder: string, oldName: string, newName: string) => {
  if (isProtectedFolderName(oldName) || isProtectedFolderName(newName)) {
    return { ok: false, reason: 'protected' }
  }
  const oldPath = join(libraryFolder, basename(oldName))
  const baseName = basename(newName).trim() || oldName
  const finalName = await uniqueFolderName(libraryFolder, baseName)
  const newPath = join(libraryFolder, finalName)

  const oldFiles = library().files(oldPath).map(f => f.path)
  const pairs = oldFiles.map(f => ({ oldPath: f, newPath: join(newPath, f.slice(oldPath.length + 1)) }))
  library().move(pairs, oldPath, newPath)
  return { ok: true, name: finalName, pairs }
})

// Renames a single library file in place (same folder). Used by the File
// info popup's artist/song swap. Refuses protected-folder files, same rule
// as every other organize action.
ipcMain.handle('fs:renameLibraryFile', async (_e, filePath: string, newName: string) => {
  if (isReadOnlyFolderName(basename(dirname(filePath)))) return { ok: false, reason: 'protected' }
  const dir = dirname(filePath)
  const finalName = basename(newName).trim()
  if (!finalName) return { ok: false, reason: 'empty' }
  const newPath = join(dir, finalName)
  if (newPath === filePath) return { ok: true, newPath }
  if (taken(newPath)) return { ok: false, reason: 'exists' }
  try {
    library().move([{ oldPath: filePath, newPath }])
    appendFileLogEvent(newPath, { type: 'rename', timestamp: Date.now(), summary: `Renamed from "${basename(filePath)}" to "${finalName}"` })
    return { ok: true, newPath }
  } catch {
    return { ok: false, reason: 'error' }
  }
})

ipcMain.handle('fs:deleteLibraryFolder', async (_e, libraryFolder: string, name: string) => {
  if (isProtectedFolderName(name)) return { ok: false, reason: 'protected' }
  const target = join(libraryFolder, basename(name))
  try {
    if (!library().removeFolder(target)) return { ok: false, reason: 'not-empty' }
    return { ok: true }
  } catch {
    return { ok: false, reason: 'error' }
  }
})

// Moves files (by absolute source path) into libraryFolder/destFolderName, or
// library root if destFolderName is null. Per-file try/catch — one failure
// doesn't abort the batch. Returns only the {oldPath,newPath} pairs that succeeded.
ipcMain.handle('fs:moveLibraryFiles', async (
  _e, filePaths: string[], libraryFolder: string, destFolderName: string | null,
) => {
  if (destFolderName && isProtectedFolderName(destFolderName)) return []
  const destDir = destFolderName ? join(libraryFolder, basename(destFolderName)) : libraryFolder

  const results: { oldPath: string; newPath: string }[] = []
  for (const srcPath of filePaths) {
    if (resolve(dirname(srcPath)) === resolve(destDir) || isReadOnlyFolderName(basename(dirname(srcPath)))) continue
    try {
      const origName = basename(srcPath)
      const ext      = extname(origName)
      const stem     = origName.slice(0, origName.length - ext.length)
      let destName   = origName
      let destPath   = join(destDir, destName)
      let counter    = 2
      while (taken(destPath)) {
        destName = `${stem} (${counter})${ext}`
        destPath = join(destDir, destName)
        counter++
      }
      library().move([{ oldPath: srcPath, newPath: destPath }])
      results.push({ oldPath: srcPath, newPath: destPath })
    } catch { /* skip this file, continue with the rest */ }
  }
  for (const { newPath } of results) {
    appendFileLogEvent(newPath, { type: 'moved', timestamp: Date.now(), summary: destFolderName ? `Moved to "${destFolderName}"` : 'Moved to library root' })
  }
  return results
})

ipcMain.handle('dialog:saveFile', async (_e, opts: { defaultPath: string; filters: any[] }) => {
  const result = await saveDialog({ defaultPath: opts.defaultPath, filters: opts.filters })
  return result.canceled ? null : result.filePath
})

ipcMain.handle('editor:save', async (_e, payload: {
  filePath: string
  outputPath: string
  includedTracks: { index: number; newProgram: number; name?: string; color?: string; splitHand?: 'L' | 'R'; visible?: boolean; showOnKeyboard?: boolean; muted?: boolean }[]
  mergeGroups: number[][]
  // Mixer values saved in the same version (the save badge's Save all)
  mixer?: { index: number; volume: number; pan: number; chorus: number; reverb: number }[]
  rhMaxFingers?: number
  lhMaxFingers?: number
  // ── Tempo/Key fold-in — set only when the Playback Editor's "Save Tempo
  // & Key changes" toggle is on and BPM/transpose are dirty; same fields
  // tempoKey:save takes below, folded into this write so one Save & Reload
  // click mints exactly one _PRAXIANO_vN instead of two. ─────────────────────
  bpmRatio?: number
  transposeSemitones?: number
  finalKey?: { semitone: number; isMinor: boolean }
  // the Lesson arranger, on a song whose hands nobody approved yet: the saved
  // version keeps "not checked yet", so its hands are listened to and
  // approved before it's a lesson, whatever its tracks are called (17. 12.)
  handsUnchecked?: boolean
  // the Lesson arranger: tracks whose long notes are chopped into short ones,
  // saved as held notes (src/utils/choppedNotes.ts)
  joinChopped?: number[]
}) => {
  try {
    if (!payload.filePath) return { ok: false, message: t`No source file loaded` }
    const midi = readMidi(songBytes(payload.filePath))

    // ── Restore any hand tags the file already carries — name-suffix (whole-
    // track) or PRAXIANO_HAND_MAP (mixed-track, now possibly with a parallel
    // handSource RLE channel) — BEFORE any split/merge/re-tag logic below
    // runs. Without this, every save recomputed hands from scratch and
    // silently discarded any manual correction already embedded in the file
    // (Note Editor's own save round-trips this fine; this is the Playback
    // Editor's separate Split/Merge/Save path, which never read the file's
    // own hints at all). Indexed by raw array position, not a `.index`
    // field — @tonejs/midi's Track has none; `parsed.trackIndex` was written
    // by this same save handler's `includedInOrder` positions, which is
    // exactly the array order a fresh read of an Praxiano-saved file has. ─────
    for (let i = 0; i < midi.tracks.length; i++) {
      const hand = nameHandFromSuffix(midi.tracks[i].name)
      if (!hand) continue
      for (const note of midi.tracks[i].notes) { (note as any).hand = hand; (note as any).handConfidence = RESTORED_CONFIDENCE }
    }
    for (const meta of ((midi.header as any).meta ?? [])) {
      if (typeof meta.text !== 'string') continue
      const parsed = parseHandMapMeta(meta.text, index => midi.tracks[index]?.notes.length)
      if (!parsed) continue
      const track = midi.tracks[parsed.trackIndex]
      if (!track || parsed.hands.length !== track.notes.length) continue
      const apply = handsToRestore(parsed) // a stale hint keeps only manual corrections
      track.notes.forEach((note: any, i: number) => {
        if (!apply[i]) return
        note.hand = parsed.hands[i]
        note.handConfidence = RESTORED_CONFIDENCE
        if (parsed.sources) note.handSource = parsed.sources[i]
      })
    }

    // ── assignHandsRespectingManual — a manually-corrected note (handSource
    // 'manual') keeps its tag untouched; assignHands() only ever runs on
    // whatever's left. Returns hands/sources in the same order as `notes`,
    // so callers can zip them back onto whichever note array they came from. ──
    const isManualNote = (n: any): boolean => n.handSource === 'manual' && !!n.hand
    // A raw track as the hand engine's pairing reads it: the name written in
    // the file, its channel and instrument family.
    const handTrackOf = (rawIdx: number) => {
      const t = midi.tracks[rawIdx] as any
      return { name: t.name ?? '', channel: t.channel ?? -1, group: getGMGroup(t.instrument?.number ?? 0, t.channel === 9), notes: t.notes as any[] }
    }
    const assignHandsRespectingManual = (notes: any[]): { hands: Hand[]; sources: ('computed' | 'manual')[] } => {
      const isManual = isManualNote
      const computed = notes.filter(n => !isManual(n))
      const { assignments } = assignHands(computed, { rhMaxFingers: payload.rhMaxFingers, lhMaxFingers: payload.lhMaxFingers })
      const handByNote = new Map<any, Hand>()
      for (const n of notes) if (isManual(n)) handByNote.set(n, n.hand)
      for (const a of assignments) handByNote.set(a.note, a.hand)
      return {
        hands: notes.map(n => handByNote.get(n)!),
        sources: notes.map(n => isManual(n) ? 'manual' : 'computed'),
      }
    }

    const noteTrackIndices: number[] = []
    midi.tracks.forEach((t, i) => { if (t.notes.length > 0) noteTrackIndices.push(i) })

    // Chopped notes joined part by part, before any merge: merged first, a held
    // note of one part would swallow another part's stroke on the same key.
    let joined = 0
    const joinedTracks = new Set<number>()
    for (const i of payload.joinChopped ?? []) {
      const track = midi.tracks[noteTrackIndices[i]]
      if (!track) continue
      joined += joinChopped(track.notes as any[])
      joinedTracks.add(noteTrackIndices[i])
    }

    // ── Where it lands (saveOutputPath): a track deleted, split or merged, or
    // tempo / key saved with it, is a new version; instruments, colours,
    // names, shown / lights / mute and the Mixer save into the same file. ────
    const keptTracks = new Set(payload.includedTracks.map(it => it.index)).size
    const changesMusic = keptTracks < noteTrackIndices.length
      || payload.mergeGroups.length > 0
      || joined > 0
      || payload.includedTracks.some(it => it.splitHand)
      || (payload.bpmRatio !== undefined && payload.bpmRatio !== 1)
      || !!payload.transposeSemitones
    const outputPath = saveOutputPath(payload.filePath, changesMusic)

    // Mixer values, written the same way mixer:save does, before any track moves
    for (const ch of payload.mixer ?? []) {
      const track = midi.tracks[noteTrackIndices[ch.index]]
      if (!track) continue
      for (const [cc, value] of [[7, ch.volume], [10, ch.pan / 2 + 0.5], [91, ch.reverb], [93, ch.chorus]] as const) {
        ;(track.controlChanges as any)[cc] = []
        track.addCC({ number: cc, value: Math.max(0, Math.min(1, value)), time: 0 })
      }
    }

    const handsByRawIdx = new Map<number, Hand[]>()
    const sourcesByRawIdx = new Map<number, ('computed' | 'manual')[]>()

    // ── Staged hand-splits — a track carrying one or two `splitHand` entries
    // gets partitioned via the same hand-assignment engine the old standalone
    // "editor:split" IPC used, but folded into this one save instead of its
    // own separate disk write. This is what makes split a staged edit like
    // merge/color/instrument reassignment: nothing hits disk until Save &
    // Reload, and the whole session becomes exactly one _PRAXIANO_vN. ──────────
    const splitByOrigin = new Map<number, { L?: typeof payload.includedTracks[0]; R?: typeof payload.includedTracks[0] }>()
    for (const it of payload.includedTracks) {
      if (!it.splitHand) continue
      const entry = splitByOrigin.get(it.index) ?? {}
      entry[it.splitHand] = it
      splitByOrigin.set(it.index, entry)
    }
    // rawIdx of the newly-appended RH track, keyed by origin editor index —
    // only set when BOTH hands survived as separate output tracks; when only
    // RH was kept, its notes replace the origin track in place instead.
    const rhRawIdxByOrigin = new Map<number, number>()

    for (const [edIdx, halves] of splitByOrigin) {
      const origRaw = noteTrackIndices[edIdx]
      if (origRaw === undefined) continue
      const srcTrack = midi.tracks[origRaw]
      const { hands } = assignHandsRespectingManual(srcTrack.notes)
      const lhNotes = srcTrack.notes.filter((n: any, i: number) => hands[i] === 'L')
      const rhNotes = srcTrack.notes.filter((n: any, i: number) => hands[i] === 'R')
      const origName = srcTrack.name || 'Piano'
      const sourceOf = (n: any): 'computed' | 'manual' => (n as any).handSource === 'manual' ? 'manual' : 'computed'

      if (halves.L && halves.R) {
        srcTrack.notes.splice(0)
        lhNotes.forEach(n => srcTrack.notes.push(n))
        srcTrack.name = halves.L.name || withHandSuffix(origName, 'L')
        if (halves.L.newProgram >= 0 && (srcTrack as any).channel !== 9) srcTrack.instrument.number = halves.L.newProgram
        handsByRawIdx.set(origRaw, srcTrack.notes.map(() => 'L' as Hand))
        sourcesByRawIdx.set(origRaw, srcTrack.notes.map(sourceOf))

        const rhTrack = midi.addTrack()
        rhTrack.name = halves.R.name || withHandSuffix(origName, 'R')
        rhTrack.instrument.number = halves.R.newProgram >= 0 ? halves.R.newProgram : srcTrack.instrument.number
        rhNotes.forEach(n => rhTrack.notes.push(n))
        const rhRaw = midi.tracks.length - 1
        rhRawIdxByOrigin.set(edIdx, rhRaw)
        handsByRawIdx.set(rhRaw, rhTrack.notes.map(() => 'R' as Hand))
        sourcesByRawIdx.set(rhRaw, rhTrack.notes.map(sourceOf))
      } else if (halves.L) {
        srcTrack.notes.splice(0)
        lhNotes.forEach(n => srcTrack.notes.push(n))
        srcTrack.name = halves.L.name || withHandSuffix(origName, 'L')
        if (halves.L.newProgram >= 0 && (srcTrack as any).channel !== 9) srcTrack.instrument.number = halves.L.newProgram
        handsByRawIdx.set(origRaw, srcTrack.notes.map(() => 'L' as Hand))
        sourcesByRawIdx.set(origRaw, srcTrack.notes.map(sourceOf))
      } else if (halves.R) {
        srcTrack.notes.splice(0)
        rhNotes.forEach(n => srcTrack.notes.push(n))
        srcTrack.name = halves.R.name || withHandSuffix(origName, 'R')
        if (halves.R.newProgram >= 0 && (srcTrack as any).channel !== 9) srcTrack.instrument.number = halves.R.newProgram
        handsByRawIdx.set(origRaw, srcTrack.notes.map(() => 'R' as Hand))
        sourcesByRawIdx.set(origRaw, srcTrack.notes.map(sourceOf))
      }
    }

    // ── Resolve every included row to its final raw track index — split
    // halves route through rhRawIdxByOrigin/origin above, everything else is
    // a plain noteTrackIndices lookup. ─────────────────────────────────────
    const resolved = payload.includedTracks.map(it => {
      const raw = it.splitHand === 'R' && rhRawIdxByOrigin.has(it.index)
        ? rhRawIdxByOrigin.get(it.index)!
        : noteTrackIndices[it.index]
      return { raw, entry: it }
    }).filter((r): r is { raw: number; entry: typeof payload.includedTracks[0] } => r.raw !== undefined)

    const includedSet = new Set(resolved.map(r => r.raw))

    // Instrument reassignment — split entries already handled above.
    for (const it of payload.includedTracks) {
      if (it.splitHand) continue
      const orig = noteTrackIndices[it.index]
      if (orig === undefined) continue
      const track = midi.tracks[orig]
      if (track && it.newProgram >= 0 && (track as any).channel !== 9) {
        track.instrument.number = it.newProgram
      }
    }

    // Merge — collects each merged group's combined notes into one stream and
    // runs them through the same hand-assignment engine that backs split and
    // hand-colored rendering (src/utils/handAssignment.ts), instead of the
    // merge simply concatenating notes with no hand awareness at all.
    for (const group of (payload.mergeGroups ?? [])) {
      if (group.length < 2) continue
      const idxs = group.map(i => noteTrackIndices[i]).filter((i): i is number => i !== undefined && includedSet.has(i))
      if (idxs.length < 2) continue
      // Merging the two staves of one instrument: the staves already say
      // which hand plays what, so that's what the merged track keeps. Any
      // other merge becomes one part, and its hands are worked out as one.
      const groupTracks = idxs.map(i => handTrackOf(i))
      const pairs = findStavePairs(groupTracks)
      const staffHand = new Map<any, Hand>()
      if (idxs.length === 2 && pairs.length === 1) {
        for (const a of assignHandsByTrack(groupTracks, { rhMaxFingers: payload.rhMaxFingers, lhMaxFingers: payload.lhMaxFingers }, isManualNote)) staffHand.set(a.note, a.hand)
      }
      const base = midi.tracks[idxs[0]]
      for (let i = 1; i < idxs.length; i++) {
        base.notes.push(...midi.tracks[idxs[i]].notes)
        includedSet.delete(idxs[i])
      }
      // one key struck once: parts doubling each other in unison become one note
      dropUnisons(base.notes as any[])
      // a chopped note whose pieces were shared out between two hands is whole again
      if (idxs.some(i => joinedTracks.has(i))) joinChopped(base.notes as any[])

      if (staffHand.size > 0) {
        handsByRawIdx.set(idxs[0], base.notes.map((n: any) => isManualNote(n) ? n.hand : staffHand.get(n)!))
        sourcesByRawIdx.set(idxs[0], base.notes.map((n: any) => isManualNote(n) ? 'manual' : 'computed'))
        continue
      }
      const { hands, sources } = assignHandsRespectingManual(base.notes)
      handsByRawIdx.set(idxs[0], hands)
      sourcesByRawIdx.set(idxs[0], sources)
    }

    // Surviving output tracks in file order — shared by both meta-injection
    // blocks below (their outIdx numbering must match, it's what the parser's
    // ParsedTrack.index will be on reimport). Raw indices are unique array
    // positions into midi.tracks (appended split/RH tracks always sort last),
    // so a numeric sort reproduces file order without needing noteTrackIndices,
    // which doesn't cover newly-appended tracks.
    const includedInOrder = Array.from(includedSet).sort((a, b) => a - b)

    // ── Hand-tag every surviving keyboard-group track the split/merge logic
    // above didn't already tag — this is what makes "keep one track, hand-
    // colored" (Stage 4) persist through an ordinary save, not just a merge:
    // every piano/chromatic/organ track gets the same assignHands() pass and
    // export hint, using the classification midiParser.ts uses on reimport
    // so the two sides agree on what counts as "keyboard-group".
    // Instrument by instrument, like the parser: two tracks that are one
    // instrument's staves take their hands from the staves (tagging each
    // staff on its own split the right hand's staff across both hands).
    const toTag = includedInOrder.filter(rawIdx => {
      if (handsByRawIdx.has(rawIdx)) return false
      const track = midi.tracks[rawIdx]
      const isDrum = (track as any).channel === 9
      if (isDrum || track.notes.length === 0) return false
      return KEYBOARD_GROUPS.has(getGMGroup(track.instrument?.number ?? 0, isDrum))
    })
    const tagged = new Map<any, Hand>()
    for (const a of assignHandsByTrack(toTag.map(handTrackOf), { rhMaxFingers: payload.rhMaxFingers, lhMaxFingers: payload.lhMaxFingers }, isManualNote)) tagged.set(a.note, a.hand)
    for (const rawIdx of toTag) {
      const notes = midi.tracks[rawIdx].notes
      handsByRawIdx.set(rawIdx, notes.map((n: any) => isManualNote(n) ? n.hand : tagged.get(n)!))
      sourcesByRawIdx.set(rawIdx, notes.map((n: any) => isManualNote(n) ? 'manual' : 'computed'))
    }

    // ── Inject PRAXIANO_TRACK_NAME / PRAXIANO_TRACK_COLOR text meta-events for each
    // output track that carries one — name/color now travel directly on each
    // includedTracks entry (see `resolved` above) instead of separate side
    // maps, so split halves (whose editor row isn't a plain noteTrackIndices
    // position) resolve the same way as every other row. Without this, a name
    // edit or color picked in the popover only ever lived in the renderer's
    // store — save+reload silently discarded it back to the file default. ───
    const rawToEntry = new Map(resolved.map(r => [r.raw, r.entry]))
    const existingMeta = (midi.header as any).meta ?? []
    ;(midi.header as any).meta = existingMeta.filter((m: any) =>
      !(typeof m.text === 'string' && (
        m.text.startsWith('PRAXIANO_TRACK_NAME:') || m.text.startsWith('PRAXIANO_TRACK_COLOR:') ||
        m.text.startsWith('PRAXIANO_TRACK_VISIBLE:') || m.text.startsWith('PRAXIANO_TRACK_KEYBOARD:') ||
        m.text.startsWith('PRAXIANO_TRACK_MUTED:')
      ))
    )
    includedInOrder.forEach((rawIdx, outIdx) => {
      const entry = rawToEntry.get(rawIdx)
      if (entry?.name) (midi.header as any).meta.push({ type: 'text', text: `PRAXIANO_TRACK_NAME:${outIdx}:${entry.name}`, ticks: 0 })
      if (entry?.color) (midi.header as any).meta.push({ type: 'text', text: `PRAXIANO_TRACK_COLOR:${outIdx}:${entry.color}`, ticks: 0 })
      if (entry?.visible !== undefined) (midi.header as any).meta.push({ type: 'text', text: `PRAXIANO_TRACK_VISIBLE:${outIdx}:${entry.visible ? 1 : 0}`, ticks: 0 })
      if (entry?.showOnKeyboard !== undefined) (midi.header as any).meta.push({ type: 'text', text: `PRAXIANO_TRACK_KEYBOARD:${outIdx}:${entry.showOnKeyboard ? 1 : 0}`, ticks: 0 })
      // Mute is kept, not a reason to leave a track out (removing = unticking Include)
      if (entry?.muted !== undefined) (midi.header as any).meta.push({ type: 'text', text: `PRAXIANO_TRACK_MUTED:${outIdx}:${entry.muted ? 1 : 0}`, ticks: 0 })
    })

    // A split here is Praxiano's guess at the hands: not ready to practise until
    // someone checks and approves it (src/utils/handMetadata.ts, 3. 12.)
    if (payload.handsUnchecked || payload.includedTracks.some(it => it.splitHand)) {
      ;(midi.header as any).meta = setHandsUnchecked((midi.header as any).meta ?? [], true)
    }

    // ── Inject hand-assignment export hint for every tagged track ─────────────
    // Homogeneous track (every note the same hand) → " (RH)"/" (LH)" name
    // suffix. Mixed track → PRAXIANO_HAND_MAP RLE text meta. Neither is real MIDI
    // clef data — see src/utils/handMetadata.ts.
    if (handsByRawIdx.size > 0) {
      const existingMeta = (midi.header as any).meta ?? []
      ;(midi.header as any).meta = existingMeta.filter(
        (m: any) => !(typeof m.text === 'string' && m.text.startsWith('PRAXIANO_HAND_MAP:'))
      )
      includedInOrder.forEach((rawIdx, outIdx) => {
        const hands = handsByRawIdx.get(rawIdx)
        if (!hands) return
        const sources = sourcesByRawIdx.get(rawIdx)
        const track = midi.tracks[rawIdx]
        const hint = buildHandExportHint(outIdx, track.name, hands.map((h, i) => ({ hand: h, handSource: sources?.[i] })))
        track.name = hint.name
        if (hint.meta) (midi.header as any).meta.push(hint.meta)
      })
    }

    // Remove excluded
    noteTrackIndices.filter(i => !includedSet.has(i)).sort((a, b) => b - a).forEach(i => midi.tracks.splice(i, 1))

    // ── Tempo/Key fold-in — same math as tempoKey:save below (scale every
    // tempo event by bpmRatio, shift every non-drum note by
    // transposeSemitones, stamp PRAXIANO_KEY since @tonejs/midi's own key-
    // signature encoder silently drops it on any re-save). Runs after
    // exclusion so it only touches tracks actually being written. ──────────
    if (payload.bpmRatio && payload.bpmRatio !== 1) {
      if (midi.header.tempos.length === 0) {
        midi.header.tempos.push({ bpm: 120 * payload.bpmRatio, ticks: 0 } as any)
      } else {
        for (const t of midi.header.tempos) t.bpm = t.bpm * payload.bpmRatio
      }
    }
    if (payload.transposeSemitones) {
      for (const track of midi.tracks) {
        if (track.channel === 9) continue
        for (const note of track.notes) {
          note.midi = Math.max(0, Math.min(127, note.midi + payload.transposeSemitones))
        }
      }
    }
    if (payload.finalKey) {
      ;((midi.header as any).meta ??= []).push({
        type: 'text', ticks: 0,
        text: `PRAXIANO_KEY:${payload.finalKey.semitone}:${payload.finalKey.isMinor ? 'minor' : 'major'}`,
      })
    }

    // ── Build a human-readable summary of what this save actually changed,
    // for the embedded PRAXIANO_HISTORY entry — this handler covers renames,
    // recolors, splits, merges, and an optional tempo/key fold-in, so no
    // single fixed message fits every save. ──────────────────────────────
    const editSummaryParts: string[] = []
    if (payload.mergeGroups.length > 0) editSummaryParts.push(`${payload.mergeGroups.length} track merge(s)`)
    const splitCount = payload.includedTracks.filter(t => t.splitHand).length
    if (splitCount > 0) editSummaryParts.push('hand split')
    if (joined > 0) editSummaryParts.push('chopped notes joined')
    const renamedCount = payload.includedTracks.filter(t => t.name).length
    if (renamedCount > 0) editSummaryParts.push(`${renamedCount} track rename(s)`)
    if (payload.bpmRatio && payload.bpmRatio !== 1) editSummaryParts.push('tempo change')
    if (payload.transposeSemitones) editSummaryParts.push('transpose')
    const editSummary = editSummaryParts.length > 0 ? `Playback Editor: ${editSummaryParts.join(', ')}` : 'Playback Editor save'
    ;((midi.header as any).meta ??= []).push({
      type: 'text', ticks: 0,
      text: historyMetaText({ type: 'editor', timestamp: Date.now(), summary: editSummary }),
    })

    const outBuf = Buffer.from(midiBytes(midi))
    library().write(outputPath, outBuf, true)
    carryPracticeHistory(payload.filePath, outputPath)

    // ── Return file data so the renderer can reload inline ────────────────────
    const fileName = outputPath.split(/[\\/]/).pop() ?? outputPath
    return { ok: true, message: t`Saved: ${fileName}`, filePath: outputPath, fileName, base64: outBuf.toString('base64') }
  } catch (e: any) {
    return { ok: false, message: e?.message ?? t`Save failed` }
  }
})

// ── Mixer Console — persist per-channel volume/pan/reverb/chorus into the file ──
// Flattens each CC to a single static value at time 0 (the mixer UI never
// represented automation, only one value per channel), writes through the same
// _PRAXIANO_vN versioning as editor:save, and logs one changelog entry.
ipcMain.handle('mixer:save', async (_e, payload: {
  filePath: string
  channels: { index: number; volume: number; pan: number; chorus: number; reverb: number }[]
}) => {
  try {
    if (!payload.filePath) return { ok: false, message: t`No source file loaded` }
    const midi = readMidi(songBytes(payload.filePath))

    const noteTrackIndices: number[] = []
    midi.tracks.forEach((t, i) => { if (t.notes.length > 0) noteTrackIndices.push(i) })

    const setStaticCC = (rawIdx: number, ccNumber: number, value: number) => {
      const track = midi.tracks[rawIdx]
      ;(track.controlChanges as any)[ccNumber] = []
      track.addCC({ number: ccNumber, value, time: 0 })
    }

    for (const ch of payload.channels) {
      const rawIdx = noteTrackIndices[ch.index]
      if (rawIdx === undefined) continue
      setStaticCC(rawIdx, 7,  Math.max(0, Math.min(1, ch.volume)))
      setStaticCC(rawIdx, 10, Math.max(0, Math.min(1, ch.pan / 2 + 0.5)))
      setStaticCC(rawIdx, 91, Math.max(0, Math.min(1, ch.reverb)))
      setStaticCC(rawIdx, 93, Math.max(0, Math.min(1, ch.chorus)))
    }

    ;((midi.header as any).meta ??= []).push({
      type: 'text', ticks: 0,
      text: historyMetaText({
        type: 'mixer', timestamp: Date.now(),
        summary: `Mixer: volume/pan/reverb/chorus changed on ${payload.channels.length} channel(s)`,
      }),
    })

    // the Mixer never changes the music: the same edit file (saveOutputPath)
    const outputPath = saveOutputPath(payload.filePath, false)

    const outBuf = Buffer.from(midiBytes(midi))
    library().write(outputPath, outBuf, true)
    carryPracticeHistory(payload.filePath, outputPath)

    const fileName = outputPath.split(/[\\/]/).pop() ?? outputPath
    return { ok: true, message: t`Saved: ${fileName}`, filePath: outputPath, fileName, base64: outBuf.toString('base64') }
  } catch (e: any) {
    return { ok: false, message: e?.message ?? t`Save failed` }
  }
})

// ── Tempo/Key save — bakes the session's BPM and transpose changes into a
// real new _PRAXIANO_vN copy, same versioning convention as every other save
// here. Tempo: every existing tempo event scaled by bpmRatio (current bpm /
// the file's original bpm) — preserves rubato shape instead of flattening
// to one constant BPM. Transpose: every note's own pitch shifted by
// transposeSemitones, skipping drum tracks (channel 9) — a drum note's
// pitch selects which drum sound plays, not a musical pitch, so shifting it
// would swap instruments instead of transposing anything. ──────────────────
ipcMain.handle('tempoKey:save', async (_e, payload: {
  filePath: string; bpmRatio: number; transposeSemitones: number; summary: string
  finalKey?: { semitone: number; isMinor: boolean }
}) => {
  try {
    if (!payload.filePath) return { ok: false, message: t`No source file loaded` }
    const midi = readMidi(songBytes(payload.filePath))

    if (payload.bpmRatio !== 1) {
      if (midi.header.tempos.length === 0) {
        // No explicit tempo event — file was playing at the implicit 120
        // default. Scaling an empty array is a silent no-op, so add one.
        midi.header.tempos.push({ bpm: 120 * payload.bpmRatio, ticks: 0 } as any)
      } else {
        for (const t of midi.header.tempos) t.bpm = t.bpm * payload.bpmRatio
      }
    }
    if (payload.transposeSemitones !== 0) {
      for (const track of midi.tracks) {
        if (track.channel === 9) continue
        for (const note of track.notes) {
          note.midi = Math.max(0, Math.min(127, note.midi + payload.transposeSemitones))
        }
      }
    }
    // The key-signature meta event's own name string is what
    // @tonejs/midi's ENCODER uses to reconstruct it — but verified
    // directly (round-tripping an UNCHANGED file through .toArray() alone,
    // no transpose involved) that its encoder has its own bug and drops
    // the value entirely, regardless of what's written into `.key` first.
    // Not something to fix by writing a "more correct" key.key string —
    // bypass the native encoding altogether with Praxiano's own custom-meta
    // convention (same pattern as PRAXIANO_TRACK_NAME/COLOR), which actually
    // round-trips reliably. midiParser.ts reads this back with priority
    // over the (unreliable) native key signature. Written whenever the
    // current key is known, not just when transposeSemitones !== 0 — a
    // BPM-only save re-encodes the whole file too and would silently
    // drop an existing native key signature the same way otherwise.
    if (payload.finalKey) {
      ;((midi.header as any).meta ??= []).push({
        type: 'text', ticks: 0,
        text: `PRAXIANO_KEY:${payload.finalKey.semitone}:${payload.finalKey.isMinor ? 'minor' : 'major'}`,
      })
    }
    ;((midi.header as any).meta ??= []).push({
      type: 'text', ticks: 0,
      text: historyMetaText({ type: 'tempoKey', timestamp: Date.now(), summary: payload.summary }),
    })

    // tempo or key saved into the song: a new version (saveOutputPath)
    const outputPath = saveOutputPath(payload.filePath, true)

    const outBuf = Buffer.from(midiBytes(midi))
    library().write(outputPath, outBuf, true)
    carryPracticeHistory(payload.filePath, outputPath)

    const fileName = outputPath.split(/[\\/]/).pop() ?? outputPath
    return { ok: true, message: t`Saved: ${fileName}`, filePath: outputPath, fileName, base64: outBuf.toString('base64') }
  } catch (e: any) {
    return { ok: false, message: e?.message ?? t`Save failed` }
  }
})

// ── Chord Transcript PDF generation ───────────────────────────────────────────

// ── Strip trailing M from plain major chord names (CM → C, GM → G) ───────────
function pdfStripMajor(chord: string): string {
  return chord.replace(/^([A-G][b#]?)M$/, '$1')
}

// ── Legend dedup key — strip inversion and trailing M ────────────────────────
// C/E → C,  GM/D → G,  Cm/Eb → Cm.  Used both for legend dedup and
// for consecutive-identical dedup in the bar progression.
function pdfLegendKey(chord: string): string {
  return pdfStripMajor(chord.split('/')[0])
}

// ── Penalise noisy/exotic chord names — mirrors renderer's scoreChord() ──────
const PDF_WEIRD = ['m#5', 'aug', 'No5', 'sus2add', 'add#11', 'add#', 'no5', '#5', 'b6']
function pdfScoreChord(name: string): number {
  let score = name.length
  if (PDF_WEIRD.some(w => name.includes(w))) score += 20
  if (name.includes('/')) score += 5
  return score
}

// ── Pick best root-position chord using WEIRD-penalised scoring ───────────────
function pdfPickBest(matches: string[]): string | null {
  const roots = matches.filter(m => !m.includes('/'))
  const pool = roots.length > 0 ? roots : matches
  return pool.sort((a, b) => pdfScoreChord(a) - pdfScoreChord(b))[0] ?? null
}

// ── Pitch-class names for power chord root identification ─────────────────────
const PDF_PC = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']

// ── Detect chord from a MIDI note cluster ─────────────────────────────────────
// Deduplicates to pitch classes first.
// Power chords (exactly 2 PCs, interval 7) → "{root}5".
// All other 2-PC combinations → null (ambiguous interval).
// 3+ distinct PCs → Chord.detect() with WEIRD-penalised scoring.
function pdfDetectChord(midiNotes: number[]): string | null {
  if (midiNotes.length < 2) return null
  const sorted = [...midiNotes].sort((a, b) => a - b)
  const pcs = [...new Set(sorted.map(m => m % 12))].sort((a, b) => a - b)

  if (pcs.length === 2) {
    const interval = (pcs[1] - pcs[0] + 12) % 12
    if (interval === 7) return `${PDF_PC[pcs[0]]}5`
    return null
  }
  if (pcs.length < 3) return null

  const noteNames = sorted.map(m => Note.fromMidi(m)).filter(Boolean) as string[]
  let matches = Chord.detect(noteNames)
  if (matches.length === 0 && noteNames.length > 3) matches = Chord.detect(noteNames.slice(0, -1))
  if (matches.length === 0) {
    const pcNames = pcs.map(pc => PDF_PC[pc])
    matches = Chord.detect(pcNames)
  }
  if (matches.length === 0) return null
  const best = pdfPickBest(matches)
  return best ? pdfStripMajor(best) : null
}

// ── Convert accidentals in a chord/note name string ───────────────────────────
// flat mode: no-op (tonal already returns flats, Bb always stays Bb per PC10 rule)
// sharp mode: Db→C#, Eb→D#, Gb→F#, Ab→G# — Bb is never converted (PC10 rule)
function pdfConvertAccidentals(text: string, accidentals: string): string {
  if (accidentals !== 'sharp') return text
  return text
    .replace(/Db/g, 'C#')
    .replace(/Eb/g, 'D#')
    .replace(/Gb/g, 'F#')
    .replace(/Ab/g, 'G#')
}

// ── Localize a chord/note name to the user's naming system ───────────────────
// Cannot import renderer's localizeChord — minimal duplicate here.
const PDF_SOLFEGE: Record<string, string> = {
  'C#': 'Do#', 'Db': 'Reb', 'D#': 'Re#', 'Eb': 'Mib',
  'F#': 'Fa#', 'Gb': 'Solb', 'G#': 'Sol#', 'Ab': 'Lab', 'Bb': 'Sib',
  'C': 'Do', 'D': 'Re', 'E': 'Mi', 'F': 'Fa', 'G': 'Sol', 'A': 'La', 'B': 'Si',
}
const PDF_SOLFEGE_KEYS = Object.keys(PDF_SOLFEGE).sort((a, b) => b.length - a.length)

function pdfLocalizeChord(chord: string, noteNaming: string, accidentals: string): string {
  if (!chord) return chord
  let r = pdfConvertAccidentals(chord, accidentals)
  if (noteNaming === 'central-european') {
    r = r.replace(/Bb/g, 'B').replace(/B(?!b)/g, 'H')
    return r
  }
  if (noteNaming === 'solfege') {
    for (const k of PDF_SOLFEGE_KEYS) {
      if (r.startsWith(k)) return PDF_SOLFEGE[k] + r.slice(k.length)
    }
  }
  return r
}

// ── Draw one-octave (C–B) keyboard thumbnail; chord tones filled amber ────────
// englishChordName must be root-position (no slash) for Chord.get() to work.
// Black keys: fixed 4.5pt wide × 11pt tall per spec, no stroke.
// White keys: fill #efefef, stroke #c0c0c0 at 0.2pt.
function drawKeyboardThumbnail(
  doc: InstanceType<typeof PDFDocument>,
  x: number,
  y: number,
  englishChordName: string,
  thumbW: number,
  thumbH: number,
) {
  const WHITE_PCS      = [0, 2, 4, 5, 7, 9, 11]
  const BLACK_PCS      = [1, 3, 6, 8, 10]
  const BLACK_X_FRACS  = [1 / 7, 2 / 7, 4 / 7, 5 / 7, 6 / 7]
  const wKeyW          = thumbW / 7
  const B_KEY_W        = 4.5
  const B_KEY_H        = 11

  const chordInfo = Chord.get(englishChordName)
  const chordPCs  = new Set(
    (chordInfo.notes ?? []).map((n: string) => ((Note.midi(n + '4') ?? 60) % 12))
  )

  // ── White keys ──────────────────────────────────────────────────────────────
  doc.lineWidth(0.2)
  WHITE_PCS.forEach((pc, i) => {
    const lit = chordPCs.has(pc)
    doc.rect(x + i * wKeyW, y, wKeyW - 0.5, thumbH)
      .fillAndStroke(lit ? '#876ae7' : '#efefef', '#c0c0c0')
  })

  // ── Black keys (no stroke — fill only) ──────────────────────────────────────
  BLACK_PCS.forEach((pc, i) => {
    const lit = chordPCs.has(pc)
    const bx  = x + BLACK_X_FRACS[i] * thumbW - B_KEY_W / 2
    doc.rect(bx, y, B_KEY_W, B_KEY_H)
      .fill(lit ? '#876ae7' : '#2a2a2a')
  })
}

// ── transcript:generate IPC handler ──────────────────────────────────────────
ipcMain.handle('transcript:generate', async (_e, midiFilePath: string, noteNaming: string, accidentals: string) => {
  try {
    // ── 1. Parse MIDI ──────────────────────────────────────────────────────────
    const buf = songBytes(midiFilePath)
    const midi = new Midi(buf)
    const tempos = midi.header.tempos.length > 0
      ? midi.header.tempos
      : [{ ticks: 0, bpm: 120 }]
    const timeSigs = midi.header.timeSignatures.length > 0
      ? midi.header.timeSignatures
      : [{ ticks: 0, timeSignature: [4, 4] }]

    const bpm        = tempos[0].bpm
    const [tsNum, tsDen] = timeSigs[0].timeSignature as [number, number]
    const secPerBeat = 60 / bpm
    const secPerBar  = secPerBeat * tsNum

    const keySigs  = (midi.header as any).keySignatures ?? []
    const keyLabel = keySigs.length > 0
      ? `${keySigs[0].key ?? ''} ${keySigs[0].scale ?? ''}`.trim()
      : ''

    // noteNaming 'hidden' falls back to english for PDF display
    const effectiveNaming = noteNaming === 'hidden' ? 'english' : noteNaming

    // ── 2. Collect notes from all non-percussion tracks ────────────────────────
    const allNotes: { midi: number; time: number; duration: number }[] = []
    for (const track of midi.tracks) {
      if ((track.instrument as any).percussion) continue
      for (const note of track.notes) {
        allNotes.push({ midi: note.midi, time: note.time, duration: note.duration })
      }
    }
    allNotes.sort((a, b) => a.time - b.time)

    // ── 3. Cluster notes within 150ms; require ≥150ms max note duration ────────
    // 150ms window groups arpeggiated chords; duration gate filters melodic runs.
    interface RawCluster { time: number; notes: number[]; maxDuration: number }
    const rawClusters: RawCluster[] = []
    for (const note of allNotes) {
      const last = rawClusters[rawClusters.length - 1]
      if (last && note.time - last.time <= 0.150) {
        last.notes.push(note.midi)
        if (note.duration > last.maxDuration) last.maxDuration = note.duration
      } else {
        rawClusters.push({ time: note.time, notes: [note.midi], maxDuration: note.duration })
      }
    }

    // ── 4. Detect chords; filter passing tones and unrecognised clusters ───────
    interface DetectedChord { time: number; chord: string }
    const rawDetected: DetectedChord[] = rawClusters
      .filter(cl => cl.maxDuration >= 0.150)
      .map(cl => ({ time: cl.time, chord: pdfDetectChord(cl.notes) ?? '' }))
      .filter(cl => cl.chord !== '')

    // ── 5. Global dedup — consecutive same root+quality, ignoring inversions ───
    // C → C/E → C/G all collapse to the first C; inversion changes are noise here.
    const deduped: DetectedChord[] = []
    for (const cl of rawDetected) {
      const prevKey = deduped.length > 0 ? pdfLegendKey(deduped[deduped.length - 1].chord) : ''
      if (pdfLegendKey(cl.chord) !== prevKey) deduped.push(cl)
    }

    // ── 6. Compute bar/beat position; localize chord names ────────────────────
    interface GridChord {
      bar:     number  // 1-based
      beatCol: number  // 0-based beat index within bar
      xFrac:   number  // 0–1 proportional position within beat cell
      chord:   string  // localized display name (may include inversion slash)
      chordEn: string  // English root-position key (for Chord.get() in thumbnail)
    }
    const gridChords: GridChord[] = deduped.map(cl => {
      const bar       = Math.floor(cl.time / secPerBar) + 1
      const timeInBar = cl.time - (bar - 1) * secPerBar
      const beatInBar = timeInBar / secPerBeat
      const beatCol   = Math.min(Math.floor(beatInBar), tsNum - 1)
      const xFrac     = Math.max(0, Math.min(1, beatInBar - beatCol))
      return {
        bar, beatCol, xFrac,
        chord:   pdfLocalizeChord(cl.chord, effectiveNaming, accidentals),
        chordEn: pdfLegendKey(cl.chord),
      }
    })

    // ── 7. Build bar→beat map for grid rendering ──────────────────────────────
    const barBeatMap = new Map<number, { beatCol: number; xFrac: number; chord: string }[]>()
    for (const gc of gridChords) {
      if (!barBeatMap.has(gc.bar)) barBeatMap.set(gc.bar, [])
      barBeatMap.get(gc.bar)!.push({ beatCol: gc.beatCol, xFrac: gc.xFrac, chord: gc.chord })
    }

    const totalBars = Math.max(
      barBeatMap.size > 0 ? Math.max(...barBeatMap.keys()) : 1,
      Math.ceil(midi.duration / secPerBar),
    )

    // ── 8. Collect unique legend chords — strip inversion + trailing M, dedup ──
    // Normalize explicitly here: split on '/' (strip inversion), then strip
    // trailing M — e.g. C/E → C, GM/D → G, Hmb6b9/C → Hmb6b9.
    // Keep only first occurrence; thumbnails use the root-position English name.
    const legendKeySet = new Set<string>()
    const legendEn: string[] = []
    for (const gc of gridChords) {
      const base = pdfStripMajor(gc.chordEn.split('/')[0])
      if (!legendKeySet.has(base)) { legendKeySet.add(base); legendEn.push(base) }
    }

    // ── 9. Generate PDF ────────────────────────────────────────────────────────
    const praxianoDir = exportsDir(null, app.getPath('music'))
    await mkdir(praxianoDir, { recursive: true })
    const songName   = basename(midiFilePath).replace(/\.midi?$/i, '')
    const outputPath = join(praxianoDir, `${songName}_CHORD_TRANSCRIPT.pdf`)

    // ── Font directory: project root in dev, resources/ in packaged app ────────
    const fontsDir = app.isPackaged
      ? join(process.resourcesPath, 'fonts')
      : join(app.getAppPath(), 'public', 'fonts')

    await new Promise<void>((resolve, reject) => {
      // ── Page + color constants ───────────────────────────────────────────────
      const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: true })
      const stream = createWriteStream(outputPath)
      doc.pipe(stream)

      const pageW    = doc.page.width    // 595.28
      const pageH    = doc.page.height   // 841.89
      const margin   = 42.52             // 15mm
      const contentW = pageW - margin * 2

      const C_LINE  = '#d0d0dc'   // grid lines, rules, bar/beat labels
      const C_DIM   = '#707088'   // secondary labels, note names, footer
      const C_TEXT  = '#1a1a2a'   // chord names in grid
      const C_HEAD  = '#0f0f12'   // title
      const C_INFO  = '#909090'   // header info line

      // ── Register embedded fonts ──────────────────────────────────────────────
      doc.registerFont('Inter',        join(fontsDir, 'Inter-Regular.ttf'))
      doc.registerFont('Inter-Bold',   join(fontsDir, 'Inter-Bold.ttf'))
      doc.registerFont('Inter-Italic', join(fontsDir, 'Inter-Italic.ttf'))
      doc.registerFont('Mono',         join(fontsDir, 'JetBrainsMono-Regular.ttf'))

      // ── Section 1 — Header ───────────────────────────────────────────────────
      doc.font('Inter-Bold').fontSize(13).fillColor(C_HEAD)
        .text(songName, margin, margin, { width: contentW })

      doc.font('Inter-Italic').fontSize(8).fillColor(C_DIM)
        .text('Praxiano Chord Transcript', margin, doc.y + 3, { width: contentW })

      const infoLine = [
        `Tempo: ${Math.round(bpm)} BPM`,
        keyLabel ? `Key: ${keyLabel}` : null,
        `Time: ${tsNum}/${tsDen}`,
        `${totalBars} bars`,
        `${legendEn.length} unique chords`,
      ].filter(Boolean).join('  ·  ')

      doc.font('Inter').fontSize(7).fillColor(C_INFO)
        .text(infoLine, margin, doc.y + 3, { width: contentW })

      let curY = doc.y + 6
      doc.moveTo(margin, curY).lineTo(margin + contentW, curY)
        .strokeColor(C_LINE).lineWidth(0.3).stroke()
      curY += 8

      // ── Section 2 — Chord Legend ─────────────────────────────────────────────
      doc.font('Inter').fontSize(7).fillColor(C_DIM)
        .text('CHORDS USED IN SONG', margin, curY, { characterSpacing: 0.8 })
      curY = doc.y + 4

      const THUMB_W     = 49.5
      const THUMB_H     = 17.4
      const THUMB_GAP_H = 6
      const THUMB_GAP_V = 8
      const LEG_COLS    = 10
      const LEG_ROW_H   = THUMB_H + 15 + THUMB_GAP_V  // thumbnail + name line + notes line + gap
      const LEG_CELL_W  = THUMB_W + THUMB_GAP_H

      let legRowY = curY

      legendEn.forEach((chordEn, i) => {
        const col = i % LEG_COLS

        // ── Advance to next legend row; page-break if needed ─────────────────
        if (col === 0 && i > 0) {
          legRowY += LEG_ROW_H
          if (legRowY + LEG_ROW_H > pageH - margin - 20) {
            doc.addPage()
            legRowY = margin
          }
        }

        const cx        = margin + col * LEG_CELL_W
        const localName = pdfLocalizeChord(chordEn, effectiveNaming, accidentals)

        drawKeyboardThumbnail(doc, cx, legRowY, chordEn, THUMB_W, THUMB_H)

        // ── Chord name in Mono below thumbnail ──────────────────────────────
        doc.font('Inter-Bold').fontSize(7).fillColor(C_TEXT)
          .text(localName, cx, legRowY + THUMB_H + 2, { width: THUMB_W, align: 'center', lineBreak: false })

        // ── Note names in Inter below chord name ────────────────────────────
        const notesEn    = (Chord.get(chordEn).notes ?? []) as string[]
        const notesLocal = notesEn.map(n => pdfLocalizeChord(n, effectiveNaming, accidentals)).join(' ')
        doc.font('Inter').fontSize(6).fillColor(C_DIM)
          .text(notesLocal, cx, legRowY + THUMB_H + 10, { width: THUMB_W, align: 'center', lineBreak: false })
      })

      curY = legRowY + LEG_ROW_H + 4
      doc.moveTo(margin, curY).lineTo(margin + contentW, curY)
        .strokeColor(C_LINE).lineWidth(0.2).stroke()
      curY += 8

      // ── Section 3 — Bar Grid ─────────────────────────────────────────────────
      const BAR_NUM_W  = 20
      const BEAT_COL_W = (contentW - BAR_NUM_W) / tsNum
      const BEAT_HDR_H = 10

      // ── Draw beat-number header row at a given Y ─────────────────────────────
      function drawBeatHeader(y: number) {
        for (let b = 0; b < tsNum; b++) {
          const bx = margin + BAR_NUM_W + b * BEAT_COL_W
          doc.font('Inter').fontSize(6).fillColor(C_LINE)
            .text(`${b + 1}`, bx, y + 2, { width: BEAT_COL_W, align: 'center', lineBreak: false })
        }
      }

      drawBeatHeader(curY)
      let barRowY = curY + BEAT_HDR_H

      // ── Render each bar row with dynamic height ──────────────────────────────
      for (let bar = 1; bar <= totalBars; bar++) {
        const barChords  = barBeatMap.get(bar) ?? []
        const rowH       = Math.max(20, barChords.length * 11)

        // ── Page break before this row if it won't fit ───────────────────────
        if (barRowY + rowH > pageH - margin - 20) {
          doc.addPage()
          barRowY = margin
          drawBeatHeader(barRowY)
          barRowY += BEAT_HDR_H
        }

        // ── Bar number column separator ──────────────────────────────────────
        doc.moveTo(margin + BAR_NUM_W, barRowY)
          .lineTo(margin + BAR_NUM_W, barRowY + rowH)
          .strokeColor(C_LINE).lineWidth(0.2).stroke()

        // ── Bar number: Mono 7pt, right-aligned, vertically centred ─────────
        doc.font('Mono').fontSize(7).fillColor(C_LINE)
          .text(`${bar}`, margin + 1, barRowY + rowH / 2 - 4,
            { width: BAR_NUM_W - 3, align: 'right', lineBreak: false })

        // ── Beat column separators ───────────────────────────────────────────
        for (let b = 1; b < tsNum; b++) {
          const bx = margin + BAR_NUM_W + b * BEAT_COL_W
          doc.moveTo(bx, barRowY).lineTo(bx, barRowY + rowH)
            .strokeColor(C_LINE).lineWidth(0.2).stroke()
        }

        // ── Place chord names in beat cells ───────────────────────────────────
        // Group chords by beat column for per-cell stacking logic.
        const beatGroups = new Map<number, { xFrac: number; chord: string }[]>()
        for (const bc of barChords) {
          if (!beatGroups.has(bc.beatCol)) beatGroups.set(bc.beatCol, [])
          beatGroups.get(bc.beatCol)!.push({ xFrac: bc.xFrac, chord: bc.chord })
        }

        for (const [beatIdx, cellChords] of beatGroups.entries()) {
          const cellLeft  = margin + BAR_NUM_W + beatIdx * BEAT_COL_W
          const cellRight = cellLeft + BEAT_COL_W
          const midY      = barRowY + rowH / 2 - 4

          // ── Sort left-to-right so overlap check is order-stable ───────────
          const sorted = [...cellChords].sort((a, b) => a.xFrac - b.xFrac)

          // ── Adaptive stacking step: fits all chords in cell height ─────────
          const n    = sorted.length
          const step = n > 1 ? Math.min(9, (rowH - 6 - 8) / (n - 1)) : 0

          // ── Track previous chord's x and text-width for overlap detection ──
          let prevDrawX = Number.NEGATIVE_INFINITY
          let prevTW    = 0

          sorted.forEach((c, ci) => {
            // ── Font size: shrink until chord name fits within beat cell ──────
            let fontSize = 8
            doc.font('Mono').fontSize(fontSize)
            let tw = doc.widthOfString(c.chord)
            if (tw > BEAT_COL_W - 4) { fontSize = 7; doc.fontSize(fontSize); tw = doc.widthOfString(c.chord) }
            if (tw > BEAT_COL_W - 4) { fontSize = 6; doc.fontSize(fontSize); tw = doc.widthOfString(c.chord) }

            // ── Horizontal position: proportional x, clamped to cell ─────────
            const rawX = cellLeft + 2 + c.xFrac * (BEAT_COL_W - 4)
            let drawX  = Math.max(cellLeft + 2, Math.min(rawX, cellRight - tw - 2))

            // ── Anti-overlap: push right if too close to previous chord ───────
            let forceStack = false
            if (ci > 0 && drawX < prevDrawX + prevTW + 3) {
              drawX = Math.min(prevDrawX + prevTW + 3, cellRight - tw - 2)
              // Still overlaps after clamping — apply diagonal stack offset
              if (drawX < prevDrawX + prevTW) {
                forceStack = true
                drawX = Math.min(prevDrawX + 5, cellRight - tw - 2)
              }
            }

            prevDrawX = drawX
            prevTW    = tw

            // ── Vertical position: centre, stack for 3+, or force-stack ──────
            let drawY: number
            if (n > 2 || forceStack) {
              drawY = midY - ci * (forceStack ? 9 : step)
              drawY = Math.max(barRowY + 3, Math.min(barRowY + rowH - 3 - fontSize, drawY))
            } else {
              drawY = midY
            }

            // ── Render with hard right boundary — no overflow ─────────────────
            doc.font('Mono').fontSize(fontSize).fillColor(C_TEXT)
              .text(c.chord, drawX, drawY,
                { width: cellRight - drawX - 1, lineBreak: false })
          })
        }

        // ── Between-row separator — full-bleed, omit after last bar ────────────
        if (bar < totalBars) {
          doc.moveTo(0, barRowY + rowH).lineTo(pageW, barRowY + rowH)
            .strokeColor('#c8c8d8').lineWidth(0.15).stroke()
        }

        barRowY += rowH
      }

      // ── Footer (last page only) ──────────────────────────────────────────────
      const footerY = pageH - margin - 14
      doc.moveTo(margin, footerY - 6).lineTo(margin + contentW, footerY - 6)
        .strokeColor(C_LINE).lineWidth(0.2).stroke()
      doc.font('Inter').fontSize(7).fillColor(C_INFO)
        .text('Created by Praxiano  ·  github.com/SquareBow/praxiano',
          margin, footerY, { width: contentW, align: 'center', lineBreak: false })

      stream.on('finish', () => resolve())
      stream.on('error', reject)
      doc.end()
    })

    return { success: true, path: outputPath }
  } catch (e: any) {
    return { success: false, error: e?.message ?? 'PDF generation failed' }
  }
})

// ── Note Editor save — always the next _PRAXIANO_vN in the source's sibling
// Praxiano/ folder, same silent-auto-version convention as editor:save and
// mixer:save (no save-location dialog — a dialog whose defaultPath folder
// doesn't exist yet can fall back to wherever the OS last had one open,
// e.g. Downloads, silently writing the file to the wrong place). ────────────
ipcMain.handle('noteEditor:save', async (_e, payload: {
  filePath: string; base64: string; summary?: string; newVersion?: boolean
  // Edit the lesson: tempo and key saved in the same version as the notes (7. 12.)
  bpmRatio?: number; transposeSemitones?: number; finalKey?: { semitone: number; isMinor: boolean }
}) => {
  try {
    if (!payload.filePath) return { ok: false, message: t`No source file loaded` }
    const tempoKey = (!!payload.bpmRatio && payload.bpmRatio !== 1) || !!payload.transposeSemitones
    // notes, tempo or key changed: a new version; only hands assigned or confirmed: the same file
    const outputPath = saveOutputPath(payload.filePath, payload.newVersion !== false || tempoKey)

    // Renderer already serialized the edit buffer to bytes — parse it back
    // just to append the PRAXIANO_HISTORY meta-event, same convention as every
    // other save handler here.
    const midi = readMidi(Buffer.from(payload.base64, 'base64'))
    // tempo and key the same way as tempoKey:save below
    if (payload.bpmRatio && payload.bpmRatio !== 1) {
      if (midi.header.tempos.length === 0) midi.header.tempos.push({ bpm: 120 * payload.bpmRatio, ticks: 0 } as any)
      else for (const tp of midi.header.tempos) tp.bpm = tp.bpm * payload.bpmRatio
    }
    if (payload.transposeSemitones) {
      for (const track of midi.tracks) {
        if (track.channel === 9) continue
        for (const note of track.notes) note.midi = Math.max(0, Math.min(127, note.midi + payload.transposeSemitones))
      }
    }
    if (tempoKey && payload.finalKey) {
      const meta = ((midi.header as any).meta ??= []) as any[]
      for (let i = meta.length - 1; i >= 0; i--) if (typeof meta[i].text === 'string' && meta[i].text.startsWith('PRAXIANO_KEY:')) meta.splice(i, 1)
      meta.push({ type: 'text', ticks: 0, text: `PRAXIANO_KEY:${payload.finalKey.semitone}:${payload.finalKey.isMinor ? 'minor' : 'major'}` })
    }
    ;((midi.header as any).meta ??= []).push({
      type: 'text', ticks: 0,
      text: historyMetaText({ type: 'save', timestamp: Date.now(), summary: payload.summary ?? 'Saved' }),
    })
    const buf = Buffer.from(midiBytes(midi))
    library().write(outputPath, buf, true)
    carryPracticeHistory(payload.filePath, outputPath)
    const fileName = outputPath.split(/[\\/]/).pop() ?? ''
    return { ok: true, filePath: outputPath, fileName, base64: buf.toString('base64') }
  } catch (e: any) {
    return { ok: false, message: e?.message ?? t`Save failed` }
  }
})

// ── Native message-box dialog — wraps dialog.showMessageBox for renderer use ──
ipcMain.handle('dialog:messageBox', async (_e, opts: {
  type?: string; buttons: string[]; defaultId?: number; cancelId?: number; message: string; detail?: string
}) => {
  const win = mainWin
  if (!win) return { response: opts.cancelId ?? opts.buttons.length - 1 }
  return dialog.showMessageBox(win, opts as any)
})

// ── App confirm-close — renderer calls this after resolving all pending state ─
// Sets the module-level allowClose flag so the next close event passes through.
ipcMain.handle('app:confirm-close', () => {
  allowClose = true
  mainWin?.close()
})

// ── OS-level fullscreen — toggled by the player ───────────────────────
ipcMain.handle('window:setFullScreen', (_e, value: boolean) => {
  if (process.platform !== 'darwin') mainWin?.setFullScreen(value)
})

// ── Auto-update — GitHub Releases as the update feed (see package.json's
// build.publish). Only Windows gets real auto-update. macOS builds come
// from the same release, but electron-updater can only replace a Mac app
// signed with an Apple Developer ID, and they're only ad-hoc signed.
// Linux builds are community-contributed unofficial binaries — nobody
// controls their provenance or update channel, so pointing
// electron-updater at the official GitHub feed for them would be actively
// wrong (could offer an "update" that doesn't
// match how that binary was built, or silently never fire since community
// builds usually aren't uploaded as electron-updater-recognized artifacts
// at all). Portable builds have no installer/uninstaller for
// electron-updater to work with either. All three fall back to the
// Settings "Check for updates" button just opening the download page for
// a manual look. ─────────────────────────────────────────────────────────────────
// ── Three distinct update modes, decided once here and never re-derived:
//   'auto'   — packaged Windows installer build: electron-updater drives the
//              whole check → download → install flow against the GitHub feed.
//   'store'  — Microsoft Store (MSIX) build: the Store updates the app itself.
//              electron-updater must never run here — it would download the
//              GitHub installer and put a second, non-Store copy beside it
//              (and Store policy forbids an app updating itself). The button
//              opens Praxiano's page in the Store app, with its Update button.
//              Never the website: that would install a second, non-Store copy.
//   'manual' — portable build, macOS/Linux, and dev: no installer for
//              electron-updater to act on, so the button just opens the
//              download page on GitHub (updated with every release).
//              Nothing is ever downloaded in-process; one look at GitHub at
//              launch lights a dot on the button (update:new-version).
// The renderer asks for this ONCE on mount (update:info) and renders the
// button's tooltip + click behavior from it — it never has to click and
// wait to discover which mode it's in. ───────────────────────────────────
const DOWNLOAD_URL = 'https://github.com/MJCopper/Praxiano/releases'
const STORE_PAGE_URL = 'ms-windows-store://pdp/?productid=' + encodeURIComponent(process.env.PRAXIANO_STORE_ID ?? '')
const isPortable = !!process.env.PORTABLE_EXECUTABLE_DIR
const updateMode: 'auto' | 'store' | 'manual' =
  process.windowsStore && process.env.PRAXIANO_STORE_ID ? 'store'
  : app.isPackaged && process.platform === 'win32' && !isPortable && !process.windowsStore && process.env.PRAXIANO_AUTO_UPDATE === '1' ? 'auto' : 'manual'

autoUpdater.autoDownload = true
autoUpdater.autoInstallOnAppQuit = false

function sendUpdateStatus(payload: Record<string, unknown>) {
  mainWin?.webContents.send('update:status', payload)
}

// ── electron-updater errors are huge — a full HTTP dump with every response
// header — and the "no published release yet" case comes through as one of
// those (404 / 406 / "Unable to find latest version on GitHub"). Collapse to
// a single short sentence so the tooltip stays a tooltip, and treat a
// missing-release as a soft "couldn't check" rather than a scary error. ────
function summarizeUpdateError(err: unknown): { state: string; message: string } {
  const raw = (err instanceof Error ? err.message : String(err ?? '')) || t`Update check failed`
  const firstLine = raw.split('\n')[0].trim()
  if (/unable to find latest version|HttpError:\s*4(0[34]|06)|ENOTFOUND|net::ERR|getaddrinfo/i.test(raw)) {
    return { state: 'error', message: t`Couldn't reach the update server — try again later or check the Releases page.` }
  }
  return { state: 'error', message: firstLine.length > 160 ? firstLine.slice(0, 157) + '…' : firstLine }
}

if (updateMode === 'auto') {
  autoUpdater.on('checking-for-update', () => sendUpdateStatus({ state: 'checking' }))
  autoUpdater.on('update-available', (info) => sendUpdateStatus({ state: 'downloading', version: info.version }))
  autoUpdater.on('update-not-available', () => sendUpdateStatus({ state: 'up-to-date' }))
  autoUpdater.on('download-progress', (p) => sendUpdateStatus({ state: 'downloading', percent: p.percent }))
  autoUpdater.on('update-downloaded', (info) => sendUpdateStatus({ state: 'ready', version: info.version }))
  autoUpdater.on('error', (err) => sendUpdateStatus(summarizeUpdateError(err)))
}

// Renderer reads this once to pick the button's tooltip + behavior.
ipcMain.handle('update:info', () => ({ mode: updateMode, downloadUrl: DOWNLOAD_URL }))

ipcMain.handle('update:check', () => {
  // 'manual' mode: the only action is "open the releases page". Keep it in
  // main so the button does exactly one thing regardless of build.
  if (updateMode === 'manual') { void shell.openExternal(DOWNLOAD_URL); return }
  if (updateMode === 'store') { void shell.openExternal(STORE_PAGE_URL); return }
  autoUpdater.checkForUpdates().catch((err) => sendUpdateStatus(summarizeUpdateError(err)))
})

// Builds that can't update themselves still hear about a new release: the
// update button blinks a dot and opens the download page. Silent when offline.
// PRAXIANO_RELEASE_TEST=1.0.0 runs the real check in dev, pretending to be that version.
const LATEST_RELEASE_URL = 'https://api.github.com/repos/MJCopper/Praxiano/releases/latest'
const RELEASE_CHECK_TIMEOUT_MS = 10_000
const releaseTest = app.isPackaged ? undefined : process.env.PRAXIANO_RELEASE_TEST

// Asked by the renderer once it's listening, so a quick answer can't go missing
// Language for the Open/Save windows and messages from this side of the app. The
// PDF transcript stays English: its built-in fonts have no other scripts.
const applyChoice = (choice: string) => {
  let boot = null
  try { boot = bootState(translationsDeps(), bundledTranslations as Snapshot, app.getLocale()) } catch { /* bundled words only */ }
  const { code, catalog } = chooseStartup(choice, app.getLocale(), boot)
  applyLanguage(code, catalog)
}
ipcMain.handle('prefs:client', (_e, legacy: Record<string, unknown>) => {
  const database = practice()
  const previousLanguage = database.pref('language')
  database.importClientPrefs(clientPrefsFrom(legacy))
  const prefs = clientPrefsFrom(database.prefs(clientPrefKeys))
  if (prefs.language !== previousLanguage) applyChoice(prefs.language ?? defaultChoice())
  return prefs
})
ipcMain.handle('language:set', (_e, code: string) => { savePrefs({ language: code }); applyChoice(code) })
// Translations: cached stats and catalogs from SQLite
const translationsDeps = () => ({ fetch, dir: join(app.getPath('userData'), 'translations'), now: Date.now, storage: practice().translations })
ipcMain.on('i18n:boot', (event) => {
  try { event.returnValue = bootState(translationsDeps(), bundledTranslations as Snapshot, app.getLocale()) }
  catch (e) { console.error('i18n:boot failed', e); event.returnValue = { texts: 0, seenReady: [], downloaded: {}, stats: null, fetchedAt: null, remote: null, locale: app.getLocale() } }
})
// Dev Tools > Translations: pretend numbers, memory only; downloads stay in memory while overrides are on
let devTranslations: DevOverrides | null = null
const devDeps = () => devDownloadDeps(translationsDeps(), devTranslations)
ipcMain.handle('i18n:dev', (_e, o: DevOverrides) => { devTranslations = hasDevOverrides(o) ? o : null })
ipcMain.handle('i18n:refresh', (_e, force?: boolean) => refresh(translationsDeps(), !!force, devTranslations))
ipcMain.handle('i18n:download', (_e, code: string) => download(devDeps(), code))
ipcMain.handle('i18n:remember-ready', (_e, codes: string[]) => { if (mayRemember(devTranslations)) rememberReady(translationsDeps(), codes) })

ipcMain.handle('update:new-version', async (): Promise<string | null> => {
  if (updateMode !== 'manual' || !(app.isPackaged || releaseTest)) return null
  try {
    const res = await fetch(LATEST_RELEASE_URL, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Praxiano' },
      signal: AbortSignal.timeout(RELEASE_CHECK_TIMEOUT_MS),
    })
    if (!res.ok) return null
    return newerRelease(releaseTest ?? app.getVersion(), await res.json() as any, downloadEnding(process.platform))
  } catch { return null } // offline: try again next launch
})

ipcMain.handle('update:install', () => {
  if (updateMode !== 'auto') return
  autoUpdater.quitAndInstall()
})

// Microsoft Store review, opened from the rating button.
const STORE_REVIEW_URL = 'ms-windows-store://review/?ProductId=9NJ9Q01P8JQD'
ipcMain.handle('review:available', () => updateMode === 'store')
ipcMain.handle('review:request', async () => {
  if (updateMode !== 'store' || !mainWin || mainWin.isDestroyed()) return 'error'
  // A separate little program opens it, so a failure there can never close
  // Praxiano; its exit code is the answer
  const hwnd = mainWin.getNativeWindowHandle().readBigUInt64LE(0).toString()
  const code = await new Promise<number>((resolve) => {
    execFile(join(nativeDir(), 'praxiano-review.exe'), [hwnd], { windowsHide: true },
      (err) => resolve(err ? (typeof err.code === 'number' ? err.code : 3) : 0))
  })
  const status: string = ['succeeded', 'canceled', 'network-error'][code] ?? 'error'
  // The window couldn't open here: the Store app's review page instead
  if (status === 'error') void shell.openExternal(STORE_REVIEW_URL)
  return status
})

// ── Portable mode: redirect userData to a folder next to the exe ─────────────
// PORTABLE_EXECUTABLE_DIR is injected by electron-builder when running as a
// portable exe. Storing prefs and cache there lets the user copy the exe +
// Praxiano-Data/ folder to any machine and keep their settings intact.
// Must be called before app.whenReady() so getPrefsPath() sees the correct path.
// A fresh Praxiano (Dev Tools › Start fresh) uses its own folder first (freshLaunch.ts)
const dataDir = dataHome(process.env)
if (dataDir) app.setPath('userData', join(dataDir, 'Praxiano-Data'))

// ── Open with Praxiano: a song double-clicked in the system ─────────────────────
// Windows and Linux pass it on the command line; macOS sends open-file, which
// can arrive before the window exists. One copy of Praxiano runs at a time, so a
// second double click hands its song to the open window instead of starting
// another app. The page asks for a song waiting from launch once it is ready
// (openWith:take); after that, songs go straight to it.
let pendingSong: string | null = null
let rendererTakesSongs = false
function openSong(filePath: string | null) {
  if (!filePath || !existsSync(filePath)) return
  if (mainWin && !mainWin.isDestroyed() && rendererTakesSongs) mainWin.webContents.send('app:open-file', filePath)
  else pendingSong = filePath
}
function bringWindowForward() {
  if (!mainWin || mainWin.isDestroyed()) return
  if (mainWin.isMinimized()) mainWin.restore()
  mainWin.focus()
}
// The lock lives in the settings folder: a portable copy or a test copy with its own
// folder runs beside the installed app. npm run dev shares the installed app's folder,
// so it skips the lock rather than closing itself.
const isOnlyCopy = !app.isPackaged || app.requestSingleInstanceLock()
if (!isOnlyCopy) {
  app.quit()
} else {
  app.on('second-instance', (_e, argv, workingDirectory) => {
    bringWindowForward()
    openSong(fileFromArgs(argv, workingDirectory))
  })
  openSong(fileFromArgs(process.argv, process.cwd()))
}
app.on('open-file', (e, filePath) => {
  e.preventDefault()
  bringWindowForward()
  openSong(filePath)
})
ipcMain.handle('openWith:take', () => {
  rendererTakesSongs = true
  const song = pendingSong
  pendingSong = null
  return song
})
// Dev mode: open a file exactly as if the system had sent it
// The trained hand model, always on (6. 12.): the hands a save works out here
// come from it too (handModelReader.ts). The renderer still says so at start.
setHandModelOn(true)
ipcMain.handle('hands:model', (_e, on: boolean) => { setHandModelOn(!!on); if (on) loadHandReads() })

// Keep readings used by the desktop hand model warm in memory.
let handReadsLoaded = false
function loadHandReads(): void {
  if (handReadsLoaded) return
  addReadings(practice().handReadings())
  handReadsLoaded = true
}
ipcMain.handle('handReads:load', () => {
  loadHandReads()
  return { readings: allReadings(), done: practice().handScans() }
})
ipcMain.handle('handReads:add', (_e, readings: StoredReadings, done: string[]) => {
  if (resetting) return
  loadHandReads()
  practice().saveHandCache({ readings, done })
  addReadings(readings)
})
ipcMain.handle('handReads:forget', () => {
  practice().clearHandCache()
  forgetReadings()
})

ipcMain.handle('openWith:simulate', async () => {
  const result = await openDialog({ properties: ['openFile'], filters: [{ name: 'MIDI', extensions: ['mid', 'midi', 'kar'] }] })
  if (!result.canceled && result.filePaths[0]) openSong(result.filePaths[0])
})

// ── Launch ─────────────────────────────────────────────────────────────────
app.whenReady().then(async () => {
  if (!isOnlyCopy) return // the open copy got the song; this one is quitting
  // A first start (no settings file yet) marks both tours as still to show. A copy
  // updated from an earlier version has settings but no mark, and the page counts
  // that as already seen (src/utils/tours.ts), so existing users never get them.
  if (!existsSync(getPrefsPath()) && !practice().hasPrefs()) savePrefs({ tours: { firstLaunch: false, firstSong: false } })
  // after ready: the computer's language isn't known before it
  const language = practice().pref('language')
  applyChoice(typeof language === 'string' ? language : defaultChoice())
  const previousRoot = practice().pref('libraryFolder')
  const legacy = typeof previousRoot === 'string' && isAbsolute(previousRoot)
  const libraryRoot = library().initialize(legacy ? previousRoot : join(app.getPath('userData'), 'Library'), legacy)
  if (previousRoot !== libraryRoot) savePrefs({ libraryFolder: libraryRoot })
  for (const root of [app.getPath('userData')]) {
    await removeBundledDemos(root).catch(error => console.error('[Praxiano] Demo cleanup failed:', error))
  }
  // ── No default menu — this app has its own custom title bar and no menu
  // bar is ever shown, but Electron's built-in default menu (auto-created
  // when none is set) still registers real keyboard accelerators in the
  // background, including View → Zoom In/Out/Actual Size on Ctrl+=/Ctrl+-/
  // Ctrl+0 via Chromium's own zoomLevel. Left alone, that's a second,
  // uncoordinated zoom mechanism fighting the one built below (no step
  // list, no cap, no persistence, no DPR coordination with the piano-roll
  // fix). Nulling it out guarantees there's exactly one zoom path. macOS
  // always shows a menu bar, and Quit and copy/paste in text fields live in
  // it, so there it gets the app and Edit menus — still no View. ──
  Menu.setApplicationMenu(process.platform === 'darwin'
    ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }])
    : null)
  createWindow()
  if (updateMode === 'auto') {
    // Delayed so it doesn't compete with the app's own startup work; silent
    // by design — the UI only shows anything once a real update is found.
    setTimeout(() => { autoUpdater.checkForUpdates().catch(() => {}) }, 5000)
  }
})
// One window: closing it quits, on macOS too — nothing would reopen it from the Dock
app.on('window-all-closed', () => app.quit())
