import { usePracticing } from '../../piano/usePianoTransport'
import { destinations } from './destinations'
import { ViewPicker } from './ViewPicker'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Menu, PanelsTopLeft, Settings, X } from 'lucide-react'
import { useStore } from '../../store'
import { usePractice } from '../../practice/practiceMode'
import { PianoEngine } from '../../piano/PianoEngine'
import { useTraining } from '../../practice/training'
import { t } from '../../utils/i18n'
import { Action, IconAction } from './Controls'
import { visit } from './navigation'
import { usePlayerNavBottom } from './playerNavBottom'

export function PlayerMenu({ closePanel }: { closePanel?: () => void }) {
  const body = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const active = usePracticing()
  const lesson = usePractice((s) => !!s.lesson)
  const file = useStore((s) => s.midi?.fileName)
  const [message, error] = useState('')
  const full = usePlayerNavBottom() > 0
  const training = useTraining((s) => s.open)
  const label = full ? t`View` : t`Menu`
  function close() {
    dialog.current?.close()
    error('')
  }
  function toggleGuided() {
    const result = PianoEngine.toggleGuided()
    if (result === 'prepare') return error(t`Prepare the piano parts in the lesson arranger before starting guided learning.`)
    if (result === 'unavailable') return error(t`Unable to start this lesson.`)
    close()
  }
  if (training || (full && !file)) return null
  return (
    <>
      <IconAction
        label={label}
        aria-haspopup="dialog"
        title={label}
        data-tour={full ? undefined : active ? 'practice-exit' : 'practice-button'}
        onClick={() => {
          closePanel?.()
          dialog.current?.showModal()
          body.current?.scrollTo(0, 0)
          body.current?.querySelectorAll('section').forEach((section) => section.scrollTo(0, 0))
        }}
      >
        {full ? <PanelsTopLeft size={19} /> : <Menu size={19} />}
      </IconAction>
      {createPortal(
        <dialog
          className="ws-player-menu app-no-drag"
          ref={dialog}
          aria-label={label}
          onCancel={() => error('')}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <header>
            <strong title={file}>{file || t`Free play`}</strong>
            <Action aria-label={t`Close`} onClick={close}>
              <X size={18} />
            </Action>
          </header>
          <div ref={body} className="ws-player-menu-body">
            {!full && (
              <section className="ws-menu-links">
                <strong>{t`Navigation`}</strong>
                <div className="ws-menu-grid" role="group" aria-label={t`Navigation`}>
                  {destinations().map(([id, text, Icon]) => (
                    <Action
                      key={id}
                      aria-current={id === (active ? 'practise' : 'play') ? 'page' : undefined}
                      onClick={() => {
                        close()
                        visit(id, '', true)
                      }}
                    >
                      <Icon size={17} />
                      {text}
                    </Action>
                  ))}
                  <Action
                    onClick={() => {
                      close()
                      useStore.getState().openSettingsWindow()
                    }}
                  >
                    <Settings size={17} />
                    {t`Settings`}
                  </Action>
                </div>
              </section>
            )}
            {file && (
              <section className="ws-mode-picker">
                <strong>{t`View`}</strong>
                <ViewPicker close={close} />
                <Action onClick={toggleGuided}>{lesson ? t`End guided practice` : t`Guided practice`}</Action>
                {message && <p role="alert">{message}</p>}
              </section>
            )}
          </div>
        </dialog>,
        document.body,
      )}
    </>
  )
}
