import assert from 'node:assert/strict'
import { Server } from 'node:http'
import { AddressInfo } from 'node:net'
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test'
import { Express } from 'express'
import { createApp } from './app'
import { clearCache } from './cache'
import { LATEST_TTL_MS, URL_BASE } from './config'
import { DrawData } from './models/draw-data'

// Kept before fetch is stubbed, so tests can still make real requests to the local test server
const realFetch = globalThis.fetch

// Draw dates in Atlantic time (UTC-04:00 in December), newest first
const DRAW_DATES = ['2024-12-07', '2024-12-04', '2024-11-30']

// The tests run as if it were this time, so the draws above are recent
const NOW = Date.parse('2024-12-10T12:00:00-04:00')

// A game whose last draw was long ago. Like some real discontinued games, it has no list of draw dates.
const DISCONTINUED_DRAW_DATE = '2016-08-24'

/**
 * Starts a server for an app on a free port
 * @param {Express} app The app to serve
 * @returns {Promise<{ server: Server, url: string }>} The server and its base URL
 */
const listen = async (app: Express): Promise<{ server: Server, url: string }> => {
  const server = app.listen(0)
  await new Promise(resolve => server.once('listening', resolve))
  return { server, url: `http://localhost:${(server.address() as AddressInfo).port}` }
}

/**
 * Formats a local draw date the way the Atlantic Lottery API does, at 23:29:59 Atlantic time
 * @param {string} date Draw date formatted as YYYY-MM-DD
 * @returns {string} e.g. '/Date(1733628599000-0400)/'
 */
const toApiDate = (date: string): string => `/Date(${Date.parse(`${date}T23:29:59-04:00`)}-0400)/`

/**
 * Builds a minimal draw as the Atlantic Lottery API would return it
 * @param {string} game Game name
 * @param {string} date Draw date formatted as YYYY-MM-DD
 * @returns {DrawData} The draw
 */
const drawFixture = (game: string, date: string): DrawData => ({
  draw: {
    providerdrawId: `${game}-${date}`,
    bonus_number: '07',
    prize_payouts: [],
    tag: null,
    tag_prize_payouts: null,
    winning_numbers: ['01', '02', '03', '04', '05', '06']
  },
  draw_date: toApiDate(date),
  game,
  guaranteed_draws: null,
  last_edit_date: toApiDate(date),
  next_draw: null,
  promotional_draws: null,
  standard_balls: 6,
  jackpot_balls: 0,
  jackpot_ball_drawn: false
})

/**
 * The fake Atlantic Lottery API's response for a path
 * @param {string} path Path relative to URL_BASE
 * @returns {unknown} The response body, or undefined for a 404
 */
const upstreamResponse = (path: string): unknown => {
  if (path === '/latest') {
    return [drawFixture('Lotto649', DRAW_DATES[0]), drawFixture('LottoMax', DRAW_DATES[1]), drawFixture('ShaBam', DISCONTINUED_DRAW_DATE)]
  }
  if (path === '/latest/Lotto649') return [drawFixture('Lotto649', DRAW_DATES[0])]
  if (path === '/latest/ShaBam') return [drawFixture('ShaBam', DISCONTINUED_DRAW_DATE)]
  if (path === '/draw_dates/Lotto649') return { draw_dates: DRAW_DATES.map(date => ({ draw_date: toApiDate(date) })) }
  if (path === '/draw_dates/ShaBam') return { draw_dates: [] }

  const drawMatch = /^\/draw\/(Lotto649|ShaBam)\/(.+)$/.exec(path)
  if (drawMatch) return [drawFixture(drawMatch[1], drawMatch[2])]

  return undefined
}

describe('app', () => {
  let server: Server
  let baseUrl: string
  let upstreamCalls: string[]
  let upstreamFails: boolean

  /**
   * Sends a GET request to a test server
   * @param {string} path Request path, e.g. '/latest'
   * @param {{ url?: string, headers?: Record<string, string> }} [options] The server's base URL (defaults to the shared test server) and request headers
   * @returns {Promise<{ status: number, headers: Headers, body: any }>} The response status, headers and parsed JSON body
   */
  const get = async (
    path: string,
    { url = baseUrl, headers }: { url?: string, headers?: Record<string, string> } = {}
  ): Promise<{ status: number, headers: Headers, body: any }> => {
    const response = await realFetch(`${url}${path}`, { headers })
    return { status: response.status, headers: response.headers, body: await response.json() }
  }

  before(async () => {
    // A high limit, so the rate limiter never interferes with the other tests
    ({ server, url: baseUrl } = await listen(createApp({ rateLimitMaxRequests: 10_000 })))
  })

  after(() => {
    server.close()
  })

  beforeEach(() => {
    mock.timers.enable({ apis: ['Date'], now: NOW })
    clearCache()
    upstreamCalls = []
    upstreamFails = false

    mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
      const path = String(input).slice(URL_BASE.length)
      upstreamCalls.push(path)

      if (upstreamFails) return new Response('Server error', { status: 500 })

      const body = upstreamResponse(path)
      return body === undefined ? new Response('Not found', { status: 404 }) : Response.json(body)
    })

    mock.method(console, 'error', () => {}) // Keep expected 5xx logs out of the test output
  })

  afterEach(() => {
    mock.restoreAll()
    mock.timers.reset()
  })

  describe('headers', () => {
    it('sets the CORS header on successful responses', async () => {
      const { status, headers } = await get('/latest')

      assert.equal(status, 200)
      assert.equal(headers.get('access-control-allow-origin'), '*')
    })

    it('sets the CORS header on error responses', async () => {
      const { status, headers } = await get('/latest/Nope')

      assert.equal(status, 400)
      assert.equal(headers.get('access-control-allow-origin'), '*')
    })

    it('lets browsers and CDNs cache responses for as long as the server caches their data', async () => {
      const cacheControl = async (path: string): Promise<string | null> => (await get(path)).headers.get('cache-control')

      assert.equal(await cacheControl('/games'), 'public, max-age=3600')
      assert.equal(await cacheControl('/latest'), 'public, max-age=120')
      assert.equal(await cacheControl('/latest/Lotto649'), 'public, max-age=120')
      assert.equal(await cacheControl('/draw_dates/Lotto649'), 'public, max-age=600')
      assert.equal(await cacheControl('/draws/Lotto649/3'), 'public, max-age=600')
      assert.equal(await cacheControl(`/draw/Lotto649/${DRAW_DATES[0]}`), 'public, max-age=600')
      assert.equal(await cacheControl(`/discontinued/draw/ShaBam/${DISCONTINUED_DRAW_DATE}`), 'public, max-age=86400')
    })

    it('stops browsers and CDNs caching errors and health checks', async () => {
      assert.equal((await get('/latest/Nope')).headers.get('cache-control'), 'no-store')
      assert.equal((await get('/nope')).headers.get('cache-control'), 'no-store')
      assert.equal((await get('/health')).headers.get('cache-control'), 'no-store')
    })

    it('does not send X-Powered-By', async () => {
      const { headers } = await get('/latest')
      assert.equal(headers.get('x-powered-by'), null)
    })
  })

  describe('GET /health', () => {
    it('reports the server is running without calling the Atlantic Lottery API', async () => {
      const { status, body } = await get('/health')

      assert.equal(status, 200)
      assert.deepEqual(body, { status: 'ok' })
      assert.deepEqual(upstreamCalls, [])
    })
  })

  describe('compression', () => {
    /**
     * Requests the largest test response, asking for the given encodings
     * @param {string} acceptEncoding The Accept-Encoding header to send
     * @returns {Promise<{ status: number, headers: Headers, body: any }>} The response, decompressed by fetch
     */
    const getDraws = (acceptEncoding: string) => get('/draws/Lotto649/3', { headers: { 'Accept-Encoding': acceptEncoding } })

    it('compresses responses for clients that accept it', async () => {
      const { headers } = await getDraws('gzip')
      assert.equal(headers.get('content-encoding'), 'gzip')
    })

    it('does not compress responses for clients that do not accept it', async () => {
      const { headers } = await getDraws('identity')
      assert.equal(headers.get('content-encoding'), null)
    })

    it('returns the same JSON whether or not it was compressed', async () => {
      const compressed = await getDraws('gzip')
      const uncompressed = await getDraws('identity')

      assert.deepEqual(compressed.body, uncompressed.body)
    })
  })

  describe('GET /games', () => {
    it('lists every game with its status and latest draw date', async () => {
      const { status, body } = await get('/games')

      assert.equal(status, 200)
      assert.deepEqual(body, [
        { game: 'Lotto649', status: 'current', latest_draw_date: '2024-12-07T23:29:59.000-04:00' },
        { game: 'LottoMax', status: 'current', latest_draw_date: '2024-12-04T23:29:59.000-04:00' },
        { game: 'ShaBam', status: 'discontinued', latest_draw_date: '2016-08-24T23:29:59.000-04:00' }
      ])
    })
  })

  describe('GET /latest', () => {
    it('returns the latest draws of current games, with dates converted to ISO 8601', async () => {
      const { status, body } = await get('/latest')

      assert.equal(status, 200)
      assert.deepEqual(body.map((draw: DrawData) => draw.game), ['Lotto649', 'LottoMax'])
      assert.equal(body[0].draw_date, '2024-12-07T23:29:59.000-04:00')
    })
  })

  describe('GET /latest/:game', () => {
    it('returns the latest draw for a game', async () => {
      const { status, body } = await get('/latest/Lotto649')

      assert.equal(status, 200)
      assert.equal(body.game, 'Lotto649')
    })

    it('rejects a game the Atlantic Lottery API does not list', async () => {
      const { status, body } = await get('/latest/Nope')

      assert.equal(status, 400)
      assert.equal(body.error, 'Invalid game! Please use one of: Lotto649, LottoMax.')
    })

    it('rejects a discontinued game, naming the endpoint to use instead', async () => {
      const { status, body } = await get('/latest/ShaBam')

      assert.equal(status, 400)
      assert.equal(body.error, 'Invalid game! ShaBam is discontinued: use /discontinued/latest/ShaBam.')
    })
  })

  describe('caching the latest draws', () => {
    it('serves repeated requests from the cache until LATEST_TTL_MS has passed', async () => {
      await get('/latest/Lotto649')
      await get('/latest/Lotto649')
      assert.equal(upstreamCalls.filter(path => path === '/latest/Lotto649').length, 1)

      mock.timers.tick(LATEST_TTL_MS)
      await get('/latest/Lotto649')
      assert.equal(upstreamCalls.filter(path => path === '/latest/Lotto649').length, 2)
    })

    it('shares one request for every game between /latest and /games', async () => {
      await get('/latest')
      await get('/games')
      await get('/discontinued/latest')

      assert.equal(upstreamCalls.filter(path => path === '/latest').length, 1)
    })

    it('keeps serving the last results while the Atlantic Lottery API is failing', async () => {
      mock.method(console, 'warn', () => {})
      const { body: before } = await get('/latest/Lotto649')

      mock.timers.tick(LATEST_TTL_MS)
      upstreamFails = true
      const { status, body } = await get('/latest/Lotto649')

      assert.equal(status, 200)
      assert.deepEqual(body, before)
    })
  })

  describe('GET /draw_dates/:game', () => {
    it('returns the draw dates as YYYY-MM-DD', async () => {
      const { status, body } = await get('/draw_dates/Lotto649')

      assert.equal(status, 200)
      assert.deepEqual(body, DRAW_DATES)
    })
  })

  describe('GET /draw/:game/:date', () => {
    it('returns the draw for a valid date', async () => {
      const { status, body } = await get('/draw/Lotto649/2024-12-04')

      assert.equal(status, 200)
      assert.equal(body.draw_date, '2024-12-04T23:29:59.000-04:00')
    })

    it('rejects a date in the wrong format', async () => {
      const { status, body } = await get('/draw/Lotto649/Dec-4-2024')

      assert.equal(status, 400)
      assert.equal(body.error, 'Invalid date! Please use the format YYYY-MM-DD.')
    })

    it('rejects a date that is not a draw date', async () => {
      const { status, body } = await get('/draw/Lotto649/2024-12-05')

      assert.equal(status, 400)
      assert.match(body.error, /^Invalid date!/)
    })
  })

  describe('GET /draws/:game/:count', () => {
    it('returns the most recent draws, newest first', async () => {
      const { status, body } = await get('/draws/Lotto649/2')

      assert.equal(status, 200)
      assert.deepEqual(body.map((draw: DrawData) => draw.draw_date.slice(0, 10)), DRAW_DATES.slice(0, 2))
    })

    it('serves repeated requests from the cache', async () => {
      await get('/draws/Lotto649/3')
      const callsAfterFirstRequest = upstreamCalls.length

      await get('/draws/Lotto649/3')

      assert.equal(upstreamCalls.length, callsAfterFirstRequest)
    })

    for (const count of ['0', '-5', '2.5', '1e2', 'abc']) {
      it(`rejects a count of ${count}`, async () => {
        const { status, body } = await get(`/draws/Lotto649/${count}`)

        assert.equal(status, 400)
        assert.equal(body.error, 'Invalid draw count! Please use a positive integer value.')
      })
    }

    it('rejects a count larger than the number of draws available', async () => {
      const { status, body } = await get('/draws/Lotto649/4')

      assert.equal(status, 400)
      assert.equal(body.error, 'Invalid draw count! There are 3 Lotto649 draws available.')
    })
  })

  describe('discontinued games', () => {
    it('lists the latest draws of discontinued games only', async () => {
      const { status, body } = await get('/discontinued/latest')

      assert.equal(status, 200)
      assert.deepEqual(body.map((draw: DrawData) => draw.game), ['ShaBam'])
    })

    it("returns a discontinued game's latest draw", async () => {
      const { status, body } = await get('/discontinued/latest/ShaBam')

      assert.equal(status, 200)
      assert.equal(body.draw_date, '2016-08-24T23:29:59.000-04:00')
    })

    it('rejects a current game, naming the endpoint to use instead', async () => {
      const { status, body } = await get('/discontinued/draw_dates/Lotto649')

      assert.equal(status, 400)
      assert.equal(body.error, 'Invalid game! Lotto649 is a current game: use /draw_dates/Lotto649.')
    })

    it('returns a draw by date when the game has no list of draw dates', async () => {
      const { status, body } = await get('/discontinued/draw/ShaBam/2016-08-24')

      assert.equal(status, 200)
      assert.equal(body.game, 'ShaBam')
    })

    it('explains that recent draws cannot be counted without a list of draw dates', async () => {
      const { status, body } = await get('/discontinued/draws/ShaBam/2')

      assert.equal(status, 404)
      assert.match(body.error, /no list of ShaBam draw dates/)
    })

    it('treats a game as discontinued once its latest draw is more than 90 days old', async () => {
      mock.timers.setTime(Date.parse('2025-03-08T00:00:00-04:00')) // 91 days after Lotto649's latest draw

      assert.deepEqual((await get('/discontinued/latest')).body.map((draw: DrawData) => draw.game), ['Lotto649', 'LottoMax', 'ShaBam'])
    })
  })

  describe('errors', () => {
    it('returns a JSON 404 for an unknown endpoint', async () => {
      const { status, body } = await get('/nope')

      assert.equal(status, 404)
      assert.deepEqual(body, { error: 'Invalid endpoint!' })
    })

    it('returns a 400 for a malformed URL', async () => {
      const { status } = await get('/latest/%E0%A4%A')
      assert.equal(status, 400)
    })

    it('returns a 502 and logs the error when the Atlantic Lottery API fails', async () => {
      upstreamFails = true

      const { status, body } = await get('/latest')

      assert.equal(status, 502)
      assert.deepEqual(body, { error: 'The Atlantic Lottery API could not be reached or returned an error.' })
      assert.equal((console.error as unknown as ReturnType<typeof mock.fn>).mock.callCount(), 1)
    })
  })

  describe('rate limiting', () => {
    let limitedServer: Server | undefined

    afterEach(() => {
      limitedServer?.close()
      limitedServer = undefined
    })

    /**
     * Starts a separate server whose rate limit is low enough to reach in a test
     * @param {number} trustProxy Number of proxies in front of the server
     * @returns {Promise<string>} The server's base URL
     */
    const listenWithLowLimit = async (trustProxy: number): Promise<string> => {
      const { server, url } = await listen(createApp({ rateLimitMaxRequests: 2, trustProxy }))
      limitedServer = server
      return url
    }

    it('returns a JSON 429 with a Retry-After header once a client exceeds the limit', async () => {
      const url = await listenWithLowLimit(0)

      assert.equal((await get('/latest', { url })).status, 200)
      assert.equal((await get('/latest', { url })).status, 200)
      const { status, headers, body } = await get('/latest', { url })

      assert.equal(status, 429)
      assert.deepEqual(body, { error: 'Too many requests! Please try again later.' })
      assert.ok(headers.get('retry-after'))
      assert.equal(headers.get('access-control-allow-origin'), '*')
    })

    it('does not limit health checks', async () => {
      const url = await listenWithLowLimit(0)

      for (let i = 0; i < 3; i++) await get('/latest', { url })

      assert.equal((await get('/health', { url })).status, 200)
    })

    it('limits each client separately when behind a trusted proxy', async () => {
      const url = await listenWithLowLimit(1)
      const firstClient = { url, headers: { 'X-Forwarded-For': '203.0.113.1' } }
      const secondClient = { url, headers: { 'X-Forwarded-For': '203.0.113.2' } }

      await get('/latest', firstClient)
      await get('/latest', firstClient)

      assert.equal((await get('/latest', firstClient)).status, 429)
      assert.equal((await get('/latest', secondClient)).status, 200)
    })
  })
})
