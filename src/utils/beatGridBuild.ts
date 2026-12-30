// ── File beat + bar grid honouring the FULL tempo map AND every time-
// signature change. Shared by midiParser.ts (the app's parsed file) and the
// lean tempo-warning analysis (tempoTrustAnalyze.ts), so both always agree
// on where the file's own bar lines fall. `header` is @tonejs/midi's Header
// (ticksToSeconds() is exact against its tempo map). ────────────────────
export interface GridHeader {
  ppq: number
  timeSignatures: { ticks: number; timeSignature: number[] }[]
  ticksToSeconds(ticks: number): number
  secondsToTicks(seconds: number): number
}

export function buildFileGrid(header: GridHeader, duration: number): { barTimes: number[]; beatTimes: number[] } {
  const barTimes: number[] = []
  const beatTimes: number[] = []
  const ppq = header.ppq
  const sigList = header.timeSignatures
  let sig = sigList[0]?.timeSignature ?? [4, 4]
  let sigCursor = 0
  const endTick = header.secondsToTicks(duration) + ppq * 4
  let tick = 0
  let guard = 0
  while (tick < endTick && guard++ < 100000) {
    while (sigCursor < sigList.length && sigList[sigCursor].ticks <= tick) sig = sigList[sigCursor++].timeSignature
    const [num, den] = sig
    if (!(num > 0) || !(den > 0)) break
    const barTime = header.ticksToSeconds(tick)
    barTimes.push(barTime)
    beatTimes.push(barTime)
    const beatTick = (ppq * 4) / den
    for (let b = 1; b < num; b++) beatTimes.push(header.ticksToSeconds(tick + b * beatTick))
    tick += beatTick * num
  }
  return { barTimes, beatTimes }
}
