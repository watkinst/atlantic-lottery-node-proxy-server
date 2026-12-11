import { createApp } from './app'
import { startCacheSweep } from './cache'
import {
  DIGITALOCEAN_TOKEN,
  INDEXNOW_KEY,
  INDEXNOW_SITEMAP_URL,
  PORT,
  PRELOAD_GAMES,
  REDEPLOY_APP_ID,
  REDEPLOY_GAMES,
  SHUTDOWN_TIMEOUT_MS
} from './config'
import { startIndexNow } from './indexnow'
import { startPreloading } from './preload'
import { startRedeploying } from './redeploy'

startCacheSweep()
startPreloading(PRELOAD_GAMES)
// IndexNow is told what each redeploy changed, so it's only set up when there's something to redeploy
const notifyIndexNow = REDEPLOY_GAMES.length ? startIndexNow(INDEXNOW_SITEMAP_URL, INDEXNOW_KEY) : undefined
startRedeploying(REDEPLOY_GAMES, REDEPLOY_APP_ID, DIGITALOCEAN_TOKEN, notifyIndexNow)

const server = createApp().listen(PORT, () => console.log(`http://localhost:${PORT}`))

/**
 * Stops accepting connections and exits once the requests in progress have finished, or after SHUTDOWN_TIMEOUT_MS.
 * Hosting platforms send SIGTERM before replacing the server, e.g. when deploying a new version.
 * @param {NodeJS.Signals} signal The signal that asked the server to stop
 * @returns {void}
 */
const shutDown = (signal: NodeJS.Signals): void => {
  console.log(`${signal} received: finishing requests in progress before exiting`)

  server.close(() => process.exit(0))
  setTimeout(() => {
    console.error(`Requests still in progress after ${SHUTDOWN_TIMEOUT_MS / 1000} seconds: exiting anyway`)
    process.exit(1)
  }, SHUTDOWN_TIMEOUT_MS).unref()
}

process.once('SIGTERM', shutDown)
process.once('SIGINT', shutDown)
