import { createStore } from 'zustand/vanilla'

// Keep the transport independent of the offline renderer and its dependencies.
export const activeExports = createStore<number>(() => 0)
export const isExporting = () => activeExports.getState() > 0
