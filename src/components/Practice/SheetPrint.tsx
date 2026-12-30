import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { t } from '../../utils/i18n'
import { printPages } from '../../practice/sheets'

// Render only selected pages. Each image is released before drawing the next.
export function SheetPrint({ doc, page }: { doc: PDFDocumentProxy; page: number }) {
  const [open, show] = useState(false)
  const [range, setRange] = useState('')
  const [status, message] = useState('')
  const [busy, working] = useState(false)
  const active = useRef(false)
  useEffect(
    () => () => {
      active.current = false
    },
    [doc],
  )
  async function print() {
    const pages = printPages(range, doc.numPages)
    if (!pages) {
      message(t`Choose valid pages, for example 1-3, 5.`)
      return
    }
    const api = window.electronAPI
    const id = crypto.randomUUID()
    working(true)
    active.current = true
    try {
      for (let i = 0; i < pages.length; i++) {
        if (!active.current) throw Error()
        message(t`Preparing page ${i + 1} of ${pages.length}`)
        const sheet = await doc.getPage(pages[i])
        const base = sheet.getViewport({ scale: 1 })
        const viewport = sheet.getViewport({ scale: Math.min(2400 / Math.max(base.width, base.height), 4) })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        try {
          await sheet.render({ canvas, viewport, intent: 'print' }).promise
          const image = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.95))
          if (!image || !active.current) throw Error()
          await api.sheetPrintPage(id, i, new Uint8Array(await image.arrayBuffer()))
        } finally {
          canvas.width = canvas.height = 0
          sheet.cleanup()
        }
      }
      if (!active.current) throw Error()
      await api.sheetPrintFinish(id, pages.length)
      message('')
      show(false)
    } catch {
      await api.sheetPrintFinish(id, 0).catch(() => {})
      message(active.current ? t`Printing failed. Check the printer and try again.` : '')
    } finally {
      active.current = false
      working(false)
    }
  }
  return (
    <>
      <button
        aria-expanded={open}
        disabled={busy}
        onClick={() => {
          show(!open)
          message('')
        }}
      >{t`Print`}</button>
      {open && (
        <>
          <input
            aria-label={t`Print pages`}
            disabled={busy}
            style={{ width: 100 }}
            placeholder={t`All pages`}
            value={range}
            onChange={(e) => setRange(e.target.value)}
          />
          <button disabled={busy} onClick={() => setRange(String(page))}>{t`Current page`}</button>
          <button disabled={busy} onClick={() => void print()}>{t`Print selected pages`}</button>
          {busy && (
            <button
              onClick={() => {
                active.current = false
              }}
            >{t`Cancel`}</button>
          )}
          <small role="status">{status}</small>
        </>
      )}
    </>
  )
}
