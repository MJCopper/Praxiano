import artwork from '../../assets/Praxiano-Logo.svg?raw'

// The supplied SVG has pixel dimensions only. Give it a scalable viewport
// and isolate its gradient/filter IDs from other instances in the same window.
const mark = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  artwork.replace('<svg ', '<svg viewBox="0 0 1024 1024" '),
)

export default function PraxianoMark({ height, style }: { height: number; style?: React.CSSProperties }) {
  return <img src={mark} alt="" draggable={false} width={height} height={height}
    style={{ display: 'block', flexShrink: 0, ...style }} />
}
