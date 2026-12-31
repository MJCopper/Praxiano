import { useLayoutEffect, useRef } from 'react'
import { keyboardMoved } from './keyboardGeometry'

// This node owns placement only. Moving the host keeps key subscriptions,
// pressed notes, labels and pointer targets together through a mode change.
export function KeyboardOutlet({ host }: { host: HTMLDivElement }) {
  const outlet = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const parent = outlet.current!
    parent.appendChild(host)
    keyboardMoved()
    return () => { if (host.parentNode === parent) host.remove() }
  }, [host])
  return <div ref={outlet} style={{ display: 'contents' }} />
}
