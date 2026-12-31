import { useRef, useState, type PointerEvent, type ChangeEvent } from 'react'
import { usePlayback } from '../hooks/usePlayback'
import { performanceRevision } from '../practice/practiceMode'
import { useStore } from '../store'

// Preview locally and commit once. In particular, dragging across several
// Wait cues must not create a take for every intermediate position.
export function useSongScrub() {
  const midi = useStore(s => s.midi)
  const position = useStore(s => s.playbackState === 'playing' ? Math.floor(s.currentTime * 10) / 10 : s.currentTime)
  const { beginScrub, seekFromControl } = usePlayback()
  const [preview, setPreview] = useState<number | null>(null)
  const drag = useRef<{ pointer: number; song: typeof midi; revision: number; resume: boolean; time: number } | null>(null)
  function start(e: PointerEvent<HTMLElement>, time = position) {
    if (!midi || e.button !== 0 || drag.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { pointer: e.pointerId, song: midi, revision: performanceRevision(), resume: beginScrub(), time }
    setPreview(time)
  }
  function change(time: number) {
    if (!drag.current) return seekFromControl(time)
    drag.current.time = time
    setPreview(time)
  }
  function move(e: PointerEvent<HTMLElement>, time: number) {
    if (drag.current?.pointer === e.pointerId) change(time)
  }
  function finish(e: PointerEvent<HTMLElement>, time?: number) {
    const gesture = drag.current
    if (!gesture || gesture.pointer !== e.pointerId) return
    drag.current = null
    setPreview(null)
    if (gesture.song === useStore.getState().midi && gesture.revision === performanceRevision())
      seekFromControl(time ?? gesture.time, gesture.resume)
  }
  const time = preview ?? position
  const range = {
    type: 'range', min: 0, max: midi?.duration || 1, step: .01, value: Math.min(time, midi?.duration ?? 0),
    disabled: !midi, onPointerDown: start, onPointerUp: finish, onPointerCancel: finish, onLostPointerCapture: finish,
    onChange: (e: ChangeEvent<HTMLInputElement>) => change(e.target.valueAsNumber),
  } as const
  return { midi, time, range, start, move, finish, seekFromControl }
}
