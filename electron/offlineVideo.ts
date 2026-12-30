import { app, ipcMain } from 'electron'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { exportsDir } from './exportName'
import { locate } from './recognition'

interface Job {
  frame: (pixels: Uint8Array) => Promise<void>
  finish: () => Promise<string>
  cancel: () => void
}
export function installOfflineVideo(library: () => string | null) {
  const jobs = new Map<number, Job>()
  ipcMain.handle('video:available',async () => !!await locate('ffmpeg'))
  ipcMain.handle('video:start',async ({sender}, width:number, fps:number, wav?:Uint8Array) => {
    const id = sender.id
    const exe = await locate('ffmpeg')
    if (!exe || ![640,1280,1920].includes(width) || ![24,30,60].includes(fps) || jobs.has(id)) throw Error('Cannot start renderer')
    const root = exportsDir(library(),app.getPath('music'))
    await mkdir(root,{recursive:true})
    const temp = await mkdtemp(join(app.getPath('temp'),'praxiano-video-'))
    const output = join(root,'Piano-' + randomUUID() + '.webm')
    const sound = join(temp,'sound.wav')
    try {
      if (wav) await writeFile(sound,wav)
      const height = width*9/16
      if (sender.isDestroyed() || jobs.has(id)) throw Error('Renderer unavailable')
      const child = spawn(exe, ['-v','error','-n','-f','rawvideo','-pix_fmt','rgba','-s',width+'x'+height,
        '-framerate',String(fps),'-i','pipe:0',...(wav ? ['-f','wav','-i',sound,'-c:a','libopus'] : ['-an']),
        '-c:v','libvpx-vp9','-pix_fmt','yuv420p','-row-mt','1','-speed','5','-crf','26','-b:v','0',output],
        {windowsHide:true,stdio:['pipe','ignore','ignore']})
      let finishing = false, cancelled = false
      const cancel = () => { cancelled = true; child.kill() }
      sender.once('destroyed', cancel)
      child.stdin.on('error',cancel)
      child.once('error',cancel)
      const closed = new Promise<boolean>(resolve => child.once('close',code => {
        const ok = code === 0 && finishing && !cancelled
        jobs.delete(id)
        sender.removeListener('destroyed',cancel)
        void rm(temp,{force:true,recursive:true,maxRetries:3}).catch(console.error)
        if (!ok) void rm(output,{force:true}).catch(console.error)
        resolve(ok)
      }))
      jobs.set(id,{
        cancel,
        frame: pixels => new Promise<void>((resolve,reject) => {
          if (pixels.byteLength !== width*height*4 || finishing || !child.stdin.writable) return reject(Error('Invalid frame'))
          child.stdin.write(pixels,error => error ? reject(error) : resolve())
        }),
        async finish() {
          finishing = true
          child.stdin.end()
          if (!await closed) throw Error('Encoding failed')
          return output
        },
      })
    } catch (error) { await rm(temp,{recursive:true,force:true}); throw error }
  })
  ipcMain.handle('video:frame',({sender},pixels:Uint8Array) => {
    const job = jobs.get(sender.id)
    if (!job) throw Error('Video job ended')
    return job.frame(pixels)
  })
  ipcMain.handle('video:finish',({sender}) => {
    const job = jobs.get(sender.id)
    if (!job) throw Error('Video job ended')
    return job.finish()
  })
  ipcMain.on('video:cancel',({sender}) => jobs.get(sender.id)?.cancel())
  app.on('before-quit',() => jobs.forEach(job => job.cancel()))
}
