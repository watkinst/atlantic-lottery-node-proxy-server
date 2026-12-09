import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import { clearCache } from './cache'
import { URL_BASE } from './config'
import { preloadGame, preloadGames } from './preload'

const DRAW_DATES = ['2024-12-07', '2024-12-04', '2024-11-30']

/**
 * Formats a local draw date the way the Atlantic Lottery API does, at 23:29:59 Atlantic time
 * @param {string} date Draw date formatted as YYYY-MM-DD
 * @returns {string} e.g. '/Date(1733628599000-0400)/'
 */
const toApiDate = (date: string): string => `/Date(${Date.parse(`${date}T23:29:59-04:00`)}-0400)/`

describe('preloading', () => {
  let upstreamCalls: string[]
  let failingPaths: Set<string>
  let warnings: string[]

  beforeEach(() => {
    clearCache()
    upstreamCalls = []
    failingPaths = new Set()
    warnings = []

    mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
      const path = String(input).slice(URL_BASE.length)
      upstreamCalls.push(path)

      if (failingPaths.has(path)) return new Response('Server error', { status: 500 })
      if (path === '/draw_dates/Lotto649') return Response.json({ draw_dates: DRAW_DATES.map(date => ({ draw_date: toApiDate(date) })) })

      const drawMatch = /^\/draw\/Lotto649\/(.+)$/.exec(path)
      if (drawMatch) return Response.json([{ game: 'Lotto649', draw_date: toApiDate(drawMatch[1]), last_edit_date: toApiDate(drawMatch[1]), next_draw: null }])

      return new Response('Not found', { status: 404 })
    })

    mock.method(console, 'warn', (message: string) => { warnings.push(message) })
  })

  afterEach(() => {
    mock.restoreAll()
  })

  it("loads a game's draw dates and every draw on them", async () => {
    assert.equal(await preloadGame('Lotto649'), 0)
    assert.deepEqual(upstreamCalls.toSorted(), ['/draw_dates/Lotto649', ...DRAW_DATES.map(date => `/draw/Lotto649/${date}`)].toSorted())
  })

  it('fetches nothing again while everything is still cached', async () => {
    await preloadGame('Lotto649')
    upstreamCalls = []

    await preloadGame('Lotto649')
    assert.deepEqual(upstreamCalls, [])
  })

  it('counts a draw that fails to load, loads the others, and tries it again next time', async () => {
    failingPaths.add(`/draw/Lotto649/${DRAW_DATES[1]}`)
    assert.equal(await preloadGame('Lotto649'), 1)

    failingPaths.clear()
    upstreamCalls = []
    assert.equal(await preloadGame('Lotto649'), 0)
    assert.deepEqual(upstreamCalls, [`/draw/Lotto649/${DRAW_DATES[1]}`])
  })

  it('logs failures and carries on with the next game, without throwing', async () => {
    failingPaths.add(`/draw/Lotto649/${DRAW_DATES[0]}`)

    await preloadGames(['NoSuchGame', 'Lotto649'])

    assert.equal(warnings.length, 2)
    assert.match(warnings[0], /^Preloading NoSuchGame failed: /)
    assert.equal(warnings[1], 'Preloading Lotto649: 1 of its draws failed to load')
    assert.ok(upstreamCalls.includes(`/draw/Lotto649/${DRAW_DATES[2]}`))
  })
})
