import express, { Request, Response, NextFunction } from 'express'
import { IDrawDatesResponseData } from './models/draw-dates-response-data'
import { IDrawData } from './models/draw-data'
import { IDrawDate } from './models/draw-date'

const app = express()
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*")
  next()
})
app.disable('x-powered-by')

const PORT = Number(process.env.PORT) || 3001
const URL_BASE = 'https://dsc.alc.ca/api/winning_numbers'
const UPSTREAM_TIMEOUT_MS = 10 * 1000

class ApiError extends Error {
  statusCode: number
  cause?: unknown

  constructor(statusCode: number, message: string, cause?: unknown) {
    super(message)

    this.name = new.target.name
    this.statusCode = statusCode
    if (cause !== undefined) this.cause = cause
  }
}

/**
 * Converts Atlantic Lottery API date format to an ISO 8601 string in the draw's local time
 * @param {string} date Atlantic Lottery API date string with format '/Date(1622255399000-0300)/',
 * where the number is milliseconds since the Unix epoch (UTC) and the optional suffix is the local UTC offset
 * @returns {string} An ISO 8601 string with the local offset, e.g. '2021-05-28T23:29:59.000-03:00',
 * or in UTC ('...Z') if the input has no offset
 */
const getDateAsISOString = (date: string): string => {
  const match = /^\/Date\((-?\d+)(?:([+-])(\d{2})(\d{2}))?\)\/$/.exec(date)

  if (!match) throw new ApiError(502, `Unexpected date format from Atlantic Lottery API: ${date}`)

  const [, epochMs, sign, offsetHours, offsetMinutes] = match

  if (!sign) return new Date(+epochMs).toISOString()

  const offsetMs = (sign === '-' ? -1 : 1) * (+offsetHours * 3.6e6 + +offsetMinutes * 6e4)

  // Shift by the offset so the UTC fields hold the local wall-clock time, then replace 'Z' with the real offset
  const localWallClock = new Date(+epochMs + offsetMs).toISOString().slice(0, -1)

  return `${localWallClock}${sign}${offsetHours}:${offsetMinutes}`
}

const MINUTE_MS = 60 * 1000
const DAY_MS = 24 * 60 * MINUTE_MS
const DRAW_DATES_TTL_MS = 10 * MINUTE_MS
const RECENT_DRAW_TTL_MS = 10 * MINUTE_MS // Recent results may still be edited (e.g. prize breakdowns)
const PAST_DRAW_TTL_MS = DAY_MS
const RECENT_DRAW_WINDOW_MS = 7 * DAY_MS
const VALID_GAMES_TTL_MS = 60 * MINUTE_MS
const MAX_CONCURRENT_UPSTREAM_REQUESTS = 5
const CACHE_SWEEP_INTERVAL_MS = 10 * MINUTE_MS

const cache = new Map<string, { expiresAt: number, value: Promise<unknown> }>()

/**
 * Periodically removes expired entries so the cache only holds recently requested data.
 * unref() lets the process exit without waiting on this timer.
 */
setInterval(() => {
  const now = Date.now()

  for (const [key, entry] of cache) {
    if (entry.expiresAt <= now) cache.delete(key)
  }
}, CACHE_SWEEP_INTERVAL_MS).unref()

/**
 * Returns the cached promise for key, or calls load and caches its promise for ttlMs.
 * Concurrent callers share one upstream request, and failed loads are evicted so they can be retried.
 * @template T
 * @param {string} key Unique cache key, e.g. 'draw:Lotto649:2021-05-28'
 * @param {number} ttlMs How long the result stays cached, in milliseconds
 * @param {() => Promise<T>} load Fetches the value when it is not cached or has expired
 * @returns {Promise<T>} The cached or newly loaded value
 */
const cached = <T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> => {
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
 * Like Promise.all(items.map(fn)), but with at most limit calls to fn in flight at once
 * @template T, R
 * @param {T[]} items Items to process
 * @param {number} limit Maximum number of calls to fn running at the same time
 * @param {(item: T) => Promise<R>} fn Async function to call for each item
 * @returns {Promise<R[]>} The results, in the same order as items
 */
const mapWithConcurrency = async <T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> => {
  const results: R[] = new Array(items.length)
  let nextIndex = 0

  /**
   * Repeatedly takes the next unprocessed item and stores its result, until no items remain
   * @returns {Promise<void>} Resolves when there are no items left to take
   */
  const worker = async (): Promise<void> => {
    while (nextIndex < items.length) {
      const index = nextIndex++
      results[index] = await fn(items[index])
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))

  return results
}

/**
 * Fetches a path from the Atlantic Lottery API and parses the JSON response
 * @template T
 * @param {string} path Path relative to URL_BASE, e.g. '/latest'
 * @returns {Promise<T>} The parsed response body
 * @throws {ApiError} 404 if the Atlantic Lottery API returns 404, 504 if it does not respond
 * within UPSTREAM_TIMEOUT_MS, or 502 for any other failure
 */
const fetchJson = async <T>(path: string): Promise<T> => {
  try {
    const response = await fetch(`${URL_BASE}${path}`, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) })

    if (!response.ok) {
      await response.body?.cancel() // Release the connection, since the body is not needed

      if (response.status === 404) throw new ApiError(404, 'Not found at the Atlantic Lottery API.')

      throw new Error(`Atlantic Lottery API responded with status ${response.status}`)
    }

    return await response.json() as T
  } catch (error) {
    if (error instanceof ApiError) throw error

    // AbortSignal.timeout() rejects with a DOMException named 'TimeoutError'
    if ((error as { name?: unknown })?.name === 'TimeoutError') {
      throw new ApiError(504, 'The Atlantic Lottery API did not respond in time.', error)
    }

    throw new ApiError(502, 'The Atlantic Lottery API could not be reached or returned an error.', error)
  }
}

/**
 * Gets the names of the games the Atlantic Lottery API currently has results for, cached for VALID_GAMES_TTL_MS
 * @returns {Promise<string[]>} Game names in alphabetical order, e.g. ['Atlantic49', 'Bucko', ...]
 */
const getValidGames = (): Promise<string[]> => {
  return cached('valid_games', VALID_GAMES_TTL_MS, async () => {
    const latest = await fetchJson<IDrawData[]>('/latest')
    return [...new Set(latest.map(draw => draw.game))].sort()
  })
}

/**
 * Fetches the available draw dates for a game, cached for DRAW_DATES_TTL_MS
 * @param {string} game A valid game name, e.g. 'Lotto649'
 * @returns {Promise<string[]>} Draw dates formatted as YYYY-MM-DD, newest first
 */
const getFormattedDrawDates = (game: string): Promise<string[]> => {
  return cached(`draw_dates:${game}`, DRAW_DATES_TTL_MS, async () => {
    const data = await fetchJson<IDrawDatesResponseData>(`/draw_dates/${game}`)
    return data.draw_dates.map((drawDate: IDrawDate) => {
      return getDateAsISOString(drawDate.draw_date).slice(0, 10) // returns YYYY-MM-DD
    })
  })
}

/**
 * Fetches and formats one draw, cached because past draw results rarely change.
 * Draws from the last RECENT_DRAW_WINDOW_MS are cached for less time because they may still be edited.
 * @param {string} game A valid game name, e.g. 'Lotto649'
 * @param {string} date Draw date formatted as YYYY-MM-DD
 * @returns {Promise<IDrawData>} The draw with its dates converted to ISO 8601
 * @throws {ApiError} 404 if the Atlantic Lottery API returns no draw for that date
 */
const getFormattedDraw = (game: string, date: string): Promise<IDrawData> => {
  const isRecent = Date.now() - Date.parse(date) < RECENT_DRAW_WINDOW_MS
  const ttlMs = isRecent ? RECENT_DRAW_TTL_MS : PAST_DRAW_TTL_MS

  return cached(`draw:${game}:${date}`, ttlMs, async () => {
    const data = await fetchJson<IDrawData[]>(`/draw/${game}/${date}`)

    if (!data[0]) throw new ApiError(404, `No ${game} draw found for ${date}.`)

    return getFormattedDrawData(data[0])
  })
}

/**
 * Converts the Atlantic Lottery API dates in a draw (draw_date, last_edit_date and next_draw.draw_date) to ISO 8601
 * @param {IDrawData} drawData A draw as returned by the Atlantic Lottery API
 * @returns {IDrawData} A copy of the draw with its dates converted
 */
const getFormattedDrawData = (drawData: IDrawData): IDrawData => {
  const { draw_date, last_edit_date, next_draw } = drawData
  const formattedDrawData: IDrawData = {
    ...drawData,
    draw_date: getDateAsISOString(draw_date),
    last_edit_date: getDateAsISOString(last_edit_date),
    next_draw: next_draw ? {
      ...next_draw,
      draw_date: getDateAsISOString(next_draw.draw_date)
    } : null
  }

  return formattedDrawData
}

/**
 * Maps any thrown error to an HTTP status and a client-safe message
 * @param {unknown} error Anything thrown or passed to next() by a route
 * @returns {ApiError} The error itself if it is already an ApiError, otherwise a new one with the matching status
 */
const toApiError = (error: unknown): ApiError => {
  // Includes Atlantic Lottery API failures, which fetchJson already converts to ApiErrors
  if (error instanceof ApiError) return error

  // Errors raised by Express itself (e.g. a malformed URL) carry a 4xx status that is safe to show the client
  const { status, message } = error as { status?: unknown, message?: unknown }

  if (typeof status === 'number' && status >= 400 && status < 500 && typeof message === 'string') {
    return new ApiError(status, message)
  }

  return new ApiError(500, 'Internal server error.')
}

/**
 * Express error-handling middleware that sends every error as JSON: { "error": message }.
 * 5xx errors are also logged to the server console.
 * @param {unknown} error The error thrown or passed to next()
 * @param {Request} req The Express request
 * @param {Response} res The Express response
 * @param {NextFunction} next Passes the error to Express's default handler if the response has already started
 * @returns {void}
 */
const errorHandler = (error: unknown, req: Request, res: Response, next: NextFunction): void => {
  if (res.headersSent) return next(error)

  const { statusCode, message } = toApiError(error)

  if (statusCode >= 500) console.error(`${req.method} ${req.originalUrl} failed:`, error)

  res.status(statusCode).json({ error: message })
}

/**
 * Validates the :game parameter for every route that has one, before the route handler runs.
 * Valid games come from the Atlantic Lottery API, so new games are supported automatically.
 */
app.param('game', async (_req, _res, next, game: string) => {
  const validGames = await getValidGames()

  if (!validGames.includes(game)) throw new ApiError(400, `Invalid game! Please use one of: ${validGames.join(', ')}.`)

  next()
})

app.get('/latest', async (_req, res) => {
  const latest = await fetchJson<IDrawData[]>('/latest')

  res.send(latest.map(getFormattedDrawData))
})

app.get('/latest/:game', async (req, res) => {
  const { game } = req.params
  const data = await fetchJson<IDrawData[]>(`/latest/${game}`)

  if (!data[0]) throw new ApiError(404, `No latest ${game} draw found.`)

  res.send(getFormattedDrawData(data[0]))
})

app.get('/draw_dates/:game', async (req, res) => {
  res.send(await getFormattedDrawDates(req.params.game))
})

app.get('/draw/:game/:date', async (req, res) => {
  const { game, date } = req.params

  // Validating against the (cached) list of draw dates lets the error show the client every valid date
  const drawDates = await getFormattedDrawDates(game)

  if (!drawDates.includes(date)) throw new ApiError(400, `Invalid date! Please use one of: ${drawDates.join(', ')}`)

  res.send(await getFormattedDraw(game, date))
})

app.get('/draws/:game/:count', async (req, res) => {
  const { game } = req.params
  const count = Number(req.params.count)

  if (!/^\d+$/.test(req.params.count) || count < 1) throw new ApiError(400, 'Invalid draw count! Please use a positive integer value.')

  // The Atlantic Lottery API only provides a limited history of draw dates (roughly the last 100+)
  const drawDates = await getFormattedDrawDates(game)

  if (drawDates.length < count) throw new ApiError(400, `Invalid draw count! There are ${drawDates.length} ${game} draws available.`)

  const draws = await mapWithConcurrency(drawDates.slice(0, count), MAX_CONCURRENT_UPSTREAM_REQUESTS, (drawDate) => {
    return getFormattedDraw(game, drawDate)
  })

  res.send(draws)
})

app.use((_req, _res, next) => {
  next(new ApiError(404, 'Invalid endpoint!'))
})

app.use(errorHandler)

app.listen(PORT, () => console.log(`http://localhost:${PORT}`))