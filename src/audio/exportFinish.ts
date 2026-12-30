import { finishAndEncode, type FinishJob, type FinishResult } from './exportFinishCore'

export async function finishInBackground(job: FinishJob, progress: (value: number) => void, cancelled: () => boolean): Promise<FinishResult> {
  if (cancelled()) return { kind: 'cancelled' }
  if (typeof Worker === 'undefined') return finishAndEncode(job, progress, cancelled)

  let worker: Worker
  try {
    const { default: WorkerConstructor } = await import('./exportFinishWorkerCtor')
    if (cancelled()) return { kind: 'cancelled' }
    worker = new WorkerConstructor()
  } catch {
    return finishAndEncode(job, progress, cancelled)
  }

  return new Promise<FinishResult>((resolve, reject) => {
    const stop = () => {
      clearInterval(watch)
      worker.terminate()
    }
    const watch = setInterval(() => {
      if (!cancelled()) return
      stop()
      resolve({ kind: 'cancelled' })
    }, 100)
    worker.onmessage = (event: MessageEvent<{ progress: number } | { result: FinishResult } | { error: string }>) => {
      const message = event.data
      if ('progress' in message) {
        if (!cancelled()) progress(message.progress)
        return
      }
      stop()
      if (cancelled()) resolve({ kind: 'cancelled' })
      else if ('result' in message) resolve(message.result)
      else reject(new Error(message.error))
    }
    worker.onerror = event => { stop(); reject(new Error(event.message || 'Audio encoder worker failed')) }
    worker.onmessageerror = () => { stop(); reject(new Error('Could not read the encoded audio')) }
    try {
      // The render is owned by this export. Pass its buffers without making a
      // second copy of the song, including when both channels share a buffer.
      const buffers = [...new Set([job.dry.l.buffer, job.dry.r.buffer])]
      worker.postMessage(job, buffers.filter((buffer): buffer is ArrayBuffer => buffer instanceof ArrayBuffer))
    } catch {
      // Some browser-owned audio buffers can be copied but cannot be detached.
      try { worker.postMessage(job) }
      catch {
        stop()
        finishAndEncode(job, progress, cancelled).then(resolve, reject)
      }
    }
  })
}
