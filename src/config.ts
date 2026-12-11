const MINUTE_MS = 60 * 1000
const DAY_MS = 24 * 60 * MINUTE_MS

/**
 * Reads a comma-separated list of game names from an environment variable
 * @param {string | undefined} value e.g. 'LottoMax30, Lotto649'
 * @returns {string[]} e.g. ['LottoMax30', 'Lotto649'], or [] if the variable isn't set
 */
const parseGames = (value: string | undefined): string[] => (value ?? '').split(',').map(game => game.trim()).filter(Boolean)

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
export const PRELOAD_GAMES = parseGames(process.env.PRELOAD_GAMES)

// How often the preloaded games are refreshed. Only what has expired is fetched again, so this is cheap: shorter than
// RECENT_DRAW_TTL_MS, so the newest draws are rarely missing from the cache for long.
export const PRELOAD_INTERVAL_MS = 5 * MINUTE_MS

// Games whose latest results are watched, so that a static site that builds them into its pages can be rebuilt when
// they change: after a draw, and when the next jackpot is announced. A comma-separated list, e.g. 'LottoMax30,Lotto649'.
// The site is redeployed on DigitalOcean App Platform, so REDEPLOY_APP_ID and DIGITALOCEAN_TOKEN must be set too.
// Nothing is watched by default.
export const REDEPLOY_GAMES = parseGames(process.env.REDEPLOY_GAMES)
export const REDEPLOY_APP_ID = process.env.REDEPLOY_APP_ID ?? '' // From the app's address: cloud.digitalocean.com/apps/<ID>
export const DIGITALOCEAN_TOKEN = process.env.DIGITALOCEAN_TOKEN ?? '' // A token allowed to read and update apps
export const DIGITALOCEAN_API_URL = 'https://api.digitalocean.com/v2'

// How often the watched games' latest results are checked: as often as they're refreshed in the cache
export const REDEPLOY_CHECK_INTERVAL_MS = LATEST_TTL_MS

// How long the results must stay the same before the site is redeployed. The site's build fetches them through this
// server's cache, and through any CDN in front of it, and each can hold a response for as long as the longest TTL
// below. After twice that, plus a minute's margin, the build gets only fresh results, and changes that come out
// together, such as a draw and its prize breakdown, are deployed together.
export const REDEPLOY_DELAY_MS = 2 * Math.max(LATEST_TTL_MS, DRAW_DATES_TTL_MS, RECENT_DRAW_TTL_MS) + MINUTE_MS

// If the results keep changing, the site is redeployed anyway once this long has passed since the first change
export const REDEPLOY_MAX_WAIT_MS = 60 * MINUTE_MS

// After each redeploy, the pages that are new or have a new lastmod date in the site's sitemap are sent to IndexNow,
// which tells the search engines that use it (Bing and Yandex, and through Bing, DuckDuckGo and Yahoo) to fetch them
// again. INDEXNOW_KEY must also be served at the site's root as a text file named after it and holding only the key,
// e.g. https://example.com/<key>.txt. Off unless both are set, and only used when redeploying is.
export const INDEXNOW_SITEMAP_URL = process.env.INDEXNOW_SITEMAP_URL ?? '' // e.g. 'https://example.com/sitemap.xml'
export const INDEXNOW_KEY = process.env.INDEXNOW_KEY ?? '' // 8 to 128 letters, digits and dashes
export const INDEXNOW_API_URL = 'https://api.indexnow.org/indexnow'

// After a redeploy starts, the sitemap is checked this often until the new version of the site is live
export const INDEXNOW_CHECK_INTERVAL_MS = MINUTE_MS

// App Platform usually deploys in a few minutes. If the sitemap hasn't changed after this long, the redeploy either
// failed or changed no dated page, and nothing is sent.
export const INDEXNOW_MAX_WAIT_MS = 30 * MINUTE_MS

// If the Atlantic Lottery API fails, cached data that expired less than this long ago is served in place of an error
export const STALE_IF_ERROR_MS = DAY_MS

// How long the server waits for requests in progress to finish when it's asked to stop, before exiting anyway
export const SHUTDOWN_TIMEOUT_MS = 10 * 1000
