import { app, dialog, ipcMain } from 'electron'
import { spawn } from 'node:child_process'
import { constants } from 'node:fs'
import { access, copyFile, mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises'
import { delimiter, extname, isAbsolute, join } from 'node:path'

type Mode = 'letters' | 'score' | 'piano' | 'mixed'
const binaries = { mixed:'demucs', ffmpeg:'ffmpeg', letters:'tesseract', score:'audiveris', piano:'basic-pitch' }
export async function locate(mode: keyof typeof binaries) {
  const windows = process.platform === 'win32'
  const name = binaries[mode] + (windows ? '.exe' : '')
  const dirs = (process.env.PATH ?? '').split(delimiter).filter(isAbsolute)
  if (windows && process.env.ProgramFiles) {
    dirs.unshift(join(process.env.ProgramFiles,'Tesseract-OCR'),join(process.env.ProgramFiles,'Audiveris'))
  }
  if (process.platform === 'darwin') dirs.unshift('/Applications/Audiveris.app/Contents/MacOS','/opt/homebrew/bin','/usr/local/bin')
  for (const dir of dirs) {
    const file = join(dir,name)
    try {
      await access(file,constants.X_OK)
      if ((await stat(file)).isFile()) return file
    } catch { /* next installed location */ }
  }
  return null
}

export function installRecognition() {
  const jobs = new Map<number, AbortController>()
  ipcMain.handle('recognition:available', async () => ({
    mixed: !!process.env.PRAXIANO_DEMUCS_REPO && isAbsolute(process.env.PRAXIANO_DEMUCS_REPO) && !!await locate('mixed') && !!await locate('piano'),
    letters: !!await locate('letters'), score: !!await locate('score'), piano: !!await locate('piano'),
  }))
  ipcMain.on('recognition:cancel', e => jobs.get(e.sender.id)?.abort())
  app.on('before-quit', () => jobs.forEach(job => job.abort()))
  ipcMain.handle('recognition:open', async (event, mode: Mode, pages: string) => {
    if (!['letters','piano','score','mixed'].includes(mode)) throw Error('Unknown recognition mode')
    const sender = event.sender
    const id = sender.id
    if (jobs.has(id)) return null
    const controller = new AbortController()
    const abort = () => controller.abort()
    jobs.set(id,controller)
    sender.once('destroyed',abort)
    let temp = ''
    try {
      const exe = await locate(mode==='mixed'?'piano':mode)
      if (!exe) throw Error('Recognition engine unavailable')
      const extensions = mode === 'piano' || mode==='mixed' ? ['wav','mp3','flac','ogg','m4a','mp4','mov','webm'] :
        ['png','jpg','jpeg','tiff','tif','bmp',...(mode === 'score' ? ['pdf'] : [])]
      const {filePaths} = await dialog.showOpenDialog({properties:['openFile'],filters:[{name:'Source', extensions}]})
      if (!filePaths.length || controller.signal.aborted) return null
      const ext = extname(filePaths[0]).toLowerCase()
      if (!extensions.includes(ext.slice(1))) throw Error('Unsupported source')
      temp = await mkdtemp(join(app.getPath('temp'),'praxiano-recognition-'))
      let input = join(temp,'input'+ext)
      await copyFile(filePaths[0],input)
      const execute=(exe:string,args:string[])=>new Promise<void>((resolve,reject) => {
        const child = spawn(exe,args,{windowsHide:true,stdio:'ignore',signal:controller.signal,timeout:600000})
        let failure: Error | undefined
        child.once('error',error=>{failure=error})
        child.once('close',code => code === 0 && !failure ? resolve() : reject(failure ?? Error('Recognition failed')))
      })
      if (mode==='mixed') {
        const model=process.env.PRAXIANO_DEMUCS_REPO
        const demucs=await locate('mixed')
        if (!model || !isAbsolute(model) || !demucs) throw Error('Piano separation unavailable')
        if (controller.signal.aborted) return null
        await execute(demucs,['--repo',model,'-n','htdemucs_6s','--two-stems','piano','-o',temp,input])
        input=join(temp,'htdemucs_6s','input','piano.wav')
        await access(input,constants.R_OK)
      }
      const sheets = pages && /^[1-9]\d{0,3}(-[1-9]\d{0,3})?$/.test(pages) ? ['-sheets',pages] : []
      const args = mode === 'score' ? ['-batch','-export','-output',temp,...sheets,'--',input]
        : mode === 'letters' ? [input,join(temp,'letters'),'--psm','6'] : [temp,input]
      if (controller.signal.aborted) return null
      await execute(exe,args)
      if (controller.signal.aborted) return null
      const suffix = mode === 'score' ? /\.(mxl|musicxml|xml)$/i : mode === 'letters' ? /\.txt$/i : /\.midi?$/i
      const files = (await readdir(temp,{recursive:true})).filter(file => suffix.test(file)).sort()
      if (!files.length) throw Error('No result')
      return await Promise.all(files.map(async name => {
        const path = join(temp!,name)
        if ((await stat(path)).size > 32*1024*1024) throw Error('Result too large')
        return { name, bytes:new Uint8Array(await readFile(path)) }
      }))
    } catch (error) {
      if (controller.signal.aborted) return null
      throw error
    } finally {
      sender.removeListener('destroyed',abort)
      jobs.delete(id)
      if (temp) await rm(temp,{recursive:true,force:true,maxRetries:3}).catch(console.error)
    }
  })
}
