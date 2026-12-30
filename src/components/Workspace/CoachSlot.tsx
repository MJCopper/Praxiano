import { create } from 'zustand'

// Keep the quick controls outside note lanes. Full toolbars and standalone
// practice windows without a slot retain the inline controls.
export const useCoachSlot = create<{ host: HTMLDivElement | null }>(() => ({ host: null }))
function attach(host: HTMLDivElement | null) {
  useCoachSlot.setState({ host })
}
export function CoachSlot() {
  return <div className="pf-coach" ref={attach} />
}
