import { useTrills, toggleTrill } from '../../practice/trills'
import { useEffect, useState } from 'react'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'

type Marks = Record<string, string>
export function ScoreBookmarks({ bar, jump }: { bar: number; jump: (bar: number) => void }) {
  const song = useStore((s) => s.songKey)
  const trill = useTrills()
  const key = 'score.marks.' + song
  const [marks, setMarks] = useState<Marks>({})
  const [loaded, setLoaded] = useState('')
  const [edit, setEdit] = useState<number>()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [error, setError] = useState(false)
  useEffect(() => {
    let live = true
    setEdit(undefined)
    setError(false)
    if (song)
      void window.electronAPI
        .getPrefs([key])
        .then((values) => {
          if (!live) return
          const saved = JSON.parse(values[key] ?? '{}')
          setMarks(
            Object.fromEntries(
              Object.entries(saved).filter(
                (entry): entry is [string, string] => /^\d+$/.test(entry[0]) && typeof entry[1] === 'string',
              ),
            ),
          )
          setLoaded(key)
        })
        .catch(() => {
          if (live) setError(true)
        })
    return () => {
      live = false
    }
  }, [key, song])
  async function save(remove: boolean) {
    if (!edit || busy) return
    const next = { ...marks }
    if (remove) delete next[edit]
    else next[edit] = text.trim()
    setBusy(true)
    setFailed(false)
    try {
      await window.electronAPI.setPrefs({ [key]: JSON.stringify(next) })
      setMarks(next)
      setEdit(undefined)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  if (error) return <span role="alert">{t`Bookmark storage unavailable`}</span>
  if (!song || key !== loaded) return null
  if (edit)
    return (
      <form
        className="bookmark-editor"
        onSubmit={(e) => {
          e.preventDefault()
          void save(false)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            if (!busy) setEdit(undefined)
          }
        }}
      >
        <label>
          {t`Bar ${edit}`}
          <input
            autoFocus
            disabled={busy}
            aria-label={t`Bar note`}
            placeholder={t`Optional label`}
            maxLength={160}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <button data-primary disabled={busy} type="submit">{t`Save`}</button>
        {marks[edit] !== undefined && (
          <button disabled={busy} type="button" onClick={() => void save(true)}>{t`Remove`}</button>
        )}
        <button disabled={busy} type="button" onClick={() => setEdit(undefined)}>{t`Cancel`}</button>
        {failed && <span role="alert">{t`Could not save the bookmark. Try again.`}</span>}
      </form>
    )
  return (
    <>
      {trill.error ? (
        <span role="alert">{t`Trill settings unavailable`}</span>
      ) : (
        trill.song === song && (
          <label>
            <input type="checkbox" checked={trill.bars.includes(bar)} onChange={() => toggleTrill(bar)} />
            {t`Allow trills in bar ${bar}`}
          </label>
        )
      )}
      <button
        onClick={() => {
          setFailed(false)
          setText(marks[bar] ?? '')
          setEdit(bar)
        }}
      >
        {marks[bar] !== undefined ? t`Edit bookmark` : t`Bookmark`}
      </button>
      {!!Object.keys(marks).length && (
        <select
          style={{ maxWidth: 180 }}
          aria-label={t`Bookmarks`}
          value=""
          onChange={(e) => {
            if (e.target.value) jump(Number(e.target.value))
            e.target.blur()
          }}
        >
          <option value="">{t`Bookmarks`}</option>
          {Object.entries(marks).map(([n, label]) => (
            <option key={n} value={n}>
              {t`Bar ${n}`}
              {label ? ' · ' + label : ''}
            </option>
          ))}
        </select>
      )}
      {marks[bar] && <span style={{ overflowWrap: 'anywhere' }}>{marks[bar]}</span>}
    </>
  )
}
