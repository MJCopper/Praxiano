import { useStore } from '../store'
import type { RefObject } from 'react'
import { useSurface } from './PianoRoll/sharedSurface'
import './freePlay.css'

export default function EmptyState({ marker }: { marker: RefObject<HTMLDivElement | null> }) {
  const gpu = useSurface(s => !!s.current)
  const effects = useStore((s) => s.hitEffectsEnabled)
  return (
    <div className="free-play" data-glow={effects}>
      <div ref={marker} className="free-play-trails" data-trail-renderer={gpu ? 'webgl2' : 'cached'} aria-hidden="true" />
    </div>
  )
}
