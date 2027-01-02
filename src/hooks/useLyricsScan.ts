import { useWaiting } from '../practice/waitState'
import { useEffect } from 'react'
import { useStore } from '../store'
import { runLyricsScan } from '../utils/lyricsScan'

export function useLyricsScan() {
  const files = useStore((s) => s.libraryFiles)
  useEffect(() => {
    const api = window.electronAPI
    if (!api?.checkLyrics) return
    let alive = true
    const S = () => useStore.getState()
    runLyricsScan(files, {
      check: (ps) => api.checkLyrics(ps),
      save: lyricSongs => {
        const previous = S().lyricSongs
        if (previous.size === lyricSongs.size) {
          let same = true
          for (const path of lyricSongs) if (!previous.has(path)) { same = false; break }
          if (same) return
        }
        useStore.setState({ lyricSongs })
      },
      isActive: () => alive,
      isBusy: () => document.hidden || S().playbackState === 'playing' || useWaiting.getState().holding,
      pause: (ms) => new Promise(r => setTimeout(r, ms)),
    }).catch(() => {})
    return () => { alive = false }
  }, [files])
}
