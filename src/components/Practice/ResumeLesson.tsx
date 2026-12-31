import { PianoEngine } from '../../piano/PianoEngine'
import './lessonLibrary.css'
import { showPlayer } from '../Workspace/navigation'
import type { LessonStep } from '../../practice/lessonProgress'
import { useEffect, useState } from 'react'
import { useStore } from '../../store'
import { usePractice } from '../../practice/practiceMode'
import { lessonSteps, prepareLessonStep } from '../../practice/guidedPractice'
import { currentCheckpoint, validCheckpoint } from '../../practice/checkpoints'
import { openSongByPath } from '../../utils/queueControl'
import { t } from '../../utils/i18n'

type Entry = Awaited<ReturnType<Window['electronAPI']['lessonCheckpoints']>>[number]

type Recommendations = { dismissed: string[]; dismiss: (id: string) => void }
export default function ResumeLesson({ recommendations }: { recommendations?: Recommendations }) {
  const files = useStore((s) => s.libraryFiles)
  const [entries, setEntries] = useState<Entry[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  useEffect(() => {
    let live = true
    void window.electronAPI
      .lessonCheckpoints()
      .then((rows) => {
        if (!live) return
        const paths = new Set(files.map((file) => file.path))
        setEntries(rows.filter((row) => paths.has(row.path)))
      })
      .catch(console.error)
    return () => {
      live = false
    }
  }, [files])
  const pending = recommendations
    ? entries
        .filter(
          (row) =>
            !recommendations.dismissed.includes('lesson.' + row.path) &&
            !(row.progress.step === 'perform' && row.progress.ready),
        )
        .slice(0, 3)
    : entries.slice(0, 1)
  if (!pending.length) return null
  async function resume(entry: Entry) {
    const { path } = entry
    setBusy(true)
    setError(false)
    try {
      if (useStore.getState().midi?._filePath !== path) {
        const result = await openSongByPath(path, false)
        if (result === 'cancelled') return
        if (result !== 'opened') {
          setError(true)
          return
        }
      }
      const latest = (await window.electronAPI.lessonCheckpoints(path)).find((row) => row.path === path)
      const state = useStore.getState()
      const active = usePractice.getState().lesson
      const progress =
        active?.revision === state.songKey ? currentCheckpoint(active) : (latest?.progress ?? entry.progress)
      if (
        state.midi?._filePath !== path ||
        !validCheckpoint(progress, state.midi.duration, state.songKey) ||
        PianoEngine.lessonEntry() === 'unavailable'
      ) {
        setError(true)
        return
      }
      const steps = lessonSteps(usePractice.getState().onlyHand)
      const index = steps.indexOf(progress.step)
      const next = recommendations && progress.ready && index >= 0 ? steps[index + 1] : undefined
      if (
        !(next ? prepareLessonStep(next, undefined, progress) : prepareLessonStep(progress.step, progress))
      ) {
        setError(true)
        return
      }
      showPlayer(false)
      state.setSettingsPanelOpen(false)
      PianoEngine.startPlayback()
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  const steps: Record<LessonStep, string> = {
    listen: t`Listen`,
    right: t`Right hand`,
    left: t`Left hand`,
    wait: t`Wait`,
    slow: t`Slow practice`,
    ramp: t`Speed up`,
    tempo: t`Full speed`,
    perform: t`Spotlight`,
  }
  return (
    <>
      {recommendations && <h3>{t`Continue guided practice`}</h3>}
      {pending.map(({ path, progress }, index) => (
        <div key={path} className="lesson-resume">
          <button disabled={busy} onClick={() => void resume(pending[index])} data-hint={path}>
            <strong>
              {path
                .split(/[\\/]/)
                .at(-1)
                ?.replace(/\.midi?$/i, '')}
            </strong>
            <span>
              {t`Resume lesson`} · {steps[progress.step]} · {progress.speed}%
              {progress.ready && <> · {recommendations ? t`Ready for next step` : t`Step complete`}</>}
            </span>
          </button>
          {recommendations && (
            <button
              disabled={busy}
              onClick={() => recommendations.dismiss('lesson.' + path)}
            >{t`Dismiss today`}</button>
          )}
        </div>
      ))}
      {error && <span role="alert">{t`Could not resume. Open the lesson and choose a step.`}</span>}
    </>
  )
}
