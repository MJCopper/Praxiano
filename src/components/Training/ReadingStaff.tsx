import { useLayoutEffect, useRef } from 'react'
import { Renderer, Stave, StaveNote, Voice, Formatter } from 'vexflow/bravura'
import { spell } from '../../notation/score'
import type { Reading } from '../../practice/training'
import { t } from '../../utils/i18n'

export function ReadingStaff({ mode, notes, index }: { mode: Reading; notes: number[]; index: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.replaceChildren()
    const renderer = new Renderer(el, Renderer.Backends.SVG)
    const height = mode === 'grand' ? 210 : 116
    renderer.resize(420, height)
    const ctx = renderer.getContext()
    const clefs: ('treble' | 'bass')[] = mode === 'grand' ? ['treble', 'bass'] : [mode]
    const lines = clefs.map((clef, row) => {
      const stave = new Stave(8, 4 + row * 94, 402).addClef(clef).addTimeSignature('4/4')
      stave.setContext(ctx).draw()
      const symbols = notes.map((pitch, i) => {
        const rest = mode === 'grand' && (pitch >= 60) !== (clef === 'treble')
        const key = rest ? (clef === 'treble' ? 'b/4' : 'd/3') : spell(pitch, 0)
        const symbol = new StaveNote({ clef, keys: [key], duration: rest ? 'qr' : 'q', autoStem: true })
        const color = rest || i < index ? '#787878' : i === index ? '#5d3aba' : '#161622'
        return symbol.setStyle({ fillStyle: color, strokeStyle: color })
      })
      const voice = new Voice({ numBeats: 4, beatValue: 4 }).addTickables(symbols)
      return { stave, voice }
    })
    const start = Math.max(...lines.map(line => line.stave.getNoteStartX()))
    const formatter = new Formatter()
    for (const { stave, voice } of lines) {
      stave.setNoteStartX(start)
      formatter.joinVoices([voice])
    }
    formatter.format(lines.map(line => line.voice), 390 - start)
    for (const { stave, voice } of lines) voice.draw(ctx, stave)
    el.querySelector('svg')?.setAttribute('viewBox', '0 0 420 ' + height)
  }, [mode, notes, index])
  return <div ref={ref} className="training-staff" role="img" aria-label={t`Sight-reading · four quarter notes`} />
}
