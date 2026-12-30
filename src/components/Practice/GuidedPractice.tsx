import { syncAfterWrite } from '../../sync/changes'
import { currentCheckpoint, validCheckpoint } from '../../practice/checkpoints'
import { allTakes, loadHistory } from '../../practice/history'
import { initialSpeed, markStep, stepMark, type LessonProgress } from '../../practice/lessonProgress'
import { useEffect, useState } from 'react'
import { usePlayback } from '../../hooks/usePlayback'
import { lessonSteps, prepareLessonStep, type LessonStep } from '../../practice/guidedPractice'
import { applySongDefaults, usePractice } from '../../practice/practiceMode'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import { TempoOptions } from './TempoOptions'
import './guidedPractice.css'

export default function GuidedPractice({ close }: { close: () => void }) {
  const key = useStore((s) => s.songKey)
  const path = useStore((s) => s.midi?._filePath)
  const active = usePractice((p) => p.lesson)
  const rule = usePractice((p) => p.tempoRule)
  const rounds = usePractice((p) => p.cleanRounds)
  const strict = usePractice((p) => p.strictRounds)
  const retry = usePractice((p) => p.retry)
  const fade = usePractice((p) => p.fadeFingers)
  const expand = usePractice((p) => p.expandLoop)
  const auto = usePractice((p) => p.autoAdvance)
  const [saved, setSaved] = useState<LessonProgress>()
  const only = usePractice((p) => p.onlyHand)
  const steps = lessonSteps(only)
  const { play, pause } = usePlayback()
  const pref = key ? 'guidedStep.' + key : null
  const [last, setLast] = useState<string>()
  useEffect(() => {
    let live = true
    setSaved(undefined)
    setLast(undefined)
    const api = window.electronAPI
    const original = useStore.getState().midi
    async function restore() {
      const values = pref ? await api.getPrefs([pref]).catch(() => ({}) as Record<string, unknown>) : {}
      if (!live) return
      const step = pref ? values[pref] : undefined
      if (steps.includes(step)) setLast(step)
      if (!path || !original) return
      const rows = await api.lessonCheckpoints(path)
      const duration = original.duration
      const checkpoint = rows[0]?.progress
      const progress = validCheckpoint(checkpoint, duration, key)
        ? checkpoint
        : allTakes(await loadHistory(path))
            .reverse()
            .find((take) => validCheckpoint(take.lesson, duration, key))?.lesson
      if (!live) return
      if (progress) {
        setSaved(progress)
        return
      }
      // Older versions stored only the selected step. Never infer a score,
      // passage or completed steps, or replace an existing checkpoint.
      if (!key || rows.length || !steps.includes(step) || active || !(duration > 0)) return
      const current = useStore.getState()
      const practice = usePractice.getState()
      if (current.midi !== original || current.songKey !== key || practice.lesson || practice.trial) return
      const imported: LessonProgress = {
        step,
        revision: key,
        start: 0,
        end: duration,
        cue: 0,
        loop: false,
        streak: 0,
        ready: false,
        speed: initialSpeed(step),
        strict: practice.strictRounds,
        rounds: practice.cleanRounds,
      }
      await syncAfterWrite(api.saveLessonCheckpoint(path, imported))
      if (live) setSaved(imported)
    }
    void restore().catch(console.error)
    return () => {
      live = false
    }
  }, [pref, path, only])
  const labels: Record<LessonStep, string> = {
    listen: t`Listen to the passage`,
    right: t`Right hand · Praxiano plays left`,
    left: t`Left hand · Praxiano plays right`,
    wait: only ? t`Wait for each note` : t`Both hands · Wait`,
    slow: t`Play at 50% speed`,
    ramp: t`Build speed from ${rule?.start ?? 60}%`,
    tempo: t`Play at full speed`,
    perform: t`Spotlight · Virtuoso`,
  }
  const progress = active ?? saved
  const explanations: Record<NonNullable<LessonProgress['outcome']>, string> = {
    slower: t`Below the target for several rounds. Repeat at the slower tempo.`,
    below: t`Accuracy was below the target. Repeat this passage.`,
    ineligible: t`Use keyboard input for a full, unassisted take at a steady speed.`,
    qualified: t`Accuracy target met.`,
    settings: t`Use Repeat to restore the target hand, speed and mode.`,
    partial: t`Partial take. Repeat the entire passage to count a round.`,
    assisted: t`Turn off the audible guide to count this step.`,
    missed: t`Some notes were missed. Try the passage again.`,
    extra: t`Too many extra presses. Try again with fewer extra notes.`,
    delay: t`Wait cues took too long. Repeat this passage.`,
    clean: t`Clean round. Repeat to meet the goal.`,
    raised: t`Speed increased. Play the passage at the new speed.`,
  }
  const selected = progress?.step ?? last
  const index = steps.findIndex((step) => step === selected)
  function start(step: LessonStep, resume?: LessonProgress, skip = false) {
    const previous = skip && progress ? markStep(progress, 'skipped') : progress
    if (!prepareLessonStep(step, resume, previous ?? null)) return
    if (pref) void window.electronAPI.setPrefs({ [pref]: step }).catch(console.error)
    close()
    play()
  }
  return (
    <div className="lesson-guide">
      {progress && index >= 0 && (
        <section>
          <button
            className="guide-resume"
            onClick={() => start(progress.step, active ? currentCheckpoint(active) : progress)}
          >
            <strong>
              {t`Resume`} · {labels[progress.step]}
            </strong>
            <small>
              {progress.ready
                ? t`Step complete`
                : progress.step === 'listen'
                  ? t`Listen without scoring`
                  : t`Clean rounds: ${progress.streak} of ${progress.rounds ?? 2}`}
            </small>
          </button>
          {!progress.ready && progress.outcome && <p role="status">{explanations[progress.outcome]}</p>}
          <div className="guide-actions">
            {index > 0 && <button onClick={() => start(steps[index - 1])}>{t`Back`}</button>}
            <button
              onClick={() => start(progress.step, { ...progress, cue: progress.start })}
            >{t`Repeat`}</button>
            {index + 1 < steps.length && (
              <button
                data-next={progress.ready}
                onClick={() => start(steps[index + 1], undefined, !progress.ready)}
              >
                {progress.ready ? t`Next` : t`Skip step`}
              </button>
            )}
          </div>
          {(progress.difficultRounds ?? 0) >= 2 && progress.speed > 25 && (
            <button
              onClick={() =>
                start('ramp', {
                  ...progress,
                  step: 'ramp',
                  speed: Math.max(25, progress.speed - 10),
                  cue: progress.start,
                  ready: false,
                  streak: 0,
                  difficultRounds: 0,
                })
              }
            >
              {t`Try this passage at ${Math.max(25, progress.speed - 10)}%`}
            </button>
          )}
        </section>
      )}
      {active && (
        <button
          onClick={() => {
            pause()
            applySongDefaults()
            close()
          }}
        >{t`Return to manual practice`}</button>
      )}
      <div className="guide-heading">{t`Choose a step to start`}</div>
      <ol>
        {steps.map((step, i) => {
          const mark = progress && stepMark(progress, step)
          const status =
            mark === 'completed'
              ? t`Completed`
              : mark === 'skipped'
                ? t`Skipped`
                : selected === step
                  ? t`Last practised`
                  : null
          return (
            <li key={step}>
              <button aria-current={selected === step ? 'step' : undefined} onClick={() => start(step)}>
                <span aria-hidden="true">{i + 1}</span>
                <span>
                  {labels[step]}
                  {status && <small>{status}</small>}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      <details className="guide-options">
        <summary>{t`Practice rules`}</summary>
        <label>
          <input
            type="checkbox"
            checked={auto}
            onChange={() => usePractice.setState({ autoAdvance: !auto })}
          />
          {t`Auto advance`}
        </label>
        <small>{t`Move on after the required clean rounds at the target speed.`}</small>
        <label>
          {t`Clean rounds needed`}
          <select
            value={rounds}
            onChange={(event) => {
              const cleanRounds = Number(event.target.value)
              usePractice.setState({
                cleanRounds,
                lesson: active
                  ? { ...active, rounds: active.tempoRule?.rounds ?? cleanRounds, ready: false, streak: 0 }
                  : null,
              })
            }}
          >
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t`Clean round rule`}
          <select
            value={strict ? 'strict' : 'standard'}
            onChange={(event) => {
              const strictRounds = event.target.value === 'strict'
              usePractice.setState({
                strictRounds,
                lesson: active ? { ...active, strict: strictRounds, streak: 0, ready: false } : null,
              })
            }}
          >
            <option value="standard">{t`Standard`}</option>
            <option value="strict">{t`No extras or delayed cues`}</option>
          </select>
        </label>
        <small>
          {strict
            ? t`No missed notes, extras or delayed cues.`
            : t`No misses. One extra allowed from ten notes. Up to two delayed cues totalling 1.5 seconds.`}
        </small>
        <label>
          {t`After a mistake`}
          <select
            value={retry}
            onChange={(event) => usePractice.setState({ retry: event.target.value as typeof retry })}
          >
            <option value="continue">{t`Continue`}</option>
            <option value="now">{t`Restart passage`}</option>
            <option value="bar">{t`Finish bar and retry`}</option>
          </select>
        </label>

        <label>
          <input
            type="checkbox"
            checked={fade}
            onChange={() => usePractice.setState({ fadeFingers: !fade })}
          />
          {t`Reduce finger hints`}
        </label>
        <small>{t`Hide keyboard fingering after a clean round. Bring it back after a mistake.`}</small>
        <label>
          <input
            type="checkbox"
            checked={expand}
            onChange={() => usePractice.setState({ expandLoop: !expand })}
          />
          {t`Grow the practice loop`}
        </label>
        <small>{t`Add a bar on either side after meeting the goal, before advancing steps.`}</small>
      </details>
      <TempoOptions />
    </div>
  )
}
