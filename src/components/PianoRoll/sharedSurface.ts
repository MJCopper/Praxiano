import { create } from 'zustand'
import type { KeyLight } from '../Keyboard/KeyLights'
import type { GpuWaterfall } from './GpuWaterfall'

// One playfield owns the renderer. DOM siblings register their geometry
// and draw callbacks without subscribing React to the animation clock.
export type TrailDraw = (gpu: GpuWaterfall, now: number, glow: number, width: number, height: number,
                         screenHeight: number, rebuild: boolean) => boolean
export type Surface = {
  keys: (element: HTMLElement | null, lights: KeyLight[]) => void
  trails: (draw: TrailDraw | null) => void
  wake: () => void
}
export const useSurface = create<{ current: Surface | null | undefined }>(() => ({ current: undefined }))
