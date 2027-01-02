import { useEffect, useRef, useState } from 'react'
import { Piano, Check } from 'lucide-react'
import { useLiveKeys } from '../../store/liveKeys'
import { useStore } from '../../store'
import { detectChord, localizeChord } from '../../utils/chordDetection'
import { getNoteName } from '../../utils/noteNames'
import { useToPlay } from '../../practice/practiceLights'
import { chordForKeyboard, type ShownChord } from '../../practice/chordForKeyboard'
import { lockChord } from '../../utils/lockChord'
import { t } from '../../utils/i18n'
import Tooltip from '../Tooltip'
import { ContextMenu, ContextMenuItem, ContextMenuDivider, useMenuDismiss } from '../ContextMenu'
import { featLabel, Reserve } from './practiceBar'

// The name of a set of notes: a chord's name, a single note's name, or nothing
function useChordName(notes: number[] | Set<number>, settle = 0): string {
  const naming = useStore(s => s.noteNaming)
  const accidentals = useStore(s => s.accidentals)
  const style = useStore(s => s.chordNamingStyle)
  const [name, setName] = useState('')
  const key = [...notes].sort((a, b) => a - b).join()
  useEffect(() => {
    const id = setTimeout(() => {
      const list = key ? key.split(',').map(Number) : []
      const nn = naming === 'sargam' || naming === 'hidden' ? 'english' : naming
      if (!list.length) { setName(''); return }
      const raw = list.length >= 2 ? detectChord(new Set(list)) : null
      setName(raw ? (localizeChord(raw, nn, accidentals, style) ?? raw) : getNoteName(list[0], nn, accidentals))
    }, settle)
    return () => clearTimeout(id)
  }, [key, naming, accidentals, style, settle])
  return name
}

// Where you are, in bars (19. 12.: from the header to here, beside the chord)
function BarCount() {
  const total = useStore(s => s.barStarts.length)
  const bar = useStore(s => {
    let lo = 0, hi = s.barStarts.length
    while (lo < hi) { const m = (lo + hi) >> 1; if (s.barStarts[m] <= s.currentTime + 1e-6) lo = m + 1; else hi = m }
    return Math.max(1, lo)
  })
  return (
    <Tooltip title={t`Bar ${bar} of ${total}`} description={t`Where you are in the song, counted in bars.`} placement="top">
      <div data-practice-bar style={{ background: 'var(--bg-tile)', borderRadius: 4, height: 28, boxSizing: 'border-box', padding: '0 9px', display: 'flex', alignItems: 'center', fontFamily: 'var(--font-mono)', fontSize: 'var(--text-base)', lineHeight: 1 }}>
        <span style={{ color: 'var(--topbar-bar-number)', fontWeight: 700, minWidth: `${Math.max(2, String(total).length)}ch`, textAlign: 'right' }}>{bar}</span>
        <span style={{ color: 'var(--topbar-bar-total)' }}>|{total}</span>
      </div>
    </Tooltip>
  )
}

// Playback Controls shows one chord, the one your part plays next (as the
// keys light up) or the one in the keys you're holding. Right-click chooses
// which, and shows the chord on the keyboard to go through its inversions
const noNotes: number[] = []
export function PracticeChords() {
  const which = useStore(s => s.footerChord)
  // the song's chord (steady through fast runs), or every note of your part (Settings › Practice)
  const shows = useStore(s => s.toPlayShows)
  const toPlayNotes = useChordName(useToPlay(s => which === 'toPlay' && shows === 'notes' ? s.notes : noNotes))
  const songChord = useToPlay(s => which === 'toPlay' && shows !== 'notes' ? s.chord : null)
  // the song's chords come already named the player's way (as the chord display shows them)
  const toPlay = shows === 'notes' ? toPlayNotes : songChord ?? ''
  // read a moment after the last key change, so a rolled chord doesn't flicker
  const youPlay = useChordName(useLiveKeys(s => which === 'youPlay' ? s.midiHeldKeys : noNotes), 40)
  const name = which === 'toPlay' ? toPlay : youPlay
  const label = which === 'toPlay' ? t`To play:` : t`You play:`
  const playing = useStore(s => s.playbackState === 'playing')
  const anchor = useRef<HTMLDivElement>(null)
  // the chord as it was when the menu opened (the keys you hold may be let go before you choose)
  const [menu, setMenu] = useState<{ x: number; y: number; chord: ShownChord | null } | null>(null)
  const what = which === 'youPlay' ? t`The chord in the keys you're holding.`
    : shows === 'notes' ? t`What your part plays next.` : t`The song's chord where your next notes are.`
  return (
    <div data-ui="practice-chords" style={{ justifySelf: 'center', display: 'flex', alignItems: 'center', gap: 20 }}>
      <BarCount />
      <Tooltip title={which === 'toPlay' ? t`To play` : t`You play`} placement="top" disabled={!!menu}
        description={what + ' ' + (playing ? t`Pause, then right-click to show it on the keyboard.` : t`Right-click to show it on the keyboard.`)}>
        <div ref={anchor} style={{ display: 'flex', alignItems: 'center', gap: 10, height: 34 }}
          onContextMenu={e => {
            e.preventDefault()
            const r = e.currentTarget.getBoundingClientRect()
            setMenu({ x: r.left, y: r.top - 6, chord: chordForKeyboard(which) })
          }}>
          <Reserve options={[t`To play:`, t`You play:`].map((x, i) => <span key={i} style={featLabel}>{x}</span>)} align="end"><span style={featLabel}>{label}</span></Reserve>
          <span style={{ fontFamily: 'var(--font-ui)', fontSize: 20, fontWeight: 700, color: 'var(--text-active)', minWidth: 96, textAlign: 'left', whiteSpace: 'nowrap' }}>{name || '—'}</span>
        </div>
      </Tooltip>
      {menu && <ChordMenu {...menu} which={which} playing={playing} onClose={() => setMenu(null)} />}
    </div>
  )
}

function ChordMenu({ x, y, chord, which, playing, onClose }: { x: number; y: number; chord: ShownChord | null; which: 'toPlay' | 'youPlay'; playing: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useMenuDismiss(true, ref, onClose)
  const item = (v: 'toPlay' | 'youPlay', label: string) => (
    <ContextMenuItem on={which === v} onClick={() => { useStore.getState().setFooterChord(v); onClose() }}>
      <Check size={11} style={{ visibility: which === v ? 'visible' : 'hidden', flexShrink: 0 }} />
      {label}
    </ContextMenuItem>
  )
  return (
    <ContextMenu ref={ref} x={x} y={y} up minWidth={170} ariaLabel={t`Chord`} className="app-no-drag">
      {item('toPlay', t`To play`)}
      {item('youPlay', t`You play`)}
      <ContextMenuDivider />
      <ContextMenuItem disabled={!chord || playing} onClick={() => { if (chord) lockChord(chord.notes, chord.name, chord.inversion); onClose() }}>
        <Piano size={11} style={{ flexShrink: 0 }} />{t`Show chord on the keyboard`}
      </ContextMenuItem>
    </ContextMenu>
  )
}
