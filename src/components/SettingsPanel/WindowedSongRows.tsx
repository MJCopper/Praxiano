import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { LibraryFile } from '../../types'

export const SONG_ROW_HEIGHT = 34
const BUFFER_ROWS = 6
const ROW_BLOCK = 4
type PinnedRow = { path: string; index: number }

function pinnedIndex(files: LibraryFile[], row: PinnedRow | null) {
  if (!row) return -1
  // Only search when filtering or sorting has moved the pinned song.
  return files[row.index]?.path === row.path ? row.index : files.findIndex(file => file.path === row.path)
}

/** A song list that shares its parent's scrollbar with pinned rows and drop zones. */
export default function WindowedSongRows({ files, renderRow, pinnedHeader = false }: {
  files: LibraryFile[]
  renderRow: (file: LibraryFile, index: number) => ReactNode
  pinnedHeader?: boolean
}) {
  const list = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState({ start: 0, end: 22 })
  const [focused, setFocused] = useState<PinnedRow | null>(null)
  const [dragging, setDragging] = useState<PinnedRow | null>(null)
  const focusedIndex = useMemo(() => pinnedIndex(files, focused), [files, focused])
  const draggedIndex = useMemo(() => pinnedIndex(files, dragging), [files, dragging])

  const measure = useCallback(() => {
    const element = list.current
    const scroller = element?.parentElement
    if (!element || !scroller) return
    const top = scroller.getBoundingClientRect().top + scroller.clientTop - element.getBoundingClientRect().top
    // Advance the window in blocks so a one-row scroll usually reuses the same DOM.
    const first = Math.max(0, Math.floor(top / (SONG_ROW_HEIGHT * ROW_BLOCK)) * ROW_BLOCK)
    const start = Math.max(0, first - BUFFER_ROWS)
    const end = first + Math.ceil(scroller.clientHeight / SONG_ROW_HEIGHT) + ROW_BLOCK + BUFFER_ROWS
    setRange(old => old.start === start && old.end === end ? old : { start, end })
  }, [])

  useLayoutEffect(() => {
    measure()
  }, [files, measure, pinnedHeader])

  useLayoutEffect(() => {
    const scroller = list.current?.parentElement
    if (!scroller) return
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
  }, [measure])

  const rows: number[] = []
  for (let i = range.start; i < Math.min(range.end, files.length); i++) rows.push(i)
  // Keep browser focus and the source node of a drag intact during scrolling.
  const outside = (index: number) => index >= 0 && (index < range.start || index >= range.end)
  if (outside(focusedIndex)) rows.push(focusedIndex)
  if (draggedIndex !== focusedIndex && outside(draggedIndex)) rows.push(draggedIndex)
  if (outside(focusedIndex) || outside(draggedIndex)) rows.sort((a, b) => a - b)

  return (
    <div ref={list} style={{ position: 'relative', height: files.length * SONG_ROW_HEIGHT }}>
      {rows.map(i => {
        const file = files[i]
        return (
          <div key={file.path} style={{ position: 'absolute', insetInline: 0, top: i * SONG_ROW_HEIGHT }}
            onFocusCapture={() => setFocused({ path: file.path, index: i })}
            onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null) }}
            onDragStartCapture={() => setDragging({ path: file.path, index: i })}
            onDragEnd={() => setDragging(null)}
          >
            {renderRow(file, i)}
          </div>
        )
      })}
    </div>
  )
}
