import { create } from 'zustand'

// Bottom of the shared navigation and transport, or zero in compact mode.
export const usePlayerNavBottom = create<number>(() => 0)
