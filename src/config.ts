const MINUTE_MS = 60 * 1000
const DAY_MS = 24 * 60 * MINUTE_MS

export const PORT = Number(process.env.PORT) || 3001

// Number of proxies (e.g. a hosting platform's load balancer) in front of the server. Express needs this
// to read each client's real IP from X-Forwarded-For, which rate limiting depends on. 0 when run directly.
export const TRUST_PROXY = Number(process.env.TRUST_PROXY) || 0

export const RATE_LIMIT_WINDOW_MS = MINUTE_MS
export const RATE_LIMIT_MAX_REQUESTS = 60 // Per client IP, per window

export const URL_BASE = 'https://dsc.alc.ca/api/winning_numbers'
export const UPSTREAM_TIMEOUT_MS = 10 * 1000
export const MAX_CONCURRENT_UPSTREAM_REQUESTS = 5

// How long each kind of data is cached. Responses tell browsers and CDNs to reuse them for the same length of time.
export const LATEST_TTL_MS = 2 * MINUTE_MS // Short, so new results appear soon after a draw
export const GAMES_TTL_MS = 60 * MINUTE_MS
export const DISCONTINUED_AFTER_MS = 90 * DAY_MS // A game with no draw for this long is treated as discontinued
export const DRAW_DATES_TTL_MS = 10 * MINUTE_MS
export const RECENT_DRAW_TTL_MS = 10 * MINUTE_MS // Recent results may still be edited (e.g. prize breakdowns)
export const PAST_DRAW_TTL_MS = DAY_MS
export const RECENT_DRAW_WINDOW_MS = 7 * DAY_MS
export const CACHE_SWEEP_INTERVAL_MS = 10 * MINUTE_MS

// Games whose draw dates and draws are loaded into the cache when the server starts, and kept there, so the first
// request for them doesn't wait on one Atlantic Lottery API request per draw. A comma-separated list, e.g.
// 'LottoMax30,Lotto649'. None by default.
export const PRELOAD_GAMES = (process.env.PRELOAD_GAMES ?? '').split(',').map(game => game.trim()).filter(Boolean)

// How often the preloaded games are refreshed. Only what has expired is fetched again, so this is cheap: shorter than
// RECENT_DRAW_TTL_MS, so the newest draws are rarely missing from the cache for long.
export const PRELOAD_INTERVAL_MS = 5 * MINUTE_MS

// If the Atlantic Lottery API fails, cached data that expired less than this long ago is served in place of an error
export const STALE_IF_ERROR_MS = DAY_MS

// How long the server waits for requests in progress to finish when it's asked to stop, before exiting anyway
export const SHUTDOWN_TIMEOUT_MS = 10 * 1000
