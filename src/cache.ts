import { ApiError } from './api-error'
import { CACHE_SWEEP_INTERVAL_MS, STALE_IF_ERROR_MS } from './config'

interface Entry {
  expiresAt: number
  value: Promise<unknown>
}

const cache = new Map<string, Entry>()

/**
 * Whether an error means the Atlantic Lottery API failed (5xx), rather than that the data doesn't exist (4xx)
 * @param {unknown} error Why a load failed
 * @returns {boolean} true if stale data may be served in place of the error
 */
const isUpstreamFailure = (error: unknown): boolean => error instanceof ApiError && error.statusCode >= 500

/**
 * Returns the cached promise for key, or calls load and caches its promise for ttlMs.
 * Concurrent callers share one upstream request, and failed loads are evicted so they can be retried.
 * If a reload fails because the Atlantic Lottery API failed, the expired value is returned in place of the error,
 * as long as it expired less than STALE_IF_ERROR_MS ago. It stays expired, so the next request tries again.
 * @template T
 * @param {string} key Unique cache key, e.g. 'draw:Lotto649:2021-05-28'
 * @param {number} ttlMs How long the result stays cached, in milliseconds
 * @param {() => Promise<T>} load Fetches the value when it is not cached or has expired
 * @returns {Promise<T>} The cached or newly loaded value
 */
export const cached = <T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> => {
  const now = Date.now()
  const entry = cache.get(key)

  if (entry && entry.expiresAt > now) return entry.value as Promise<T>

  const stale = entry && now < entry.expiresAt + STALE_IF_ERROR_MS ? entry : undefined
  const loading = load()
  const value = stale
    ? loading.catch((error: unknown) => {
      if (!isUpstreamFailure(error)) throw error

      console.warn(`Serving stale ${key}: ${(error as Error).message}`)
      return stale.value as Promise<T>
    })
    : loading

  cache.set(key, { expiresAt: now + ttlMs, value })
  loading.catch(() => {
    if (cache.get(key)?.value !== value) return

    // Put back the stale entry, if any, so it can be served again while the Atlantic Lottery API is failing
    if (stale) cache.set(key, stale)
    else cache.delete(key)
  })

  return value
}

/**
 * Removes every entry that expired too long ago to be served in place of an error
 * @returns {number} The number of entries removed
 */
export const sweepExpiredEntries = (): number => {
  const now = Date.now()
  let removed = 0

  for (const [key, entry] of cache) {
    if (entry.expiresAt + STALE_IF_ERROR_MS <= now) {
      cache.delete(key)
      removed++
    }
  }

  return removed
}

/**
 * Starts periodically removing expired entries so the cache only holds recently requested data.
 * unref() lets the process exit without waiting on this timer.
 * @returns {NodeJS.Timeout} The interval timer, which can be passed to clearInterval() to stop sweeping
 */
export const startCacheSweep = (): NodeJS.Timeout => {
  return setInterval(sweepExpiredEntries, CACHE_SWEEP_INTERVAL_MS).unref()
}

/**
 * Removes every entry from the cache
 * @returns {void}
 */
export const clearCache = (): void => {
  cache.clear()
}
