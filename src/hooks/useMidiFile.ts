import { useStore } from '../store'
import { useCallback } from 'react'
import { openSongFile } from '../utils/songOpen'

export function useMidiFile() {
  const openFileWithError = useCallback(async (onError?: (error: unknown) => void) => {
    try {
      const file = await window.electronAPI.openMidiFile()
      if (file) {
        if (file.filePath) void useStore.getState().notifyLibrarySaved(file.filePath)
        await openSongFile(file.filePath ?? '', async () => file, onError)
      }
    } catch (error) {
      console.error('Failed to pick a MIDI file:', error)
      if (typeof onError === 'function') onError(error)
    }
  }, [])

  return { openFile: useCallback(() => openFileWithError(), [openFileWithError]), openFileWithError }
}
