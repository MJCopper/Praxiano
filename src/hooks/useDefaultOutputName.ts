import { useEffect, useState } from 'react'

// The system's default output, by name ("Speakers (Realtek(R) Audio)") — what GM and
// Studio play through
export function useDefaultOutputName(): string {
  const [name, setName] = useState('')
  useEffect(() => {
    const read = () => navigator.mediaDevices?.enumerateDevices?.().then(list => {
      const d = list.find(x => x.kind === 'audiooutput' && x.deviceId === 'default') ?? list.find(x => x.kind === 'audiooutput')
      // "Default - Speakers (Yeti Stereo Microphone) (b58e:9e84)" → "Speakers (Yeti Stereo Microphone)"
      setName((d?.label ?? '').replace(/^Default - /, '').replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, ''))
    }).catch(() => {})
    void read()
    navigator.mediaDevices?.addEventListener?.('devicechange', read)
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', read)
  }, [])
  return name
}
