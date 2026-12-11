import { getFormattedLatestDraws } from './atlantic-lottery-api'
import {
  DIGITALOCEAN_API_URL,
  REDEPLOY_CHECK_INTERVAL_MS,
  REDEPLOY_DELAY_MS,
  REDEPLOY_MAX_WAIT_MS,
  UPSTREAM_TIMEOUT_MS
} from './config'
import { DrawData } from './models/draw-data'

const MINUTE_MS = 60 * 1000

/**
 * Asks DigitalOcean App Platform to rebuild and deploy an app, as its control panel's "Force rebuild and deploy" does
 * @param {string} appId The app's ID, e.g. from cloud.digitalocean.com/apps/<ID>
 * @param {string} token A DigitalOcean token allowed to read and update apps
 * @returns {Promise<void>} Resolves once the deployment has been started
 * @throws {Error} If DigitalOcean can't be reached or refuses, e.g. because the token has expired
 */
export const deployDigitalOceanApp = async (appId: string, token: string): Promise<void> => {
  const response = await fetch(`${DIGITALOCEAN_API_URL}/apps/${encodeURIComponent(appId)}/deployments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ force_build: true }),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
  })

  if (!response.ok) throw new Error(`DigitalOcean responded with status ${response.status}: ${(await response.text()).slice(0, 200)}`)

  await response.body?.cancel()
}

/**
 * Watches games' latest results and deploys once they have changed and then stayed the same for REDEPLOY_DELAY_MS,
 * or once REDEPLOY_MAX_WAIT_MS has passed since the first change. A game's first results are only remembered, since
 * there's nothing to compare them with. If deploying fails, the next check tries again.
 * Checks must not overlap: wait for each to finish before starting the next.
 * @param {string[]} games Game names, e.g. ['LottoMax30', 'Lotto649']
 * @param {() => Promise<void>} deploy Starts a deployment, throwing if it can't
 * @returns {(draws: DrawData[], now?: number) => Promise<void>} Checks the latest draws of every game (others are
 * ignored), deploying if it's time to
 */
export const createRedeployWatcher = (games: string[], deploy: () => Promise<void>) => {
  const seen = new Map<string, string>()
  let firstChange: number | undefined
  let lastChange: number | undefined

  return async (draws: DrawData[], now: number = Date.now()): Promise<void> => {
    for (const draw of draws) {
      if (!games.includes(draw.game)) continue

      const results = JSON.stringify(draw)
      const previous = seen.get(draw.game)
      seen.set(draw.game, results)

      if (previous === undefined || previous === results) continue

      console.log(`${draw.game}'s latest results changed: redeploying once they've been the same for ${REDEPLOY_DELAY_MS / MINUTE_MS} minutes`)
      firstChange ??= now
      lastChange = now
    }

    if (firstChange === undefined || lastChange === undefined) return
    if (now - lastChange < REDEPLOY_DELAY_MS && now - firstChange < REDEPLOY_MAX_WAIT_MS) return

    try {
      await deploy()
      firstChange = lastChange = undefined
      console.log('Redeploy started')
    } catch (error) {
      console.error(`Redeploying failed, so trying again on the next check: ${(error as Error).message}`)
    }
  }
}

/**
 * Checks the games' latest results now and then every REDEPLOY_CHECK_INTERVAL_MS, redeploying the DigitalOcean app
 * when they change (see createRedeployWatcher), and skipping a check if the last one hasn't finished. unref() lets the
 * process exit without waiting on the timer.
 * @param {string[]} games Game names, e.g. ['LottoMax30', 'Lotto649']
 * @param {string} appId The DigitalOcean app to redeploy
 * @param {string} token A DigitalOcean token allowed to read and update apps
 * @param {() => Promise<void>} [onDeployStarted] Called, without waiting for it, each time a redeploy starts, e.g. to
 * tell IndexNow what changed once it's live
 * @returns {NodeJS.Timeout | undefined} The interval timer, or undefined if there's nothing to watch or a setting is
 * missing
 */
export const startRedeploying = (
  games: string[],
  appId: string,
  token: string,
  onDeployStarted?: () => Promise<void>
): NodeJS.Timeout | undefined => {
  if (!games.length) return undefined

  if (!appId || !token) {
    console.warn('REDEPLOY_GAMES is set, but REDEPLOY_APP_ID or DIGITALOCEAN_TOKEN isn\'t, so nothing will be redeployed')
    return undefined
  }

  const watch = createRedeployWatcher(games, async () => {
    await deployDigitalOceanApp(appId, token)
    void onDeployStarted?.()
  })
  let running = false

  /**
   * Runs one check, unless one is already running. Failures are logged, and the next check tries again.
   * @returns {Promise<void>}
   */
  const run = async (): Promise<void> => {
    if (running) return

    running = true

    try {
      await watch(await getFormattedLatestDraws('current'))
    } catch (error) {
      console.warn(`Checking the latest results to redeploy failed: ${(error as Error).message}`)
    } finally {
      running = false
    }
  }

  console.log(`Redeploying when the latest ${games.join(', ')} results change`)
  void run()

  return setInterval(run, REDEPLOY_CHECK_INTERVAL_MS).unref()
}
