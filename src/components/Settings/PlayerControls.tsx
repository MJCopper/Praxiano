import { createContext, useContext, type ComponentType } from 'react'

export const PlayerControlsContext = createContext<ComponentType | null>(null)

export function PlayerControls() {
  const Controls = useContext(PlayerControlsContext)
  return Controls ? <Controls /> : null
}
