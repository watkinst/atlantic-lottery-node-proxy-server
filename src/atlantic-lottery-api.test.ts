import assert from 'node:assert/strict'
import { afterEach, describe, it, mock } from 'node:test'
import { ApiError } from './api-error'
import { fetchJson, getGameStatus } from './atlantic-lottery-api'
import { URL_BASE } from './config'

/**
 * Replaces fetch with a stub that returns or throws the given value
 * @param {() => Promise<Response>} implementation What the stubbed fetch does
 * @returns {void}
 */
const stubFetch = (implementation: () => Promise<Response>): void => {
  mock.method(globalThis, 'fetch', implementation)
}

/**
 * Asserts that a promise rejects with an ApiError with the given status code
 * @param {Promise<unknown>} promise The promise to check
 * @param {number} statusCode The expected status code
 * @returns {Promise<void>}
 */
const assertRejectsWithStatus = (promise: Promise<unknown>, statusCode: number): Promise<void> => {
  return assert.rejects(promise, (error: unknown) => error instanceof ApiError && error.statusCode === statusCode)
}

describe('fetchJson', () => {
  afterEach(() => {
    mock.restoreAll()
  })

  it('requests the path relative to URL_BASE and returns the parsed JSON', async () => {
    stubFetch(async () => Response.json({ ok: true }))

    assert.deepEqual(await fetchJson('/latest'), { ok: true })

    const [url] = (globalThis.fetch as unknown as ReturnType<typeof mock.fn>).mock.calls[0].arguments
    assert.equal(url, `${URL_BASE}/latest`)
  })

  it('throws a 404 ApiError when the upstream returns 404', async () => {
    stubFetch(async () => new Response('Not found', { status: 404 }))
    await assertRejectsWithStatus(fetchJson('/latest'), 404)
  })

  it('throws a 502 ApiError when the upstream returns an error status', async () => {
    stubFetch(async () => new Response('Server error', { status: 500 }))
    await assertRejectsWithStatus(fetchJson('/latest'), 502)
  })

  it('throws a 502 ApiError when the upstream returns invalid JSON', async () => {
    stubFetch(async () => new Response('<html>Not JSON</html>'))
    await assertRejectsWithStatus(fetchJson('/latest'), 502)
  })

  it('throws a 502 ApiError when the upstream cannot be reached', async () => {
    stubFetch(async () => { throw new TypeError('fetch failed') })
    await assertRejectsWithStatus(fetchJson('/latest'), 502)
  })

  it('throws a 504 ApiError when the upstream times out', async () => {
    stubFetch(async () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError') })
    await assertRejectsWithStatus(fetchJson('/latest'), 504)
  })

  it('keeps the original error as the cause', async () => {
    const networkError = new TypeError('fetch failed')
    stubFetch(async () => { throw networkError })

    await assert.rejects(fetchJson('/latest'), (error: unknown) => (error as Error).cause === networkError)
  })
})

describe('getGameStatus', () => {
  const DAY_MS = 24 * 60 * 60 * 1000
  const LATEST_DRAW = '2024-12-07T23:29:59.000-04:00'

  it('treats a game drawn in the last 90 days as current', () => {
    assert.equal(getGameStatus(LATEST_DRAW, Date.parse(LATEST_DRAW) + 90 * DAY_MS), 'current')
  })

  it('treats a game with no draw for more than 90 days as discontinued', () => {
    assert.equal(getGameStatus(LATEST_DRAW, Date.parse(LATEST_DRAW) + 90 * DAY_MS + 1), 'discontinued')
  })
})
