import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { describe, it } from 'node:test'
import { mapWithConcurrency } from './concurrency'

describe('mapWithConcurrency', () => {
  it('returns results in the same order as the items', async () => {
    // Later items finish first, so the order can't come from completion order
    const results = await mapWithConcurrency([30, 20, 10, 0], 4, async (ms) => {
      await sleep(ms)
      return ms * 2
    })

    assert.deepEqual(results, [60, 40, 20, 0])
  })

  it('never runs more than limit calls at once', async () => {
    let inFlight = 0
    let maxInFlight = 0

    await mapWithConcurrency(Array.from({ length: 20 }, (_, i) => i), 3, async () => {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      await sleep(5)
      inFlight--
    })

    assert.equal(maxInFlight, 3)
  })

  it('returns an empty array for no items', async () => {
    assert.deepEqual(await mapWithConcurrency([], 5, async (item) => item), [])
  })

  it('rejects if any call rejects', async () => {
    await assert.rejects(
      mapWithConcurrency([1, 2, 3], 2, async (item) => {
        if (item === 2) throw new Error('failed on 2')
        return item
      }),
      { message: 'failed on 2' }
    )
  })
})
