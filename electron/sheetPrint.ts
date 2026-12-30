import { app, BrowserWindow, ipcMain } from 'electron'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

type Job = { folder: string; count: number; detach?: () => void }
const jobs = new Map<string, Job>()
const remove = async (job: Job) => rm(job.folder, { force: true, recursive: true })

ipcMain.handle('sheet:print-page', async (e, id: string, index: number, bytes: Uint8Array) => {
  if (
    !/^[a-f0-9-]{36}$/.test(id) ||
    !Number.isSafeInteger(index) ||
    index < 0 ||
    !(bytes instanceof Uint8Array) ||
    bytes.length > 16 * 1024 * 1024 ||
    bytes[0] !== 255 ||
    bytes[1] !== 216
  )
    throw Error('Invalid print image')
  const key = e.sender.id + '/' + id
  if (index === 0 && !jobs.has(key)) {
    const job: Job = { folder: await mkdtemp(join(app.getPath('temp'), 'praxiano-sheet-')), count: 0 }
    jobs.set(key, job)
    const cleanup = () => {
      if (jobs.delete(key)) void remove(job).catch(console.error)
    }
    e.sender.once('destroyed', cleanup)
    job.detach = () => e.sender.removeListener('destroyed', cleanup)
  }
  const job = jobs.get(key)
  if (!job || index !== job.count) throw Error('Invalid print sequence')
  await writeFile(join(job.folder, index + '.jpg'), bytes)
  job.count++
})
ipcMain.handle('sheet:print-finish', async (e, id: string, count: number) => {
  const key = e.sender.id + '/' + id
  const job = jobs.get(key)
  if (!job) {
    if (!count) return
    throw Error('Missing print job')
  }
  jobs.delete(key)
  job.detach?.()
  let win: BrowserWindow | undefined
  try {
    if (count === 0) return
    if (count !== job.count) throw Error('Incomplete print job')
    const pages = Array.from({ length: count }, (_, i) => '<img src="' + i + '.jpg">').join('')
    const html =
      '<meta http-equiv="Content-Security-Policy" content="default-src ' +
      "'none'; img-src 'self'; style-src 'unsafe-inline'" +
      '"><title>Praxiano</title><style>@page{size:A4;margin:0}body{margin:0}img{display:block;width:100%;height:99vh;object-fit:contain;break-after:page}img:last-child{break-after:auto}</style>' +
      pages
    const file = join(job.folder, 'score.html')
    await writeFile(file, html)
    win = new BrowserWindow({
      show: false,
      parent: BrowserWindow.fromWebContents(e.sender) ?? undefined,
      webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true },
    })
    await win.loadFile(file)
    await new Promise<void>((resolve, reject) => {
      win!.once('closed', () => reject(Error('Print window closed')))
      win!.webContents.print({ silent: false, pageSize: 'A4', printBackground: true }, (ok, reason) => {
        if (ok || /cancel/i.test(reason)) resolve()
        else reject(Error(reason))
      })
    })
  } finally {
    win?.destroy()
    await remove(job)
  }
})
