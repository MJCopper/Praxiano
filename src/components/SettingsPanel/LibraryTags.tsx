import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { ChevronDown, X, Check } from 'lucide-react'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import { MAX_TAG_LENGTH } from '../../utils/libraryTags'
import { ContextMenu } from '../ContextMenu'
import Tooltip from '../Tooltip'

// The Files tag row controls filtering and which tags are pinned.

const pillStyle = (on: boolean): CSSProperties => ({
  flexShrink: 0, padding: '1px 8px', borderRadius: 999, fontSize: 10, lineHeight: '15px', whiteSpace: 'nowrap',
  fontFamily: 'var(--font-ui)', cursor: 'pointer', userSelect: 'none',
  // off: the same pill with a dimmer amber outline and no fill
  border: `1px solid ${on ? 'var(--accent-amber-strong)' : 'var(--accent-amber-dim-border)'}`,
  background: on ? 'var(--accent-amber-medium)' : 'transparent',
  color: on ? 'var(--text-amber)' : 'var(--text-inactive)',
  transition: 'background 0.12s, color 0.12s, border-color 0.12s',
})

export function TagPill({ label, on = false, onClick }: { label: string; on?: boolean; onClick?: () => void }) {
  return <span role={onClick ? 'button' : undefined} aria-pressed={onClick ? on : undefined} onClick={onClick} style={pillStyle(on)}>{label}</span>
}

const iconBtn: CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, width: 18, height: 18,
  padding: 0, border: 'none', background: 'none', color: 'var(--text-inactive)', cursor: 'pointer', borderRadius: 4,
}

// ── The tags row: the tags chosen with ▾ (a few ready-made ones at first), each a
// one-click filter, all off until clicked. Creating a tag never puts it here by
// itself: a Library can have many tags and only the few in use sit in the row.
// When the pills don't all fit, the row scrolls sideways by mouse wheel or by
// dragging, with a soft fade on the side that has more. It never moves on its own:
// a pill sliding away under the pointer would be hard to click. A short line under
// the row always says how tagging works. ─────────────────────────────────────
export function TagsRow({ active, onToggle, onClear, onOpenPicker }: {
  active: string[]
  onToggle: (tag: string) => void
  onClear: () => void
  onOpenPicker: (x: number, y: number) => void
}) {
  const pinned = useStore(s => s.pinnedTags)
  const scroller = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ left: false, right: false })
  const drag = useRef<{ x: number; scroll: number; moved: boolean } | null>(null)

  const measure = () => {
    const el = scroller.current
    if (!el) return
    setEdges({ left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 })
  }
  useLayoutEffect(measure, [pinned, active])
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    // The wheel scrolls the row sideways (a passive React listener couldn't stop the page scrolling too)
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return
      e.preventDefault()
      el.scrollLeft += Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => { ro.disconnect(); el.removeEventListener('wheel', onWheel) }
  }, [])

  const fade = edges.left && edges.right
    ? 'linear-gradient(to right, transparent 0, #000 14px, #000 calc(100% - 14px), transparent 100%)'
    : edges.left ? 'linear-gradient(to right, transparent 0, #000 14px)'
      : edges.right ? 'linear-gradient(to left, transparent 0, #000 14px)' : undefined

  return (
    // padded above and below so the tags read as their own strip under All / ★
    <div style={{ padding: 'var(--space-2) 0 0' }}>
    {/* the ▾ always sits at the far right, in line with the buttons above; ✕ appears left of it */}
    <div style={{ display: 'grid', gridTemplateColumns: active.length > 0 ? 'minmax(0, 1fr) auto auto' : 'minmax(0, 1fr) auto', alignItems: 'center', gap: 2 }}>
      <div
        ref={scroller}
        onScroll={measure}
        onPointerDown={e => { if (e.button === 0) drag.current = { x: e.clientX, scroll: scroller.current?.scrollLeft ?? 0, moved: false } }}
        onPointerMove={e => {
          const d = drag.current
          if (!d || !(e.buttons & 1) || !scroller.current) return
          if (Math.abs(e.clientX - d.x) > 4) d.moved = true
          if (d.moved) scroller.current.scrollLeft = d.scroll - (e.clientX - d.x)
        }}
        onPointerUp={() => { setTimeout(() => { drag.current = null }, 0) }}
        onClickCapture={e => { if (drag.current?.moved) { e.stopPropagation(); e.preventDefault() } }}
        style={{ display: 'flex', gap: 4, overflowX: 'auto', overflowY: 'hidden', scrollbarWidth: 'none', padding: '2px 0',
          maskImage: fade, WebkitMaskImage: fade }}
      >
        {pinned.map(tag => active.includes(tag)
          ? <TagPill key={tag} label={tag} on onClick={() => onToggle(tag)} />
          : (
            <Tooltip key={tag} title={t`Click to filter`} oneLine wrapperStyle={{ display: 'flex', flexShrink: 0 }}>
              <TagPill label={tag} onClick={() => onToggle(tag)} />
            </Tooltip>
          ))}
      </div>
      {active.length > 0 && (
        <Tooltip title={t`Clear tag filters`} oneLine>
          <button aria-label={t`Clear tag filters`} style={iconBtn} onClick={onClear}
            onMouseEnter={e => { e.currentTarget.style.color = 'var(--text-amber)' }}
            onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-inactive)' }}>
            <X size={11} />
          </button>
        </Tooltip>
      )}
      <Tooltip title={t`Choose your tags`} oneLine>
        <button aria-label={t`Choose your tags`} style={iconBtn}
          onClick={e => { const r = e.currentTarget.getBoundingClientRect(); onOpenPicker(r.left, r.bottom + 4) }}
          onMouseEnter={e => { e.currentTarget.style.color = 'var(--text-amber)' }}
          onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-inactive)' }}>
          <ChevronDown size={12} />
        </button>
      </Tooltip>
    </div>
    </div>
  )
}

// Pinned tags are display preferences. Editing belongs in Manage library.
export function TagPicker({ x, y, onClose }: {
  x: number; y: number
  onClose: () => void
}) {
  const tags = useStore(s => s.libraryTags)
  const pinned = useStore(s => s.pinnedTags)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onClose() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    const id = setTimeout(() => {
      window.addEventListener('pointerdown', onDown, true)
      window.addEventListener('keydown', onKey, true)
    }, 0)
    return () => { clearTimeout(id); window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('keydown', onKey, true) }
  }, [onClose])

  const toggle = (tag: string) => {
    const on = !pinned.includes(tag)
    useStore.getState().setPinnedTags(on ? tags.filter(x => x === tag || pinned.includes(x)) : pinned.filter(p => p !== tag))
  }
  return (
    <ContextMenu ref={ref} x={x} y={y} minWidth={190} ariaLabel={t`Tags to show`}>
        <div style={{ padding: '6px 14px 2px', fontSize: 9, color: 'var(--text-active)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
          {t`Click a tag to show it`}
        </div>
      <div style={{ maxHeight: 260, overflowY: 'auto' }}>
        {tags.length === 0 && <div style={{ padding: '6px 14px', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>{t`No tags yet`}</div>}
        {tags.map(tag => {
          const on = pinned.includes(tag)
          return (
            <button key={tag} role="menuitemcheckbox" aria-checked={on}
              onClick={() => toggle(tag)}
              style={{ width: '100%', display: 'grid', gridTemplateColumns: '14px minmax(0, 1fr)', alignItems: 'center', gap: 8,
                padding: '5px 14px', border: 'none', background: 'none', cursor: 'pointer', textAlign: 'left' }}
              onMouseEnter={e => { e.currentTarget.style.background = 'var(--bg-tile)' }}
              onMouseLeave={e => { e.currentTarget.style.background = 'none' }}>
              <span style={{ display: 'flex', color: 'var(--text-amber)' }}>
                {on && <Check size={12} />}
              </span>
              <span style={{ minWidth: 0, display: 'flex' }}><TagPill label={tag} on={on} /></span>
            </button>
          )
        })}
      </div>
    </ContextMenu>
  )
}

// ── Tags: rename by clicking a tag, delete with ✕ (asked first when songs carry it), add at the end ──
export function TagsManager() {
  const tags = useStore(s => s.libraryTags)
  const songTags = useStore(s => s.songTags)
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [adding, setAdding] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const uses = (tag: string) => Object.values(songTags).filter(list => list.includes(tag)).length
  const commitRename = () => {
    if (editing && draft.trim() && draft.trim() !== editing && !useStore.getState().renameLibraryTag(editing, draft)) {
      setProblem(t`That tag already exists`); return
    }
    setEditing(null); setProblem(null)
  }
  const remove = async (tag: string) => {
    const n = uses(tag)
    const message = n === 1 ? t`Delete the tag "${tag}"? It comes off 1 song.` : t`Delete the tag "${tag}"? It comes off ${n} songs.`
    if (!window.confirm(message)) return
    useStore.getState().deleteLibraryTag(tag)
  }
  const add = () => {
    if (!adding.trim()) return
    if (!useStore.getState().addLibraryTag(adding)) { setProblem(t`That tag already exists`); return }
    setAdding(''); setProblem(null)
  }
  const field: CSSProperties = { minWidth: 0, background: 'var(--bg-modal)', border: '1px solid var(--border2)', borderRadius: 4, padding: '3px 6px',
    color: 'var(--text-default)', fontSize: 'var(--text-xs)', fontFamily: 'var(--font-ui)', outline: 'none' }
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {tags.length === 0 && <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>{t`No tags yet`}</span>}
        {tags.map(tag => editing === tag ? (
          <input key={tag} autoFocus value={draft} maxLength={MAX_TAG_LENGTH} aria-label={t`Rename tag`}
            onChange={e => { setDraft(e.target.value); setProblem(null) }}
            onBlur={commitRename}
            onKeyDown={e => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') { e.stopPropagation(); setEditing(null); setProblem(null) } }}
            style={{ ...field, width: 120 }} />
        ) : (
          <span key={tag} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
            <Tooltip title={t`Click to rename`} oneLine>
              <span onClick={() => { setEditing(tag); setDraft(tag); setProblem(null) }} style={{ display: 'inline-flex' }}><TagPill label={tag} /></span>
            </Tooltip>
            <button aria-label={t`Delete tag ${tag}`} onClick={() => { void remove(tag) }}
              style={{ display: 'flex', padding: 1, border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
              onMouseEnter={e => { e.currentTarget.style.color = 'var(--status-protected)' }}
              onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-muted)' }}>
              <X size={10} />
            </button>
          </span>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 220px) auto', gap: 6, alignItems: 'center', justifyContent: 'start' }}>
        <input value={adding} maxLength={MAX_TAG_LENGTH} placeholder={t`New tag…`} aria-label={t`New tag`}
          onChange={e => { setAdding(e.target.value); setProblem(null) }}
          onKeyDown={e => { if (e.key === 'Enter') add() }} style={field} />
        <button onClick={add} disabled={!adding.trim()}
          style={{ padding: '2px 10px', borderRadius: 4, border: '1px solid var(--accent-amber-strong)', background: 'transparent', fontSize: 10, lineHeight: 1.4,
            color: 'var(--text-inactive)', cursor: adding.trim() ? 'pointer' : 'default', opacity: adding.trim() ? 1 : 0.5, fontFamily: 'var(--font-ui)' }}>
          {t`Add`}
        </button>
      </div>
      {problem && <span style={{ fontSize: 10, color: 'var(--status-protected)' }}>{problem}</span>}
    </div>
  )
}
