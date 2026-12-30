import assert from 'node:assert/strict'

export async function runMidiSettingsTest(): Promise<number> {
  const target = window as unknown as { electronAPI?: Partial<Window['electronAPI']> }
  const previous = target.electronAPI
  let saved!: (data: Record<string, unknown>) => void
  const write = new Promise<Record<string, unknown>>(resolve => { saved = resolve })
  target.electronAPI = {
    getPrefs: async () => ({
      midiSettings: { maxVelocity: 96, keyRanges: null, keyLightsEnabled: true, controls: { sustain: 'false', volume: true } },
    }),
    setPrefs: async data => { saved(data) },
  }
  try {
    const { useMidiSettings, midiPrefsReady, shapeVelocity } = await import('./midiSettings')
    await midiPrefsReady
    const restored = useMidiSettings.getState()
    assert.equal(restored.maxVelocity, 96)
    assert.equal(restored.keyLightsEnabled, true)
    assert.deepEqual(restored.keyRanges, {})
    assert.equal(restored.controls.sustain, true)
    assert.equal(restored.controls.volume, true)

    let serializationReads = 0
    const controls = { ...restored.controls }
    Object.defineProperty(controls, 'sustain', {
      enumerable: true,
      get() { serializationReads++; return true },
    })
    useMidiSettings.setState({ controls })
    const priorReads = serializationReads
    useMidiSettings.setState({ activity: { keyboard: 100 }, diagVersion: 1 })
    assert.equal(serializationReads, priorReads, 'live activity should not serialize preferences')
    useMidiSettings.getState().set({ maxVelocity: 75 })
    const serialized = await write
    assert.equal((serialized.midiSettings as { maxVelocity: number }).maxVelocity, 75)
    assert.ok(!('activity' in (serialized.midiSettings as object)))

    for (const curve of ['normal', 'soft', 'hard', 'fixed'] as const) {
      const exp = curve === 'soft' ? 0.6 : curve === 'hard' ? 1.6 : 1
      for (let raw = 0; raw <= 128; raw += 0.5) {
        const expected = curve === 'fixed' ? 95 : Math.round(Math.pow(Math.max(1, Math.min(127, raw)) / 127, exp) * 127)
        assert.equal(shapeVelocity(raw, { velocityCurve: curve, fixedVelocity: 95, maxVelocity: 101 }), Math.max(1, Math.min(101, expected)))
      }
    }
  } finally {
    target.electronAPI = previous
  }
  return 0
}
