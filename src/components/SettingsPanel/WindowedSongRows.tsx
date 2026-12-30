import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { LibraryFile } from '../../types'

export const SONG_ROW_HEIGHT = 34
const BUFFER_ROWS = 6

/** A song list that shares its parent's scrollbar with pinned rows and drop zones. */
export default function WindowedSongRows({ files, renderRow, enabled = true, pinnedHeader = false }: {
  files: LibraryFile[]
  renderRow: (file: LibraryFile, index: number) => ReactNode
  enabled?: boolean
  pinnedHeader?: boolean
}) {
  const list = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState({ start: 0, end: 22 })
  const [focused, setFocused] = useState<string | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const focusedIndex = useMemo(() => focused ? files.findIndex(file => file.path === focused) : -1, [files, focused])
  const draggedIndex = useMemo(() => dragging ? files.findIndex(file => file.path === dragging) : -1, [files, dragging])

  const measure = useCallback(() => {
    const element = list.current
    const scroller = element?.parentElement
    if (!element || !scroller) return
    const top = scroller.getBoundingClientRect().top + scroller.clientTop - element.getBoundingClientRect().top
    const start = Math.max(0, Math.floor(top / SONG_ROW_HEIGHT) - BUFFER_ROWS)
    const end = Math.ceil((top + scroller.clientHeight) / SONG_ROW_HEIGHT) + BUFFER_ROWS
    setRange(old => old.start === start && old.end === end ? old : { start, end })
  }, [])

  useLayoutEffect(() => {
    if (enabled) measure()
  }, [enabled, files, measure, pinnedHeader])

  useLayoutEffect(() => {
    const scroller = list.current?.parentElement
    if (!enabled || !scroller) return
    let frame: number | null = null
    const schedule = () => {
      if (frame !== null) return
      frame = requestAnimationFrame(() => { frame = null; measure() })
    }
    const resize = new ResizeObserver(schedule)
    resize.observe(scroller)
    scroller.addEventListener('scroll', schedule, { passive: true })
    return () => {
      resize.disconnect()
      scroller.removeEventListener('scroll', schedule)
      if (frame !== null) cancelAnimationFrame(frame)
    }
  }, [enabled, measure])

  const rows = new Set<number>()
  if (enabled) {
    for (let i = range.start; i < Math.min(range.end, files.length); i++) rows.add(i)
    // Keep browser focus and the source node of a drag intact during scrolling.
    if (focusedIndex >= 0) rows.add(focusedIndex)
    if (draggedIndex >= 0) rows.add(draggedIndex)
  }

  return (
    <div ref={list} style={{ position: 'relative', height: files.length * SONG_ROW_HEIGHT }}>
      {[...rows].sort((a, b) => a - b).map(i => {
        const file = files[i]
        return (
          <div key={file.path} style={{ position: 'absolute', insetInline: 0, top: i * SONG_ROW_HEIGHT }}
            onFocusCapture={() => setFocused(file.path)}
            onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null) }}
            onDragStartCapture={() => setDragging(file.path)}
            onDragEnd={() => setDragging(null)}
          >
            {renderRow(file, i)}
          </div>
        )
      })}
    </div>
  )
}
