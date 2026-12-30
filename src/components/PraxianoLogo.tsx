import PraxianoMark from './PraxianoMark'

export default function PraxianoLogo({ scale = 1 }: { scale?: number } = {}) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', flexShrink: 0, gap: 6 * scale,
      fontFamily: 'var(--font-logo)', fontSize: 16 * scale, lineHeight: 1,
      fontWeight: 700, letterSpacing: '0.06em', color: 'var(--text-amber)',
    }}>
      <PraxianoMark height={Math.round(28 * scale)} />
      PRAXIANO
    </span>
  )
}
