import { create } from 'zustand'

// Bottom of the shared navigation and transport, or zero in compact mode.
export const usePlayerNavBottom = create<number>(() => 0)

// Keep the player's menu and Android panel callbacks mounted across resizes.
export const usePlayerMenuSlot = create<HTMLSpanElement | null>(() => null)
export function setPlayerMenuSlot(node: HTMLSpanElement | null) {
  usePlayerMenuSlot.setState(node, true)
}

export const useFullscreenSlot = create<HTMLDivElement | null>(() => null)
