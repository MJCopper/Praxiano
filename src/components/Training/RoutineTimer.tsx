import { create } from 'zustand'
import { useEffect, useState } from 'react'
import { useMidiSettings } from '../../store/midiSettings'
import { useStore } from '../../store'
import { useTraining } from '../../practice/training'
import { usePractice } from '../../practice/practiceMode'
import { changeBlock, type Block } from '../../store/curriculum'
import { t } from '../../utils/i18n'
const empty = { end: 0, remaining: 0, label: '', id: '' }
const useTimer = create(() => empty)
function pause() {
  const { id, end } = useTimer.getState()
  if (!end) return
  const remaining = Math.max(0, end - performance.now())
  useTimer.setState({ end: 0, remaining })
  if (id) void changeBlock(id, { left: remaining }, false)
}
export function dismissTimer() {
  pause()
  useTimer.setState(empty)
}
export function startBlock(minutes: number, label: string, block?: Block) {
  dismissTimer()
  const ms = block?.left ?? minutes * 60000
  useTimer.setState({ end: ms ? performance.now() + ms : 0, remaining: ms, label, id: block?.id ?? '' })
  if (block) void changeBlock(block.id, { left: ms }, ms > 0)
}
export function RoutineTimer() {
  const { end, remaining, label, id } = useTimer()
  const [, tick] = useState(0)
  useEffect(() => {
    const hide = () => {
      if (document.hidden) pause()
    }
    const off = useMidiSettings.subscribe((s, p) => {
      if (
        s.devices !== p.devices &&
        p.devices.some((d) => d.connected && !s.devices.some((x) => x.key === d.key && x.connected))
      )
        pause()
    })
    const exit = usePractice.subscribe((s, p) => {
      if (!s.active && p.active) pause()
    })
    const close = useTraining.subscribe((s, p) => {
      if (!s.open && p.open && !usePractice.getState().active) pause()
    })
    const change = useStore.subscribe((s, p) => {
      if (s.midi !== p.midi) pause()
    })
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', pause)
    window.addEventListener('praxiano-background', pause)
    return () => {
      off()
      exit()
      close()
      change()
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', pause)
      window.removeEventListener('praxiano-background', pause)
    }
  }, [])
  useEffect(() => {
    if (!end) return
    let last = performance.now()
    const timer = setInterval(() => {
      const now = performance.now()
      if (now >= end) {
        pause()
        return
      }
      if (id && now - last >= 5000) {
        last = now
        void changeBlock(id, { left: end - now })
      }
      tick((n) => n + 1)
    }, 500)
    return () => clearInterval(timer)
  }, [end, id])
  if (!label) return null
  const ms = end ? Math.max(0, end - performance.now()) : remaining
  const seconds = Math.ceil(ms / 1000)
  function resume(duration: number) {
    useTimer.setState({ end: performance.now() + duration, remaining: duration })
    if (id) void changeBlock(id, { left: duration }, true)
  }
  return (
    <div className="training-row course-clock">
      <span data-hint={label}>{label}</span>
      {seconds ? (
        <button onClick={() => (end ? pause() : resume(ms))}>
          {end ? 'Ⅱ' : '▶'} {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
        </button>
      ) : (
        <>
          <span role="status">{t`Time reached`}</span>
          <button onClick={() => resume(60000)}>+1 min</button>
        </>
      )}
      {id && (
        <button
          onClick={() => {
            dismissTimer()
            void changeBlock(id, { status: 'done', left: 0 }, false)
          }}
        >{t`Done`}</button>
      )}
      <button aria-label={t`End timer`} onClick={dismissTimer}>
        ×
      </button>
    </div>
  )
}
