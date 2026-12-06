import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import { cached, clearCache, sweepExpiredEntries } from './cache'

describe('cache', () => {
  beforeEach(() => {
    clearCache()
    mock.timers.enable({ apis: ['Date'], now: 0 })
  })

  afterEach(() => {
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

  it('sweeps only expired entries', async () => {
    await cached('short', 1000, async () => 'short')
    await cached('long', 5000, async () => 'long')
    mock.timers.tick(1000)

    assert.equal(sweepExpiredEntries(), 1)

    const longLoad = mock.fn(async () => 'reloaded')
    assert.equal(await cached('long', 5000, longLoad), 'long')
    assert.equal(longLoad.mock.callCount(), 0)
  })
})
