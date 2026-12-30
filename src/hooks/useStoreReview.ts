import { useEffect } from 'react'
import { create } from 'zustand'

export const useStoreReview = create<{ store: boolean }>(() => ({ store: false }))

export function useStoreReviewService() {
  useEffect(() => {
    window.electronAPI.isStoreReviewAvailable().then((store) => {
      useStoreReview.setState({ store })
    }).catch(() => {})
  }, [])
}

export async function requestStoreReview() {
  await window.electronAPI.requestReview().catch(() => {})
}
