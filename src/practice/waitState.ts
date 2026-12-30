import { create } from 'zustand'

// The song waiting for your notes (practice/waiting.ts): stopped, but still
// "playing" as far as you're concerned, so keys still count
export const useWaiting = create<{ holding: boolean; at: number | null; step: readonly number[] }>(() => ({ holding: false, at: null, step: [] }))
