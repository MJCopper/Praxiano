import { OptionBtn } from '../controls'
import { useShareHands, shareMyHands, stopSharing } from '../../../practice/shareHands'

// ── Save hands from the Library (Dev Tools since 20. 12., hidden from players for 2.0):
// the button, what it found, where it went ──
export function ShareHandsPanel() {
  const s = useShareHands()
  const found = s.staves + s.named + s.praxiano
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
      <div style={{ display: 'flex', gap: 'var(--space-1)' }}>
        {s.running
          ? <OptionBtn active={false} onClick={stopSharing}>Stop</OptionBtn>
          : <OptionBtn active={false} onClick={() => { void shareMyHands() }}>Save the hands</OptionBtn>}
      </div>
      {s.running && <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>{`Looking through your Library: ${s.done} of ${s.total} songs, ${found} with two hands so far.`}</div>}
      {!s.running && s.savedTo && (
        <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>
          {`${found} songs saved (${s.praxiano} you prepared in Praxiano, ${s.staves} with two staves, ${s.named} with a track for each hand), ${s.sizeKb} KB:`}
          <div style={{ fontFamily: 'var(--font-mono)', wordBreak: 'break-all', color: 'var(--text-default)' }}>{s.savedTo}</div>
        </div>
      )}
      {!s.running && s.cancelled && <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>Nothing saved.</div>}
      {!s.running && !s.savedTo && !s.cancelled && s.total > 0 && found === 0 && <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>No song in your Library has its piano as two hands yet.</div>}
    </div>
  )
}
