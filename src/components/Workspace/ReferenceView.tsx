import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../../store'
import { getNoteName } from '../../utils/noteNames'
import { t } from '../../utils/i18n'

function Letters() {
  const midi = useStore((s) => s.midi)
  const tracks = useStore((s) => s.tracks)
  const practice = useStore((s) => s.practiceActive)
  const naming = useStore((s) => s.noteNaming)
  const accidental = useStore((s) => s.accidentals)
  const cues = useMemo(() => {
    const groups = new Map<number, Set<number>>()
    for (const track of midi?.tracks ?? []) {
      const state = tracks.find((s) => s.index === track.index)
      if (!state || state.isDrum || (practice ? !state.practicePart : state.muted)) continue
      for (const n of track.notes) {
        const at = Math.round(n.time * 1000)
        const notes = groups.get(at) ?? new Set<number>()
        notes.add(n.midi)
        groups.set(at, notes)
      }
    }
    return [...groups].sort(([a], [b]) => a - b)
  }, [midi, tracks, practice])
  const at = useStore((s) => {
    let lo = 0,
      hi = cues.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (cues[mid][0] <= s.currentTime * 1000 + 1) lo = mid + 1
      else hi = mid
    }
    return Math.max(0, lo - 1)
  })
  return (
    <div className="ws-letters">
      {!cues.length && t`No playable notes`}
      {cues.slice(at, at + 8).map(([time, notes], i) => (
        <span key={time} aria-current={i === 0 ? 'step' : undefined}>
          {[...notes]
            .sort((a, b) => a - b)
            .map((note) => (
              <span key={note}>
                {getNoteName(note, naming === 'hidden' ? 'english' : naming, accidental)}
                <sub>{Math.floor(note / 12) - 1}</sub>
              </span>
            ))}
        </span>
      ))}
    </div>
  )
}

function Video() {
  const video = useRef<HTMLVideoElement>(null)
  const [file, select] = useState<File>()
  const [failed, error] = useState(false)
  useEffect(() => {
    const el = video.current
    if (!file || !el) return
    const url = URL.createObjectURL(file)
    el.src = url
    function sync() {
      if (!el || !Number.isFinite(el.duration) || el.seeking) return
      const time = Math.min(el.duration, useStore.getState().currentTime)
      if (Math.abs(time - el.currentTime) > 1 / 30) el.currentTime = time
    }
    el.addEventListener('loadedmetadata', sync)
    el.addEventListener('seeked', sync)
    const unsubscribe = useStore.subscribe((s, p) => {
      if (s.currentTime !== p.currentTime) sync()
    })
    return () => {
      unsubscribe()
      el.removeEventListener('loadedmetadata', sync)
      el.removeEventListener('seeked', sync)
      el.removeAttribute('src')
      el.load()
      URL.revokeObjectURL(url)
    }
  }, [file])
  return (
    <div className="ws-video">
      <label>
        {t`Video reference`}{' '}
        <input
          type="file"
          accept="video/*"
          onChange={(e) => {
            error(false)
            select(e.target.files?.[0])
          }}
        />
      </label>
      {failed && <span role="alert">{t`Could not read video`}</span>}
      <video ref={video} muted playsInline onError={() => error(true)} />
    </div>
  )
}

export function ReferenceView({ view }: { view: 'keyboard' | 'letters' | 'video' }) {
  const song = useStore((s) => s.midi?._filePath)
  return (
    <div className="ws-reference">
      {view === 'letters' ? <Letters /> : view === 'video' ? <Video key={song} /> : null}
    </div>
  )
}
