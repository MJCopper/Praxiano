import { usePracticing } from '../../piano/usePianoTransport'
import { useWaiting } from '../../practice/listen'
import { useEffect, useState } from 'react'
import { useStore } from '../../store'
import { meterStats } from '../../utils/frameDiagnostics'

export function FrameMeter() {
  const show = useStore(s => s.showFrameStats)
  return show ? <Readout /> : null
}

function Readout() {
  const [stats, set] = useState(meterStats)
  useEffect(() => {
    const id = window.setInterval(() => { if (!document.hidden) set(meterStats()) }, 500)
    return () => window.clearInterval(id)
  }, [])
  const practice = usePracticing()
  const waiting = useWaiting(s => s.holding)
  const a = stats.attack
  const r = stats.release
  const idle = !stats.lastActive || performance.now() - stats.lastActive > 1200
  return <div data-frame-meter style={{
    position: 'absolute', ...(practice ? { bottom: 4 } : { top: 4 }), left: 4, pointerEvents: 'none', zIndex: 3,
    background: '#000c', color: '#fff', padding: '3px 6px', borderRadius: 4,
    font: '11px/1.35 var(--font-mono)', maxWidth: '95%',
  }}>
    {idle ? (waiting ? 'Waiting for key' : 'Idle') : !stats.updated ? 'Measuring…' : stats.fps + ' FPS · ' + stats.meanMs.toFixed(1) + ' ms avg · ' + stats.worstMs.toFixed(1) + ' ms max'}
    <br />{stats.quality} · {stats.width}×{stats.height} · ↓{stats.reductions}
    <br />Peak ms · late {stats.lateMs.toFixed(1)} · prep {stats.prepareMs.toFixed(1)} · GPU submit {stats.submitMs.toFixed(1)}
    <br />Key update {stats.keyUpdateMs.toFixed(2)} ms{practice && <> · match {stats.matchMs.toFixed(2)} ms</>}
    <br />{stats.notes} notes · {stats.particles} effects · input {stats.inputMs === null ? '—' : stats.inputMs.toFixed(1) + ' ms'}
    {a && <><br />Attack {a.peakMs.toFixed(1)} ms · queue {a.queueMs?.toFixed(1) ?? '—'} · sound {a.soundMs.toFixed(1)} · handler {a.handlerMs.toFixed(1)}</>}
    {r && <><br />Release {r.peakMs.toFixed(1)} ms · queue {r.queueMs?.toFixed(1) ?? '—'} · handler {r.handlerMs.toFixed(1)}</>}
  </div>
}
