import { useState } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import {
  hasVersionSwitch,
  switchVersion,
  useSongVersions,
  VERSION_KINDS,
  type VersionKind,
} from '../../practice/songVersions'
import { t } from '../../utils/i18n'
import './arrangementPicker.css'

export function arrangementName(kind: VersionKind) {
  return kind === 'written' ? t`Original` : kind === 'easier' ? t`Simple piano` : t`Melody on top`
}

export function QuickArrangements({ close }: { close: () => void }) {
  const versions = useSongVersions()
  if (!versions.current || !hasVersionSwitch(versions)) return null
  return (
    <details key={versions.of}>
      <summary>
        {t`Version`} · {arrangementName(versions.current)}
      </summary>
      <ArrangementPicker close={close} />
    </details>
  )
}

export function ArrangementPicker({ close, readyOnly = false }: { close?: () => void; readyOnly?: boolean }) {
  const versions = useSongVersions()
  const [failure, setFailure] = useState<string | null>(null)
  const { current, kinds, switching } = versions
  const available = VERSION_KINDS.filter(
    (k) => kinds[k] && (!readyOnly || (k !== current && kinds[k]?.ready)),
  )
  if (!hasVersionSwitch(versions) || !available.length) return null
  const descriptions = {
    written: t`The original arrangement.`,
    easier: t`Left hand plays bass. Right hand plays chords.`,
    tune: t`Right hand plays the melody above the chords.`,
  }
  async function choose(kind: VersionKind) {
    setFailure(null)
    const result = await switchVersion(kind)
    if (result === 'opened') close?.()
    if (result === 'failed') setFailure(versions.of)
  }
  return (
    <div className="arrangement-picker" role="group" aria-label={t`Version of the song`}>
      {readyOnly && <strong>{t`Ready to practise`}</strong>}
      {available.map((kind) => {
        const file = kinds[kind]!
        const selected = kind === current
        const status =
          switching === kind
            ? t`Opening…`
            : selected
              ? t`Current`
              : file.ready
                ? t`Ready`
                : file.noPiano
                  ? t`No piano part`
                  : t`Needs preparation`
        return (
          <button
            key={kind}
            data-hint={file.path}
            aria-current={selected ? 'true' : undefined}
            disabled={selected || !!switching}
            onClick={() => void choose(kind)}
          >
            <span>
              <strong>{arrangementName(kind)}</strong>
              <small>{descriptions[kind]}</small>
            </span>
            <span>
              {status}
              {selected ? <Check size={15} /> : <ChevronRight size={15} />}
            </span>
          </button>
        )
      })}
      {failure && failure === versions.of && (
        <small role="alert">{t`Could not open this version. Check that the file is available and try again.`}</small>
      )}
      {!readyOnly && (
        <>
          <small>{t`Your position and loop follow the same bars.`}</small>
          {!kinds.written && <small>{t`The original file is missing from this folder.`}</small>}
          {(!kinds.easier || !kinds.tune) && (
            <small>
              {t`Use Lesson arranger in the Playback Editor to create`}{' '}
              {arrangementName(!kinds.easier ? 'easier' : 'tune')}.
            </small>
          )}
        </>
      )}
    </div>
  )
}
