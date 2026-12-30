import './handOptions.css'
import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { useStore } from '../../store'
import { buildKeyLayoutView } from '../../utils/keyLayout'
import { useGuideLights, litColour, setGuidePreview } from '../../practice/practiceLights'
import { t } from '../../utils/i18n'

type Options = {
  left: boolean
  right: boolean
  opacity: number
  motion: boolean
  ahead: number
  contrast: boolean
}
const useOptions = create<Options>(() => ({
  left: false,
  right: false,
  opacity: 0.8,
  motion: true,
  ahead: 0.25,
  contrast: false,
}))
function set(partial: Partial<Options>) {
  useOptions.setState(partial)
  void window.electronAPI.setPrefs({ handGuide: JSON.stringify(useOptions.getState()) }).catch(console.error)
}

// The overlay and both menus share one preference load.
let guideRequested = false
function useGuideOptions() {
  useEffect(() => {
    if (guideRequested) return
    guideRequested = true
    const initial = useOptions.getState()
    void window.electronAPI
      .getPrefs(['handGuide'])
      .then((values) => {
        if (!values.handGuide || useOptions.getState() !== initial) return
        const saved = JSON.parse(values.handGuide)
        useOptions.setState({
          left: saved.left === true,
          right: saved.right === true,
          motion: saved.motion !== false,
          contrast: saved.contrast === true,
          ahead: Number.isFinite(saved.ahead) ? Math.min(0.75, Math.max(0, saved.ahead)) : 0.25,
          opacity: Number.isFinite(saved.opacity) ? Math.max(0.2, Math.min(1, saved.opacity)) : 0.8,
        })
      })
      .catch((error) => {
        guideRequested = false
        console.error(error)
      })
  }, [])
  return useOptions()
}

export function HandOptions() {
  const options = useGuideOptions()
  const hints = useStore((s) => s.fingerHints)
  const keys = useStore((s) => s.practiceFingering)
  const score = useStore((s) => s.scoreOptions.fingering)
  const enabled = options.left || options.right
  const preview = Math.round(options.ahead * 1000)
  const opacity = Math.round(options.opacity * 100)
  return (
    <div className="finger-options">
      <label>
        <input
          type="checkbox"
          checked={hints}
          onChange={(e) => useStore.getState().setFingerHints(e.target.checked)}
        />
        {t`Suggested fingering`}
      </label>
      <small>{t`Suggestions fill gaps in your own fingering.`}</small>
      <div className="finger-pair" role="group" aria-label={t`Finger numbers`}>
        <button
          aria-pressed={keys}
          onClick={() => useStore.getState().setPracticeFingering(!keys)}
        >{t`Keyboard`}</button>
        <button
          aria-pressed={score}
          onClick={() => useStore.getState().setScoreOptions({ fingering: !score })}
        >{t`Notation`}</button>
      </div>
      <div className="finger-pair" role="group" aria-label={t`Hand guides`}>
        <button
          aria-pressed={options.left}
          onClick={() => set({ left: !options.left })}
        >{t`Left hand guide`}</button>
        <button
          aria-pressed={options.right}
          onClick={() => set({ right: !options.right })}
        >{t`Right hand guide`}</button>
      </div>
      {enabled && !keys && <div role="status">{t`Turn on Keyboard to see the hand guides.`}</div>}
      {enabled && keys && (
        <>
          <small>{t`Dashed circles show suggested fingers. Arrows show thumb crossings or finger changes.`}</small>
          <label className="finger-range">
            {t`Preview`}
            <output>{preview} ms</output>
            <input
              type="range"
              aria-label={t`Preview`}
              aria-valuetext={t`${preview} ms`}
              min={0}
              max={750}
              step={50}
              value={preview}
              onChange={(e) => set({ ahead: e.target.valueAsNumber / 1000 })}
            />
          </label>
          <label className="finger-range">
            {t`Opacity`}
            <output>{opacity}%</output>
            <input
              type="range"
              aria-label={t`Opacity`}
              aria-valuetext={opacity + '%'}
              min={20}
              max={100}
              step={10}
              value={opacity}
              onChange={(e) => set({ opacity: e.target.valueAsNumber / 100 })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={options.contrast}
              onChange={() => set({ contrast: !options.contrast })}
            />
            {t`High contrast`}
          </label>
          <label>
            <input
              type="checkbox"
              checked={options.motion}
              onChange={() => set({ motion: !options.motion })}
            />
            {t`Animate transitions`}
          </label>
        </>
      )}
    </div>
  )
}

export function HandGuide() {
  const options = useGuideOptions()
  useEffect(() => {
    setGuidePreview(options.left || options.right ? options.ahead : null)
  }, [options.left, options.right, options.ahead])
  useEffect(() => () => setGuidePreview(null), [])
  return (
    <>
      {options.left && <Hand side="L" />}
      {options.right && <Hand side="R" />}
    </>
  )
}

function Hand({ side }: { side: 'L' | 'R' }) {
  const lights = useGuideLights((s) => s.notes)
  const view = useStore((s) => s.keyView)
  const { opacity, motion, contrast } = useOptions()
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduced(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const notes = [...lights].filter(([, v]) => (v.noteHand ?? v.hand) === side && v.finger && v.finger <= 5)
  const prior = useRef<{ pitch: number; finger: number; at: number } | undefined>(undefined)
  const [cue, setCue] = useState('')
  const pitch = notes.length === 1 ? notes[0][0] : undefined
  const finger = notes.length === 1 ? notes[0][1].finger : undefined
  const song = useStore((s) => s.songKey)
  useEffect(() => {
    prior.current = undefined
    setCue('')
  }, [song])
  useEffect(() => {
    if (pitch === undefined || !finger) {
      setCue('')
      return
    }
    const prev = prior.current
    const at = performance.now()
    let label = ''
    if (prev && at - prev.at < 2000 && prev.finger !== finger) {
      const crossing = (pitch - prev.pitch) * (finger - prev.finger) * (side === 'L' ? -1 : 1) < 0
      if (pitch === prev.pitch || (crossing && (finger === 1 || prev.finger === 1)))
        label = prev.finger + ' → ' + finger
    }
    prior.current = { pitch, finger, at }
    setCue(label)
  }, [pitch, finger, side, song])
  if (!notes.length) return null
  const center = (pitch: number) => {
    const key = buildKeyLayoutView(view, pitch, pitch)[0]
    return (key.x + key.width / 2) * 100
  }
  const direction = side === 'L' ? -1 : 1
  const gap = Math.min(100 / view.vw, 4)
  const middle =
    notes.reduce((sum, [pitch, v]) => sum + center(pitch) - (v.finger! - 3) * gap * direction, 0) /
    notes.length
  const color = contrast ? (side === 'L' ? '#00eaff' : '#ffe130') : litColour(notes[0][1])
  const transition = motion && !reduced ? 'all 115ms ease-out' : 'none'
  return (
    <svg
      aria-hidden
      style={{
        pointerEvents: 'none',
        position: 'absolute',
        insetInline: 0,
        bottom: 0,
        width: '100%',
        height: 88,
        zIndex: 4,
        opacity,
      }}
    >
      <rect
        x={middle - gap * 1.75 + '%'}
        width={gap * 3.5 + '%'}
        height="36"
        rx="16"
        fill={color}
        style={{ transition }}
      />
      {cue && (
        <text
          x={middle + '%'}
          y={16}
          textAnchor="middle"
          fontSize={14}
          stroke="#15151c"
          strokeWidth={3}
          paintOrder="stroke"
          fill="white"
        >
          {cue}
        </text>
      )}
      {[1, 2, 3, 4, 5].map((f) => {
        const active = notes.find(([, v]) => v.finger === f)
        const x = middle + (f - 3) * gap * direction
        const tip = (active ? center(active[0]) : x) + '%'
        const y = active ? 77 : [42, 55, 61, 56, 45][f - 1]
        return (
          <g key={f}>
            <line
              x1={middle + (x - middle) * 0.65 + '%'}
              y1="22"
              x2={tip}
              y2={y}
              stroke={color}
              strokeWidth={active ? 13 : 8}
              strokeLinecap="round"
              opacity={active ? 1 : 0.55}
              style={{ transition }}
            />
            {active && (
              <>
                <circle
                  cx={tip}
                  cy={y}
                  r={10}
                  fill="#171721"
                  stroke={color}
                  strokeWidth={2}
                  strokeDasharray={active[1].suggested ? '3 2' : undefined}
                />
                <text x={tip} y={y + 4} textAnchor="middle" fill="white" fontSize={12}>
                  {f}
                </text>
              </>
            )}
          </g>
        )
      })}
    </svg>
  )
}
