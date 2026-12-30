import { useEffect, useRef } from 'react'
import { useStore } from '../store'
import { runTrustScan } from '../utils/tempoTrustScan'
import { analyzeBuffer, analyzeParsed } from '../utils/tempoTrustAnalyze'
import { songKey } from '../utils/songIdentity'

function b64ToBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out.buffer
}

// ── Library background scan (Settings → Tempo warnings). Restarts whenever
// the Library list changes; a newer run cancels the older one. Never runs
// while a song is playing. See utils/tempoTrustScan.ts. ─────────────────
export function useTempoTrustScan() {
  const enabled = useStore((s) => s.tempoWarningsEnabled)
  const files = useStore((s) => s.libraryFiles)
  useEffect(() => {
    if (!enabled || !files.length || !window.electronAPI?.statFiles) return
    let alive = true
    const S = () => useStore.getState()
    runTrustScan(files.map(f => f.path), {
      stat: (paths) => window.electronAPI.statFiles(paths),
      read: async (p) => { const r = await window.electronAPI.loadMidiFromPath(p); if (!r) throw new Error('unreadable'); return b64ToBuffer(r.base64) },
      keyOf: songKey,
      analyze: analyzeBuffer,
      getIndex: () => S().libraryTrustIndex,
      getCache: () => S().tempoTrustCache,
      getCorrection: (key) => S().tempoCorrections[key] ?? null,
      setEntry: (path, stat, key, result) => S().setTrustEntry(path, stat, key, result),
      isActive: () => alive && S().tempoWarningsEnabled,
      isBusy: () => S().playbackState === 'playing',
      pause: (ms) => new Promise(r => setTimeout(r, ms)),
    }).catch(() => {})
    return () => { alive = false }
  }, [enabled, files])
}

// ── Open song: judged ~300 ms after it loads or its beat grid changes (a kept
// Tap Tempo). Never during a tap session (the old verdict is dropped, so the
// light can't flash back after a Keep) and never while playing (no hitch). ─
export function useCurrentTempoTrust() {
  const enabled = useStore((s) => s.tempoWarningsEnabled)
  const midi = useStore((s) => s.midi)
  const key = useStore((s) => s.songKey)
  const tapping = useStore((s) => !!s.tapSession)
  const playing = useStore((s) => s.playbackState === 'playing')
  const last = useRef<{ midi: NonNullable<typeof midi>; key: string; result: ReturnType<typeof analyzeParsed> } | null>(null)
  useEffect(() => { if (tapping) useStore.getState().setCurrentTrust(null) }, [tapping])
  useEffect(() => {
    if (last.current?.midi !== midi) last.current = null
    if (!enabled || !midi || !key || tapping || playing) return
    const id = setTimeout(() => {
      const s = useStore.getState()
      if (s.midi !== midi || s.songKey !== key || !s.tempoWarningsEnabled || s.tapSession || s.playbackState === 'playing') return
      const cached = last.current
      if (cached?.midi === midi && cached.key === key) {
        if (s.currentTrust !== cached.result) s.setCurrentTrust(cached.result)
        return
      }
      const result = analyzeParsed(midi)
      last.current = { midi, key, result }
      s.setCurrentTrust(result)
      s.setTrustEntry(null, null, key, result)
    }, 300)
    return () => clearTimeout(id)
  }, [enabled, midi, key, tapping, playing])
}
