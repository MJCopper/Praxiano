import { createContext, useContext, type ComponentType } from 'react'

export type MobileSettings = { Orientation: ComponentType; BluetoothMidi: ComponentType }
export const MobileSettingsContext = createContext<MobileSettings | undefined>(undefined)

export function MobileSetting({ name }: { name: keyof MobileSettings }) {
  const Control = useContext(MobileSettingsContext)?.[name]
  return Control ? <Control /> : null
}
