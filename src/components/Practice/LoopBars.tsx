import { useEffect, useRef, useState } from 'react'
import { Repeat, X } from 'lucide-react'
import { useStore } from '../../store'
import { usePlayback } from '../../hooks/usePlayback'
import { t } from '../../utils/i18n'
import { IconAction } from '../Workspace/Controls'
import Tooltip from '../Tooltip'
import { PracticeNumber } from './PracticeNumber'
import { BarPop, PopItem, PopDivider, popHeading } from './practiceBar'
import { barAt, barsOfLoop, loopOfBars } from '../../practice/loopBars'

// ── Practice mode's Loop: pick the bars by number (5. 12. review: a loop
// could only be made with Alt+drag on the roll, which nobody finds). Each
// change loops at once; Alt+drag still works and shows here. ───────────────

export default function LoopBars({ disabled }: { disabled?: boolean }) {
  const key = useStore((s) => s.songKey)
  const midi = useStore((s) => s.midi)
  const barStarts = useStore((s) => s.barStarts)
  const loopStart = useStore((s) => s.loopStart)
  const loopEnd = useStore((s) => s.loopEnd)
  const active = useStore((s) => s.loopRegionActive)
  const playing = useStore((s) => s.playbackState === 'playing')
  const { seek } = usePlayback()
  const [open, setOpen] = useState(false)
  // no loop yet: the bars it would suggest, shown but not looped until you choose
  const [draft, setDraft] = useState<{ from: number; to: number } | null>(null)
  const btnRef = useRef<HTMLSpanElement>(null)
  const total = Math.max(1, barStarts.length)
  const dur = midi?.duration ?? 0
  const hasLoop = loopStart !== null && loopEnd !== null && loopEnd > loopStart
  const whole = hasLoop && loopStart! <= 1e-3 && loopEnd! >= dur - 1e-3
  const bars = hasLoop ? barsOfLoop(loopStart!, loopEnd!, barStarts) : null

  const loopBars = (from: number, to: number) => {
    const l = loopOfBars(from, to, barStarts, dur)
    const s = useStore.getState()
    s.setLoopRegion(l.start, l.end)
    s.setLoopRegionActive(true)
    // stopped outside the new loop: start from its first bar
    if (!playing && (s.currentTime < l.start - 1e-3 || s.currentTime >= l.end)) seek(l.start)
  }
  const openPop = () => {
    // no loop yet: the four bars from where you are, offered (opening the panel changes nothing)
    const here = barAt(useStore.getState().currentTime, barStarts)
    setDraft(hasLoop ? null : { from: here, to: Math.min(total, here + 3) })
    setOpen(true)
  }
  const shown = bars ?? draft ?? { from: 1, to: 1 }
  const from = shown.from,
    to = shown.to
  const looping = active && hasLoop

  const title =
    active && hasLoop ? (whole ? t`Looping the whole song` : t`Looping bars ${from}–${to}`) : t`Loop`
  return (
    <>
      <span ref={btnRef} style={{ display: 'flex' }}>
        <Tooltip title={title} description={t`Click to choose the bars that go round.`} placement="bottom">
          <IconAction
            label={t`Loop`}
            aria-label={title}
            aria-pressed={looping}
            aria-expanded={open}
            aria-haspopup="menu"
            onClick={() => (open ? setOpen(false) : openPop())}
            disabled={disabled || !midi}
          >
            <Repeat />
          </IconAction>
        </Tooltip>
      </span>
      {open && (
        <BarPop anchor={btnRef.current} width={340} onClose={() => setOpen(false)} label={t`Loop`}>
          <div style={popHeading}>{t`Loop`}</div>
          <div className="practice-numbers">
            <BarStepper
              value={from}
              min={1}
              max={total}
              label={t`First bar`}
              onChange={(v) => loopBars(v, Math.max(v, to))}
            />
            <BarStepper
              value={to}
              min={from}
              max={total}
              label={t`Last bar`}
              onChange={(v) => loopBars(from, v)}
            />
          </div>
          {!looping && <PopItem onClick={() => loopBars(from, to)}>{t`Loop bars ${from}–${to}`}</PopItem>}
          <PopDivider />
          <PopItem on={looping && whole} onClick={() => loopBars(1, total)}>{t`The whole song`}</PopItem>
          <PopItem
            on={!looping}
            onClick={() => {
              useStore.getState().setLoopRegionActive(false)
              setOpen(false)
            }}
            hint={t`Or hold Alt and drag across the roll to choose the bars.`}
          >{t`No loop`}</PopItem>
          <div style={{ display: 'flex' }}>
            <PopItem
              disabled={from <= 1}
              onClick={() => loopBars(Math.max(1, from - (to - from + 1)), from - 1)}
            >{t`Previous`}</PopItem>
            <PopItem
              disabled={to >= total}
              onClick={() => loopBars(to + 1, Math.min(total, to + (to - from + 1)))}
            >{t`Next`}</PopItem>
          </div>
          {key && (
            <SavedLoops
              key={key}
              pref={'practiceLoops.' + key}
              from={from}
              to={to}
              total={total}
              select={loopBars}
            />
          )}
        </BarPop>
      )}
    </>
  )
}

function BarStepper({
  value,
  min,
  max,
  label,
  onChange,
}: {
  value: number
  min: number
  max: number
  label: string
  onChange: (v: number) => void
}) {
  // Typing a multi-digit bar must not seek through each intermediate bar.
  const [draft, setDraft] = useState<number | null>(null)
  const commit = () => {
    if (draft !== null && Number.isInteger(draft) && draft >= min && draft <= max && draft !== value)
      onChange(draft)
    setDraft(null)
  }
  return (
    <div
      onBlur={(e) => {
        if (e.target.tagName === 'INPUT') commit()
      }}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement && e.key === 'Enter') {
          e.preventDefault()
          e.stopPropagation()
          e.target.blur()
        }
      }}
    >
      <PracticeNumber
        label={label}
        value={draft ?? value}
        min={min}
        max={max}
        change={setDraft}
        step={onChange}
      />
    </div>
  )
}

interface SavedLoop {
  name: string
  from: number
  to: number
}

function SavedLoops({
  pref,
  from,
  to,
  total,
  select,
}: {
  pref: string
  from: number
  to: number
  total: number
  select: (from: number, to: number) => void
}) {
  const [loops, setLoops] = useState<SavedLoop[]>([])
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState(false)
  useEffect(() => {
    let live = true
    void window.electronAPI
      .getPrefs([pref])
      .then((values) => {
        if (!live) return
        const rows = values[pref]
        if (Array.isArray(rows))
          setLoops(
            rows.filter(
              (row) =>
                typeof row?.name === 'string' &&
                Number.isInteger(row.from) &&
                Number.isInteger(row.to) &&
                row.from >= 1 &&
                row.from <= row.to &&
                row.to <= total,
            ),
          )
        setBusy(false)
      })
      .catch(() => {
        if (live) setError(true)
      })
    return () => {
      live = false
    }
  }, [pref, total])
  async function save(next: SavedLoop[]) {
    if (busy) return
    setBusy(true)
    setError(false)
    try {
      await window.electronAPI.setPrefs({ [pref]: next })
      setLoops(next)
      setName('')
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  const label = name.trim()
  const duplicate = loops.some((loop) => loop.name === label)
  return (
    <>
      <PopDivider />
      <div style={popHeading}>{t`Saved passages`}</div>
      <form
        className="passage-save"
        onSubmit={(event) => {
          event.preventDefault()
          if (label && !duplicate) void save([...loops, { name: label, from, to }])
        }}
      >
        <input
          style={{ minWidth: 0, flex: 1 }}
          maxLength={48}
          aria-label={t`Passage name`}
          placeholder={t`Passage name`}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button disabled={busy || !label || duplicate}>{t`Save`}</button>
      </form>
      {duplicate && <div role="status" style={popHeading}>{t`Choose a different passage name.`}</div>}
      {error && <div role="alert" style={popHeading}>{t`Could not access saved passages.`}</div>}
      {loops.map((loop) => (
        <div key={loop.name} style={{ display: 'flex', alignItems: 'center', paddingRight: 12 }}>
          <PopItem onClick={() => select(loop.from, loop.to)}>
            <span style={{ overflowWrap: 'anywhere' }}>
              {loop.name} · {loop.from}–{loop.to}
            </span>
          </PopItem>
          <button
            className="passage-remove"
            disabled={busy}
            aria-label={t`Remove ${loop.name}`}
            onClick={() => void save(loops.filter((item) => item !== loop))}
          >
            <X size={16} />
          </button>
        </div>
      ))}
    </>
  )
}
