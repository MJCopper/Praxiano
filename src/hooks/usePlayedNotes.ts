import { useLiveKeys } from '../store/liveKeys'
import { useEffect, useState } from 'react'
import { readPlayedNotes, keyWentDown, PLAYED_SETTLE_MS, type PlayedNotes } from '../utils/explorerShared'

// ── What you last played on your keyboard, for both Explorers (one rule, see
// explorerShared). Reads the keys a moment after the last one goes down, so a
// rolled chord is read once it's complete; letting go keeps the last reading.
// `listening` off (Explorer closed, minimised, or playing a progression itself)
// forgets it. ────────────────────────────────────────────────────────────────
export function usePlayedNotes(listening: boolean): PlayedNotes | null {
  const [played, setPlayed] = useState<PlayedNotes | null>(null)
  useEffect(() => {
    if (!listening) {
      setPlayed(null)
      return
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    function settle() {
      clearTimeout(timer)
      timer = setTimeout(() => {
        const next = readPlayedNotes(useLiveKeys.getState().midiHeldKeys)
        if (next) setPlayed(prev => prev && prev.notes.join() === next.notes.join() ? prev : next)
      }, PLAYED_SETTLE_MS)
    }
    if (useLiveKeys.getState().midiHeldKeys.size) settle()
    const off = useLiveKeys.subscribe((state, prev) => {
      if (state.midiHeldKeys === prev.midiHeldKeys) return
      if (keyWentDown(prev.midiHeldKeys, state.midiHeldKeys)) settle()
      else clearTimeout(timer)
    })
    return () => { off(); clearTimeout(timer) }
  }, [listening])
  return played
}
