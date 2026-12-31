import { create } from 'zustand'
import type { KeyLight } from '../Keyboard/KeyLights'

// One playfield owns the renderer. DOM siblings register their geometry
// and draw callbacks without subscribing React to the animation clock.
export type Surface = {
  keys: (element: HTMLElement | null, lights: KeyLight[]) => void
}
export const useSurface = create<{ current: Surface | null | undefined }>(() => ({ current: undefined }))
