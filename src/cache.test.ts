import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import { ApiError } from './api-error'
import { cached, clearCache, sweepExpiredEntries } from './cache'
import { STALE_IF_ERROR_MS } from './config'

describe('cache', () => {
  beforeEach(() => {
    clearCache()
    mock.timers.enable({ apis: ['Date'], now: 0 })
    mock.method(console, 'warn', () => {}) // Keep the stale data warnings out of the test output
  })

  afterEach(() => {
    mock.restoreAll()
    mock.timers.reset()
  })

  it('returns the cached value without calling load again before the TTL expires', async () => {
    const load = mock.fn(async () => 'value')

    assert.equal(await cached('key', 1000, load), 'value')
    mock.timers.tick(999)
    assert.equal(await cached('key', 1000, load), 'value')

    assert.equal(load.mock.callCount(), 1)
  })

  it('calls load again after the TTL expires', async () => {
    const load = mock.fn(async () => 'value')

    await cached('key', 1000, load)
    mock.timers.tick(1000)
    await cached('key', 1000, load)

    assert.equal(load.mock.callCount(), 2)
  })

  it('shares one load between concurrent callers', async () => {
    const load = mock.fn(async () => 'value')

    const results = await Promise.all([cached('key', 1000, load), cached('key', 1000, load)])

    assert.deepEqual(results, ['value', 'value'])
    assert.equal(load.mock.callCount(), 1)
  })

  it('does not cache failed loads', async () => {
    const failingLoad = mock.fn(async () => { throw new Error('failed') })
    const load = mock.fn(async () => 'value')

    await assert.rejects(cached('key', 1000, failingLoad), { message: 'failed' })
    assert.equal(await cached('key', 1000, load), 'value')

    assert.equal(load.mock.callCount(), 1)
  })

  it('sweeps only entries that expired too long ago to be served when the Atlantic Lottery API fails', async () => {
    await cached('short', 1000, async () => 'short')
    await cached('long', 5000, async () => 'long')

    mock.timers.tick(1000)
    assert.equal(sweepExpiredEntries(), 0)

    mock.timers.tick(STALE_IF_ERROR_MS)
    assert.equal(sweepExpiredEntries(), 1) // Only 'short'

    mock.timers.tick(4000)
    assert.equal(sweepExpiredEntries(), 1) // Now 'long' too
  })

  describe('when the Atlantic Lottery API fails', () => {
    const upstreamFailure = async (): Promise<string> => { throw new ApiError(502, 'The Atlantic Lottery API failed.') }

    it('serves the expired value in place of the error', async () => {
      await cached('key', 1000, async () => 'old')
      mock.timers.tick(1000)

      assert.equal(await cached('key', 1000, upstreamFailure), 'old')
      assert.equal((console.warn as unknown as ReturnType<typeof mock.fn>).mock.callCount(), 1)
    })

    it('shares the expired value with concurrent callers', async () => {
      await cached('key', 1000, async () => 'old')
      mock.timers.tick(1000)

      const results = await Promise.all([cached('key', 1000, upstreamFailure), cached('key', 1000, upstreamFailure)])

      assert.deepEqual(results, ['old', 'old'])
    })

    it('tries again on the next request, and caches the new value once it succeeds', async () => {
      await cached('key', 1000, async () => 'old')
      mock.timers.tick(1000)
      await cached('key', 1000, upstreamFailure)

      const load = mock.fn(async () => 'new')
      assert.equal(await cached('key', 1000, load), 'new')
      assert.equal(await cached('key', 1000, load), 'new')

      assert.equal(load.mock.callCount(), 1)
    })

    it('keeps serving the expired value until STALE_IF_ERROR_MS after it expired', async () => {
      await cached('key', 1000, async () => 'old')
      mock.timers.tick(1000 + STALE_IF_ERROR_MS - 1)
      assert.equal(await cached('key', 1000, upstreamFailure), 'old')

      mock.timers.tick(1)
      await assert.rejects(cached('key', 1000, upstreamFailure), { statusCode: 502 })
    })

    it('returns errors other than upstream failures, such as data that no longer exists', async () => {
      await cached('key', 1000, async () => 'old')
      mock.timers.tick(1000)

      await assert.rejects(cached('key', 1000, async () => { throw new ApiError(404, 'Not found.') }), { statusCode: 404 })
    })
  })
})
