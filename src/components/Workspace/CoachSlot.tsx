import { create } from 'zustand'

export const useQuickPractice = create(() => ({ open: false }))
export function showQuickPractice(open: boolean) {
  useQuickPractice.setState({ open })
}
