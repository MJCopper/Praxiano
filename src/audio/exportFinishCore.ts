import { encodeMp3, encodeWav, finishAudio, MIN_USABLE_PEAK, type Stereo } from './exportEncode'

export type FinishResult =
  | { kind: 'audio'; bytes: Uint8Array }
  | { kind: 'silent' }
  | { kind: 'quiet'; peak: number }
  | { kind: 'cancelled' }

export interface FinishJob {
  dry: Stereo
  duration: number
  format: 'mp3' | 'wav'
}

export async function finishAndEncode(job: FinishJob, progress: (value: number) => void, cancelled: () => boolean): Promise<FinishResult> {
  if (cancelled()) return { kind: 'cancelled' }
  const audio = finishAudio(job.dry, job.duration)
  if (!audio.l.length) return { kind: 'silent' }
  if (audio.peak < MIN_USABLE_PEAK) return { kind: 'quiet', peak: audio.peak }
  const bytes = job.format === 'wav' ? encodeWav(audio) : await encodeMp3(audio, progress, cancelled)
  return cancelled() ? { kind: 'cancelled' } : { kind: 'audio', bytes }
}

