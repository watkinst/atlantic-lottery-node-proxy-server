import { CACHE_SWEEP_INTERVAL_MS } from './config'

const cache = new Map<string, { expiresAt: number, value: Promise<unknown> }>()

/**
 * Returns the cached promise for key, or calls load and caches its promise for ttlMs.
 * Concurrent callers share one upstream request, and failed loads are evicted so they can be retried.
 * @template T
 * @param {string} key Unique cache key, e.g. 'draw:Lotto649:2021-05-28'
 * @param {number} ttlMs How long the result stays cached, in milliseconds
 * @param {() => Promise<T>} load Fetches the value when it is not cached or has expired
 * @returns {Promise<T>} The cached or newly loaded value
 */
export const cached = <T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> => {
  const entry = cache.get(key)

  if (entry && entry.expiresAt > Date.now()) return entry.value as Promise<T>

  const value = load()
  cache.set(key, { expiresAt: Date.now() + ttlMs, value })
  value.catch(() => {
    if (cache.get(key)?.value === value) cache.delete(key)
  })

  return value
}

/**
 * Removes every expired entry from the cache
 * @returns {number} The number of entries removed
 */
export const sweepExpiredEntries = (): number => {
  const now = Date.now()
  let removed = 0

  for (const [key, entry] of cache) {
    if (entry.expiresAt <= now) {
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
