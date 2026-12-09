import { getFormattedDraw, getFormattedDrawDates } from './atlantic-lottery-api'
import { mapWithConcurrency } from './concurrency'
import { MAX_CONCURRENT_UPSTREAM_REQUESTS, PRELOAD_INTERVAL_MS } from './config'

/**
 * Loads a game's draw dates and every draw on them into the cache. Anything still cached isn't fetched again.
 * A draw that fails to load is skipped, so the others still load; it's tried again on the next run.
 * @param {string} game A game name, e.g. 'Lotto649'
 * @returns {Promise<number>} The number of draws that failed to load
 * @throws {ApiError} If the game's draw dates can't be loaded
 */
export const preloadGame = async (game: string): Promise<number> => {
  const drawDates = await getFormattedDrawDates(game)
  let failures = 0

  await mapWithConcurrency(drawDates, MAX_CONCURRENT_UPSTREAM_REQUESTS, async (date) => {
    try {
      await getFormattedDraw(game, date)
    } catch {
      failures++
    }
  })

  return failures
}

/**
 * Preloads each game in turn, so they share MAX_CONCURRENT_UPSTREAM_REQUESTS rather than multiply it. Failures are
 * logged rather than thrown, since preloading only speeds requests up.
 * @param {string[]} games Game names, e.g. ['LottoMax30', 'Lotto649']
 * @returns {Promise<void>} Resolves when every game has been tried
 */
export const preloadGames = async (games: string[]): Promise<void> => {
  for (const game of games) {
    try {
      const failures = await preloadGame(game)
      if (failures) console.warn(`Preloading ${game}: ${failures} of its draws failed to load`)
    } catch (error) {
      console.warn(`Preloading ${game} failed: ${(error as Error).message}`)
    }
  }
}

/**
 * Preloads the games now, logging how long it took, and then every PRELOAD_INTERVAL_MS, skipping a run if the last
 * one hasn't finished. unref() lets the process exit without waiting on the timer.
 * @param {string[]} games Game names, e.g. ['LottoMax30', 'Lotto649']
 * @returns {NodeJS.Timeout | undefined} The interval timer, or undefined if there are no games to preload
 */
export const startPreloading = (games: string[]): NodeJS.Timeout | undefined => {
  if (!games.length) return undefined

  let running = false

  /**
   * Runs one preload of every game, unless one is already running
   * @returns {Promise<void>}
   */
  const run = async (): Promise<void> => {
    if (running) return

    running = true

    try {
      await preloadGames(games)
    } finally {
      running = false
    }
  }

  const started = Date.now()
  void run().then(() => console.log(`Preloaded ${games.join(', ')} in ${Date.now() - started} ms`))

  return setInterval(run, PRELOAD_INTERVAL_MS).unref()
}
