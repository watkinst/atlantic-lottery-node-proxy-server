const MINUTE_MS = 60 * 1000
const DAY_MS = 24 * 60 * MINUTE_MS

export const PORT = Number(process.env.PORT) || 3001

export const URL_BASE = 'https://dsc.alc.ca/api/winning_numbers'
export const UPSTREAM_TIMEOUT_MS = 10 * 1000
export const MAX_CONCURRENT_UPSTREAM_REQUESTS = 5

export const VALID_GAMES_TTL_MS = 60 * MINUTE_MS
export const DRAW_DATES_TTL_MS = 10 * MINUTE_MS
export const RECENT_DRAW_TTL_MS = 10 * MINUTE_MS // Recent results may still be edited (e.g. prize breakdowns)
export const PAST_DRAW_TTL_MS = DAY_MS
export const RECENT_DRAW_WINDOW_MS = 7 * DAY_MS
export const CACHE_SWEEP_INTERVAL_MS = 10 * MINUTE_MS
