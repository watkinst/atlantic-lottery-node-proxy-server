import { createApp } from './app'
import { startCacheSweep } from './cache'
import { PORT, PRELOAD_GAMES, SHUTDOWN_TIMEOUT_MS } from './config'
import { startPreloading } from './preload'

startCacheSweep()
startPreloading(PRELOAD_GAMES)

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
