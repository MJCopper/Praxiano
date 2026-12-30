import { awaitSoundBank } from './loadBank'
export async function layerBank(file: File) {
  const ctx = new AudioContext()
  try {
    await ctx.resume()
    await ctx.audioWorklet.addModule(new URL('./spessasynth_processor.min.js', location.href).href)
    const { WorkletSynthesizer } = await import('spessasynth_lib')
    const synth = new WorkletSynthesizer(ctx)
    await synth.isReady
    const bytes = await file.arrayBuffer()
    await awaitSoundBank(synth, () => synth.soundBankManager.addSoundBank(bytes, 'layer'))
    const worklet = (synth as any).worklet as AudioWorkletNode
    const gain = ctx.createGain()
    gain.gain.value = 0.4
    gain.connect(ctx.destination)
    worklet.connect(gain, 1)
    return {
      play(note: number, velocity: number, program: number) {
        synth.programChange(0, program)
        synth.noteOn(0, note, velocity)
        return () => synth.noteOff(0, note)
      },
      close: () => void ctx.close(),
    }
  } catch (error) {
    void ctx.close()
    throw error
  }
}
export type LayerBank = Awaited<ReturnType<typeof layerBank>>
