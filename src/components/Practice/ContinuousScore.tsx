// Adapted from HOAI-droid/Pianooo SheetView.tsx (3c09a3a, GPL-3.0).
// Praxiano, 2026-12-29. Fixed slot geometry keeps seeks stable on mixed-size PDFs.
// Only visible pages and one neighbour per side have canvases.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject, type ReactNode } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { t } from '../../utils/i18n'

type Props = {
  doc: PDFDocumentProxy
  panel: RefObject<HTMLDivElement | null>
  page: number
  size: number[]
  zoom: number
  fit: string
  onScrollPage: (page: number) => void
  overlay: (page: number) => ReactNode
  onTap: (page: number, x: number, y: number) => void
}
export default function ContinuousScore({
  doc,
  panel,
  page,
  size,
  zoom,
  fit,
  onScrollPage,
  overlay,
  onTap,
}: Props) {
  const [ratio, setRatio] = useState(1.414)
  const [first, setFirst] = useState(page)
  const seen = useRef(page)
  const width = Math.max(
    1,
    (fit === 'page' ? Math.min(size[0] - 12, (size[1] - 12) / ratio) : size[0] - 12) * zoom,
  )
  const height = Math.max(1, width * ratio)
  const stride = height + 12
  const start = Math.max(1, first - 1)
  const count = Math.min(doc.numPages - start + 1, Math.ceil(size[1] / stride) + 3)
  useEffect(() => {
    let live = true
    void doc
      .getPage(1)
      .then((p) => {
        const base = p.getViewport({ scale: 1 })
        if (live) setRatio(base.height / base.width)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [doc])
  const report = useRef(onScrollPage)
  report.current = onScrollPage
  useLayoutEffect(() => {
    const el = panel.current
    if (!el) return
    const observe = () => {
      const current = Math.min(
        doc.numPages,
        Math.floor((el.scrollTop + Math.min(height * 0.35, el.clientHeight * 0.35)) / stride) + 1,
      )
      setFirst(Math.max(1, Math.floor(el.scrollTop / stride) + 1))
      if (current !== seen.current) {
        seen.current = current
        report.current(current)
      }
    }
    el.scrollTop = (seen.current - 1) * stride
    observe()
    el.addEventListener('scroll', observe, { passive: true })
    return () => el.removeEventListener('scroll', observe)
  }, [panel, stride, doc, height])
  useLayoutEffect(() => {
    if (page === seen.current || !panel.current) return
    seen.current = page
    panel.current.scrollTop = (page - 1) * stride
    setFirst(page)
  }, [page, stride, panel])
  return (
    <div
      style={{
        position: 'relative',
        margin: '0 auto',
        width,
        height: doc.numPages * stride + Math.max(0, size[1] - stride),
      }}
    >
      {Array.from({ length: count }, (_, i) => start + i).map((n) => (
        <div
          key={n}
          data-page={n}
          style={{
            position: 'absolute',
            top: (n - 1) * stride,
            left: 0,
            width,
            height,
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <Page doc={doc} n={n} width={width} height={height} budget={Math.floor(8000000 / count)} onTap={onTap}>
            {overlay(n)}
          </Page>
        </div>
      ))}
    </div>
  )
}

function Page({
  doc,
  n,
  width,
  height,
  budget,
  onTap,
  children,
}: {
  doc: PDFDocumentProxy
  n: number
  width: number
  height: number
  budget: number
  onTap: Props['onTap']
  children: ReactNode
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [error, failed] = useState(false)
  useEffect(() => {
    let live = true,
      cancel = () => {}
    const el = canvas.current!
    el.style.visibility = 'hidden'
    failed(false)
    async function draw() {
      const page = await doc.getPage(n)
      if (!live) return
      const base = page.getViewport({ scale: 1 })
      const scale = Math.min(width / base.width, height / base.height)
      const view = page.getViewport({ scale })
      const ratio = Math.min(
        devicePixelRatio,
        Math.sqrt(budget / (view.width * view.height)),
        4096 / Math.max(view.width, view.height),
      )
      const viewport = page.getViewport({ scale: scale * ratio })
      const target = el.ownerDocument.createElement('canvas')
      target.width = Math.ceil(viewport.width)
      target.height = Math.ceil(viewport.height)
      try {
        const task = page.render({ canvas: target, viewport })
        cancel = () => task.cancel()
        await task.promise
        if (!live) return
        el.width = target.width
        el.height = target.height
        el.style.width = view.width + 'px'
        el.style.height = view.height + 'px'
        el.getContext('2d')!.drawImage(target, 0, 0)
        el.style.visibility = 'visible'
      } finally {
        target.width = target.height = 0
        page.cleanup()
      }
    }
    void draw().catch(() => {
      if (live) failed(true)
    })
    return () => {
      live = false
      cancel()
      el.width = el.height = 0
    }
  }, [doc, n, width, height, budget])
  return (
    <div style={{ position: 'relative', width: 'max-content' }}>
      {error && <span>{t`Page rendering failed. Try another PDF.`}</span>}
      <canvas
        ref={canvas}
        style={{ display: 'block' }}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          onTap(n, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)
        }}
      />
      {children}
    </div>
  )
}
