import { useEffect, useRef } from 'react'
import { fullscreenLocked } from './fullscreen'
import { destinations } from './destinations'
import { t } from '../../utils/i18n'

export function ShortcutHelp({close}: {close: () => void}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  const rows = [
    [t`Keyboard shortcuts`, 'F1'],
    ...destinations().map(([,name], i) => [name, i ? 'F' + (i+1) + ' · Alt+' + (i+1) : 'Alt+1']),
    [t`Settings`, 'F8 · Ctrl+,'], ...(fullscreenLocked() ? [] : [[t`Fullscreen`, 'F11']]), [t`Play / Pause`, t`Space`],
  ]
  return <dialog ref={ref} onKeyDown={event => event.stopPropagation()} className="pf-shortcut-help" onClose={close} aria-label={t`Keyboard shortcuts`}>
    {rows.map(([name, keys]) => <p key={keys}>{name}<kbd>{keys}</kbd></p>)}
    <button onClick={() => ref.current?.close()}>{t`Close`}</button>
  </dialog>
}
