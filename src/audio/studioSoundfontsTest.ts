import assert from 'node:assert/strict'
import { createStudioSoundfontLoader } from './studioSoundfonts'

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}

export async function runStudioSoundfontsTest(): Promise<number> {
  const base = 'GeneralUser-GS'
  const reads: string[] = [], added: string[] = []
  const installed = new Set([base])
  const readStarted = deferred(), finishRead = deferred()
  const addStarted = deferred(), finishAdd = deferred()
  const banks = {
    priorityOrder: [base],
    async setPriority(order: string[]) { this.priorityOrder = order },
    async addSoundBank(_bytes: ArrayBuffer, id: string) {
      if (id === 'invalid') throw new Error('malformed bank')
      assert(!installed.has(id))
      added.push(id)
      if (id === 'slow-add') {
        addStarted.resolve()
        await finishAdd.promise
      }
      installed.add(id)
    },
    async deleteSoundBank(id: string) { assert(installed.delete(id)) },
  }
  const select = createStudioSoundfontLoader(banks, async id => {
    reads.push(id)
    if (id === 'slow-read') {
      readStarted.resolve()
      await finishRead.promise
    }
    return id === 'missing' ? null : new ArrayBuffer(1)
  })

  const first = select('first')
  assert.equal(select('first'), first)
  await first
  assert.deepEqual(banks.priorityOrder, ['first', base])
  assert.deepEqual(reads, ['first'])

  const obsoleteRead = select('slow-read')
  await readStarted.promise
  const skipped = select('skipped')
  const latest = select('latest')
  assert.deepEqual([...installed], [base, 'first'])
  finishRead.resolve()
  await Promise.all([obsoleteRead, skipped, latest])
  assert.deepEqual(reads, ['first', 'slow-read', 'latest'])
  assert.deepEqual(added, ['first', 'latest'])
  assert.deepEqual([...installed], [base, 'latest'])

  await assert.rejects(select('missing'), /not available/)
  await assert.rejects(select('invalid'), /malformed bank/)
  assert.deepEqual([...installed], [base, 'latest'])

  const obsoleteAdd = select('slow-add')
  await addStarted.promise
  const reset = select('generaluser-gs')
  assert.deepEqual([...installed], [base, 'latest'])
  finishAdd.resolve()
  await Promise.all([obsoleteAdd, reset])
  assert.deepEqual([...installed], [base])
  assert.equal(reads.includes('generaluser-gs'), false)
  assert.equal(added.includes('slow-add'), true)

  await select('latest')
  assert.deepEqual(banks.priorityOrder, ['latest', base])
  assert.deepEqual([...installed], [base, 'latest'])
  return 0
}
