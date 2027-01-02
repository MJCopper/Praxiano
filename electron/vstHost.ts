import { windowsDriver } from '../src/audio/windowsDriver'
import { vstMidiCommand } from './vstMidiCommand'
import { app, ipcMain } from 'electron'
import { spawn, execFile, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join, basename } from 'node:path'
import { createHash } from 'node:crypto'
import { createInterface } from 'node:readline'

export function installVstHost(executable: string, environment: () => NodeJS.ProcessEnv) {
  const available = () => process.platform === 'win32' && existsSync(executable)
  const catalog = new Map<string, string>()
  let running: ChildProcessWithoutNullStreams | undefined
  let discovery: Promise<void> | undefined
  let scanning: Promise<{ id:string; name:string }[]> | undefined
  let generation = 0

  async function walk(folder: string, depth = 0) {
    if (depth > 12) return
    for (const item of await readdir(folder, { withFileTypes:true }).catch(() => [])) {
      if (item.isSymbolicLink()) continue
      const path = join(folder, item.name)
      if (/\.vst3$/i.test(item.name)) {
        const hash = createHash('sha256').update(path.toLowerCase()).digest('hex')
        catalog.set('vst3:' + hash, path)
      } else if (item.isDirectory()) await walk(path, depth + 1)
    }
  }
  async function discover() {
    const roots = [process.env.CommonProgramFiles, process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA,'Programs','Common')]
    for (const dir of roots) if (dir) await walk(join(dir,'VST3'))
  }
  async function scan() {
    await (discovery = discover())
    const result: { id:string; name:string }[] = []
    for (const [id, path] of catalog) {
      const name = await new Promise<string>(resolve => {
        execFile(executable, ['probe',path], { timeout:12000, windowsHide:true, maxBuffer:65536, encoding:'utf8' },
          (error,stdout) => resolve(error ? '' : /^[A-Z]+_NAME (.+)$/m.exec(stdout)?.[1]?.trim() ?? ''))
      })
      if (name) result.push({ id,name })
    }
    return result.sort((a,b) => a.name.localeCompare(b.name))
  }
  let closing = Promise.resolve()
  function close() {
    generation++
    const child = running
    running = undefined
    if (!child) return closing
    closing = new Promise<void>(resolve => child.once('close', () => resolve()))
    child.stdin.end('quit\n')
    const timer = setTimeout(() => child.kill(),3000)
    child.once('exit', () => clearTimeout(timer))
    return closing
  }
  ipcMain.handle('vst:release',close)
  ipcMain.handle('vst:available',available)
  ipcMain.handle('vst:scan',() => {
    if (!available()) return []
    return scanning ??= scan().finally(() => { scanning = undefined })
  })
  ipcMain.handle('vst:open', async (event, id: string, driver: unknown) => {
    if (!available() || typeof id !== 'string') return null
    const released = close()
    const token = generation
    await released
    await (discovery ??= discover())
    const path = catalog.get(id)
    if (!path || token !== generation || event.sender.isDestroyed()) return null
    const child = spawn(executable, ['host',path,join(app.getPath('userData'),'Instruments',id.slice(5)),windowsDriver(driver)], { windowsHide:true, env: environment() })
    running = child
    const sender = event.sender
    const disconnect = () => { if (running === child) close() }
    sender.once('destroyed',disconnect)
    sender.once('render-process-gone',disconnect)
    child.stdin.on('error', () => { if (running === child) child.kill() })
    child.stderr.resume()
    return new Promise<string | null>(resolve => {
      const timer = setTimeout(() => { disconnect(); resolve(null) },30000)
      const lines = createInterface({ input:child.stdout })
      lines.on('line',line => {
        if (line.startsWith('PRAXIANO_DEVICE ') && running === child && !sender.isDestroyed())
          sender.send('vst:device', id, line.slice('PRAXIANO_DEVICE '.length, 512))
        const latency=/^[A-Z]+_LATENCY (-?\d+)$/.exec(line)
        if (latency && running===child && !sender.isDestroyed()) sender.send('vst:latency',id,Number(latency[1]))
        if (!/^[A-Z]+_READY$/.test(line) || running !== child) return
        clearTimeout(timer)
        resolve(basename(path).replace(/\.vst3$/i,''))
      })
      child.on('error',disconnect)
      child.once('close', () => {
        clearTimeout(timer)
        sender.removeListener('destroyed',disconnect)
        sender.removeListener('render-process-gone',disconnect)
        if (running === child) {
          running = undefined
          if (!sender.isDestroyed()) sender.send('vst:exit',id)
        }
        resolve(null)
      })
    })
  })
  ipcMain.on('vst:command',(_event,command: unknown) => {
    if (command === 'close') { close(); return }
    if (!running?.stdin.writable) return
    if (command === 'editor' || command === 'save' || command === 'device') running.stdin.write(command + '\n')
    else {
      const line = vstMidiCommand(command)
      if (line) running.stdin.write(line)
    }
  })
  app.on('before-quit',close)
}
