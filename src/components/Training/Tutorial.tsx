import { useState } from 'react'
import { t } from '../../utils/i18n'

export function Tutorial() {
  const [step, setStep] = useState(0)
  const steps = [
    [t`At the piano`, t`Sit near the front of the bench. Let your shoulders relax and bring your forearms level with the keys. Keep both feet supported.`],
    [t`Find middle C`, t`Look for two black keys together near the centre. The white key immediately to their left is C. Find C4 on the onscreen piano.`],
    [t`Five fingers`, t`Place your right thumb on C4. Rest one finger on each next white key up to G4. Your thumb is 1 and your little finger is 5.`],
    [t`Even movement`, t`Play each finger in turn, then return. Release each key as the next one sounds. Try the left hand an octave lower, starting with finger 5.`],
    [t`Changing position`, t`For a right-hand C major scale, play C D E with 1 2 3. Bring the thumb under to F, then continue with 2 3 4 5. Practise the E to F movement slowly.`],
  ]
  const [run, setRun] = useState(0)
  return <>
    <strong>{step + 1} / {steps.length} · {steps[step][0]}</strong>
    <p style={{ maxWidth:480, lineHeight:1.5 }}>{steps[step][1]}</p>
    {step >= 2 && <div className="training-row" key={step + '/' + run}>
      {[...(step === 4 ? 'CDEFGABC' : step === 3 ? 'CDEFGFEDC' : 'CDEFG')].map((note,i) =>
        <span key={i} className="tutorial-key" style={{ animationDelay:i * 0.65 + 's' }}>{note} · {(step === 4 ? '12312345' : '123454321')[i]}</span>)}
    </div>}
    <div className="training-row">
      <button disabled={!step} onClick={() => setStep(step-1)}>{t`Back`}</button>
      {step >= 2 && <button onClick={() => setRun(run+1)}>{t`Replay`}</button>}
      <button onClick={() => setStep((step+1)%steps.length)}>{step === steps.length-1 ? t`Start over` : t`Next`}</button>
    </div>
  </>
}
