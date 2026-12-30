import type { WorkletSynthesizer } from 'spessasynth_lib'
export function awaitSoundBank(synth: WorkletSynthesizer, operation: () => Promise<unknown>): Promise<void> {
  const listener = 'praxiano-sound-bank-operation'
  return new Promise<void>((resolve, reject) => {
    // SpessaSynth reports a malformed bank through its event handler instead
    // of settling the manager promise.
    synth.eventHandler.addEvent('soundBankError', listener, reject)
    operation().then(() => resolve(), reject)
  }).finally(() => synth.eventHandler.removeEvent('soundBankError', listener))
}
