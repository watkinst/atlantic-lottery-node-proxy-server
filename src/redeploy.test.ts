import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import { DIGITALOCEAN_API_URL, REDEPLOY_DELAY_MS, REDEPLOY_MAX_WAIT_MS } from './config'
import { DrawData } from './models/draw-data'
import { createRedeployWatcher, deployDigitalOceanApp, startRedeploying } from './redeploy'

const MINUTE_MS = 60 * 1000

/**
 * Makes a game's latest draw, with only the fields the watcher compares
 * @param {string} game e.g. 'Lotto649'
 * @param {string} date The draw's date, e.g. '2026-12-09'
 * @param {number} [jackpot] The next draw's jackpot
 * @returns {DrawData}
 */
const latest = (game: string, date: string, jackpot = 5_000_000): DrawData => {
  return { game, draw_date: date, next_draw: { jackpot } } as unknown as DrawData
}

describe('redeploying when the latest results change', () => {
  let deploys: number
  let failDeploys: boolean
  let watch: ReturnType<typeof createRedeployWatcher>

  beforeEach(() => {
    deploys = 0
    failDeploys = false
    watch = createRedeployWatcher(['Lotto649', 'DailyGrand'], async () => {
      if (failDeploys) throw new Error('DigitalOcean responded with status 401')
      deploys++
    })

    mock.method(console, 'log', () => {})
    mock.method(console, 'error', () => {})
  })

  afterEach(() => {
    mock.restoreAll()
  })

  it("doesn't deploy for the first results it sees, or for results that haven't changed", async () => {
    await watch([latest('Lotto649', '2026-12-09')], 0)
    await watch([latest('Lotto649', '2026-12-09')], REDEPLOY_MAX_WAIT_MS * 2)

    assert.equal(deploys, 0)
  })

  it('deploys once the results have stayed the same for REDEPLOY_DELAY_MS after a draw', async () => {
    await watch([latest('Lotto649', '2026-12-09')], 0)
    await watch([latest('Lotto649', '2026-12-12')], MINUTE_MS)
    await watch([latest('Lotto649', '2026-12-12')], MINUTE_MS + REDEPLOY_DELAY_MS - 1)
    assert.equal(deploys, 0)

    await watch([latest('Lotto649', '2026-12-12')], MINUTE_MS + REDEPLOY_DELAY_MS)
    assert.equal(deploys, 1)

    await watch([latest('Lotto649', '2026-12-12')], MINUTE_MS + REDEPLOY_DELAY_MS * 2)
    assert.equal(deploys, 1)
  })

  it('deploys for a new jackpot too', async () => {
    await watch([latest('Lotto649', '2026-12-09')], 0)
    await watch([latest('Lotto649', '2026-12-09', 20_000_000)], MINUTE_MS)
    await watch([latest('Lotto649', '2026-12-09', 20_000_000)], MINUTE_MS + REDEPLOY_DELAY_MS)

    assert.equal(deploys, 1)
  })

  it('waits for every change that comes out close together, and deploys them once', async () => {
    await watch([latest('Lotto649', '2026-12-09'), latest('DailyGrand', '2026-12-07')], 0)
    await watch([latest('Lotto649', '2026-12-12'), latest('DailyGrand', '2026-12-07')], MINUTE_MS)
    await watch([latest('Lotto649', '2026-12-12'), latest('DailyGrand', '2026-12-10')], 10 * MINUTE_MS)
    await watch([latest('Lotto649', '2026-12-12'), latest('DailyGrand', '2026-12-10')], MINUTE_MS + REDEPLOY_DELAY_MS)
    assert.equal(deploys, 0)

    await watch([latest('Lotto649', '2026-12-12'), latest('DailyGrand', '2026-12-10')], 10 * MINUTE_MS + REDEPLOY_DELAY_MS)
    assert.equal(deploys, 1)
  })

  it('deploys anyway once REDEPLOY_MAX_WAIT_MS has passed, if the results keep changing', async () => {
    await watch([latest('Lotto649', '2026-12-09')], 0)

    for (let time = MINUTE_MS, jackpot = 1; time <= REDEPLOY_MAX_WAIT_MS + MINUTE_MS; time += 5 * MINUTE_MS, jackpot++) {
      await watch([latest('Lotto649', '2026-12-09', jackpot)], time)
    }

    assert.equal(deploys, 1)
  })

  it('ignores the games it isn\'t watching', async () => {
    await watch([latest('LottoMax30', '2026-12-08')], 0)
    await watch([latest('LottoMax30', '2026-12-11')], MINUTE_MS)
    await watch([latest('LottoMax30', '2026-12-11')], MINUTE_MS + REDEPLOY_DELAY_MS)

    assert.equal(deploys, 0)
  })

  it('tries again on the next check if deploying fails', async () => {
    await watch([latest('Lotto649', '2026-12-09')], 0)
    await watch([latest('Lotto649', '2026-12-12')], MINUTE_MS)

    failDeploys = true
    await watch([latest('Lotto649', '2026-12-12')], MINUTE_MS + REDEPLOY_DELAY_MS)
    assert.equal(deploys, 0)

    failDeploys = false
    await watch([latest('Lotto649', '2026-12-12')], 3 * MINUTE_MS + REDEPLOY_DELAY_MS)
    assert.equal(deploys, 1)
  })
})

describe('deploying a DigitalOcean app', () => {
  let requests: { url: string, init: RequestInit }[]
  let status: number

  beforeEach(() => {
    requests = []
    status = 201

    mock.method(globalThis, 'fetch', async (input: string | URL | Request, init: RequestInit) => {
      requests.push({ url: String(input), init })
      return status === 201 ? Response.json({ deployment: { id: 'abc' } }, { status }) : Response.json({ message: 'Unable to authenticate you' }, { status })
    })
  })

  afterEach(() => {
    mock.restoreAll()
  })

  it('asks App Platform to rebuild and deploy the app', async () => {
    await deployDigitalOceanApp('app-id', 'token')

    assert.equal(requests.length, 1)
    assert.equal(requests[0].url, `${DIGITALOCEAN_API_URL}/apps/app-id/deployments`)
    assert.equal(requests[0].init.method, 'POST')
    assert.deepEqual(requests[0].init.headers, { Authorization: 'Bearer token', 'Content-Type': 'application/json' })
    assert.equal(requests[0].init.body, '{"force_build":true}')
  })

  it('throws with what DigitalOcean said if it refuses', async () => {
    status = 401

    await assert.rejects(deployDigitalOceanApp('app-id', 'expired'), /^Error: DigitalOcean responded with status 401: .*Unable to authenticate you/)
  })
})

describe('starting to redeploy', () => {
  let warnings: string[]

  beforeEach(() => {
    warnings = []
    mock.method(console, 'warn', (message: string) => { warnings.push(message) })
  })

  afterEach(() => {
    mock.restoreAll()
  })

  it('does nothing when no games are watched', () => {
    assert.equal(startRedeploying([], '', ''), undefined)
    assert.deepEqual(warnings, [])
  })

  it('warns, and does nothing, when games are watched but the app or token is missing', () => {
    assert.equal(startRedeploying(['Lotto649'], 'app-id', ''), undefined)
    assert.equal(startRedeploying(['Lotto649'], '', 'token'), undefined)
    assert.equal(warnings.length, 2)
    assert.match(warnings[0], /REDEPLOY_APP_ID or DIGITALOCEAN_TOKEN/)
  })
})
