import { scheduleVisualTimeline } from './visualTimeline'

export async function runVisualTimelineTest(): Promise<number> {
  let failures = 0
  const check = (condition: boolean, message: string) => {
    if (!condition) { failures++; console.error('FAIL:', message) }
  }
  const seen: number[] = []
  await new Promise<void>(resolve => {
    scheduleVisualTimeline([{ at: 0, id: 2 }, { at: -1, id: 1 }, { at: 0, id: 3 }], event => {
      seen.push(event.id)
      if (event.id === 3) resolve()
    })
  })
  check(seen.join(',') === '1,2,3', 'events run in time order, with stable ties')

  const future = Array.from({ length: 20000 }, (_, at) => ({ at }))
  const cancel = scheduleVisualTimeline(future, () => seen.push(4))
  cancel()
  await new Promise(resolve => setTimeout(resolve, 10))
  check(seen.length === 3, 'cancelling a long timeline removes its pending callback')
  console.log(`visualTimeline: ${2 - failures} passed, ${failures} failed`)
  return failures
}
