import { finishAndEncode, type FinishJob } from './exportFinishCore'

const worker = self
worker.onmessage = async ({ data }: MessageEvent<FinishJob>) => {
  try {
    const result = await finishAndEncode(data, progress => worker.postMessage({ progress }), () => false)
    if (result.kind === 'audio') worker.postMessage({ result }, { transfer: [result.bytes.buffer] })
    else worker.postMessage({ result })
  } catch (error) {
    worker.postMessage({ error: error instanceof Error ? error.message : String(error) })
  }
}
