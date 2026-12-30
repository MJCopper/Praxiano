import { useStore } from '../store'
import type { MidiFileResult, ParsedMidi } from '../types'
import { stop } from '../hooks/usePlayback'
import { base64ToBytes, confirmPendingImportBeforeSwitch, resolveAndTrackImport } from './foreignFormatImport'
import { detectKeyFromTracks, parseKeySignature } from './keyDetection'
import { parseMidiBuffer } from './midiParser'
import { confirmSongAway } from './unsavedPrompt'
import { t } from './i18n'
import { confirmDialog } from './confirmController'
import type { SongOpenResult } from './queueControl'

let latestRequest = 0
export const beginSongOpen = () => ++latestRequest
export const isCurrentSongOpen = (request: number) => request === latestRequest

let confirmation: Promise<unknown> = Promise.resolve()
function confirmInOrder<T>(action: () => Promise<T>): Promise<T> {
  const result = confirmation.then(action)
  confirmation = result.catch(() => {})
  return result
}

export async function openSongFile(
  path: string,
  read: () => Promise<MidiFileResult | null>,
  onError?: (error: unknown) => void,
  request = beginSongOpen(),
): Promise<SongOpenResult> {
  const current = () => isCurrentSongOpen(request)
  try {
    const proceed = await confirmInOrder(async () => {
      if (!current() || !await confirmSongAway(t`Save your changes before opening this file?`, t`Open Without Saving`, t`Save All & Open`) || !current()) return false
      return confirmPendingImportBeforeSwitch(path, current)
    })
    if (!proceed || !current()) return 'cancelled'
    const file = await read()
    if (!current()) return 'cancelled'
    if (!file) return 'failed'
    const resolved = await resolveAndTrackImport(path, file.base64, file.fileName, useStore.getState().libraryFolder, current,
      options => confirmInOrder(() => current() ? confirmDialog(options) : Promise.resolve(1)))
    if (!resolved || !current()) return 'cancelled'
    const bytes = base64ToBytes(resolved.base64)
    const parsed = parseMidiBuffer(bytes.buffer as ArrayBuffer, resolved.fileName, resolved.filePath)
    const signature = (parsed as ParsedMidi & { _keySignature?: { key: number | string; scale: string } })._keySignature
    const key = signature ? parseKeySignature(signature.key, signature.scale) : detectKeyFromTracks(parsed.tracks)
    stop()
    useStore.getState().setPendingImportedFile(resolved.pending)
    useStore.getState().setMidi(parsed, key)
    return 'opened'
  } catch (error) {
    if (!current()) return 'cancelled'
    console.error('[Praxiano] Could not open song:', error)
    onError?.(error)
    return 'failed'
  }
}

export function openSongFromPath(path: string, onError?: (error: unknown) => void, request?: number): Promise<SongOpenResult> {
  return openSongFile(path, () => window.electronAPI.loadMidiFromPath(path), onError, request)
}
