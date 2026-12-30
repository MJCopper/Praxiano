import { useEffect, useRef, useState } from 'react'
import { staffScan } from '../../practice/staffScan'
import { t } from '../../utils/i18n'
export function ScoreScan({ review }: { review: (notes: ReturnType<typeof staffScan>) => void }) {
  const [clef, set] = useState('pair')
  const [bpm, tempo] = useState(90)
  const [page, select] = useState(1)
  const [busy, loading] = useState(false)
  const [message, status] = useState('')
  const generation = useRef(0)
  useEffect(
    () => () => {
      generation.current++
    },
    [],
  )
  async function read(file: File) {
    const id = ++generation.current
    loading(true)
    status('')
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    try {
      if (/\.pdf$/i.test(file.name)) {
        const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs')
        pdf.GlobalWorkerOptions.workerSrc = (
          await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
        ).default
        const task = pdf.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false })
        try {
          const p = await (await task.promise).getPage(page)
          const size = p.getViewport({ scale: 1 })
          const viewport = p.getViewport({ scale: Math.min(1800 / size.width, 3000 / size.height) })
          canvas.width = viewport.width
          canvas.height = viewport.height
          await p.render({ canvas, canvasContext: ctx, viewport }).promise
        } finally {
          await task.destroy()
        }
      } else {
        const bitmap = await createImageBitmap(file)
        const scale = Math.min(1800 / bitmap.width, 3000 / bitmap.height)
        canvas.width = bitmap.width * scale
        canvas.height = bitmap.height * scale
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        bitmap.close()
      }
      if (generation.current !== id) return
      const notes = staffScan(ctx.getImageData(0, 0, canvas.width, canvas.height), clef, 60 / bpm)
      if (notes.length) review(notes)
      else status(t`No filled notes detected.`)
    } catch {
      status(t`Could not read this page.`)
    } finally {
      loading(false)
      canvas.width = 0
    }
  }
  return (
    <details className="ws-tool-panel">
      <summary>{t`Scan a printed score · experimental`}</summary>
      <small>{t`Use a straight, clean page. Filled heads only, one beat per column. Check clefs, accidentals, rests and timing manually.`}</small>
      <fieldset disabled={busy} className="training-row">
        <select value={clef} onChange={(e) => set(e.target.value)}>
          <option value="pair">{t`Grand staff`}</option>
          <option value="treble">{t`Treble`}</option>
          <option value="bass">{t`Bass`}</option>
        </select>
        <label>
          {t`PDF page`}{' '}
          <input
            type="number"
            min="1"
            value={page}
            onChange={(e) => select(Math.max(1, Math.floor(+e.target.value)))}
          />
        </label>
        <label>
          BPM{' '}
          <input
            type="number"
            min="20"
            max="300"
            value={bpm}
            onChange={(e) => tempo(Math.max(20, Math.min(300, +e.target.value)))}
          />
        </label>
        <input
          type="file"
          aria-label={t`Printed score`}
          accept=".pdf,image/*"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void read(f)
            e.target.value = ''
          }}
        />
      </fieldset>
      {busy ? '…' : message}
    </details>
  )
}
