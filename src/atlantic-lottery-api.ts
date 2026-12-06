import { ApiError } from './api-error'
import { cached } from './cache'
import {
  DRAW_DATES_TTL_MS,
  PAST_DRAW_TTL_MS,
  RECENT_DRAW_TTL_MS,
  RECENT_DRAW_WINDOW_MS,
  UPSTREAM_TIMEOUT_MS,
  URL_BASE,
  VALID_GAMES_TTL_MS
} from './config'
import { getDateAsISOString } from './dates'
import { DrawData } from './models/draw-data'
import { DrawDate } from './models/draw-date'
import { DrawDatesResponseData } from './models/draw-dates-response-data'

/**
 * Fetches a path from the Atlantic Lottery API and parses the JSON response
 * @template T
 * @param {string} path Path relative to URL_BASE, e.g. '/latest'
 * @returns {Promise<T>} The parsed response body
 * @throws {ApiError} 404 if the Atlantic Lottery API returns 404, 504 if it does not respond
 * within UPSTREAM_TIMEOUT_MS, or 502 for any other failure
 */
export const fetchJson = async <T>(path: string): Promise<T> => {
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
 * Converts the Atlantic Lottery API dates in a draw (draw_date, last_edit_date and next_draw.draw_date) to ISO 8601
 * @param {DrawData} drawData A draw as returned by the Atlantic Lottery API
 * @returns {DrawData} A copy of the draw with its dates converted
 */
export const getFormattedDrawData = (drawData: DrawData): DrawData => {
  const { draw_date, last_edit_date, next_draw } = drawData

  return {
    ...drawData,
    draw_date: getDateAsISOString(draw_date),
    last_edit_date: getDateAsISOString(last_edit_date),
    next_draw: next_draw ? {
      ...next_draw,
      draw_date: getDateAsISOString(next_draw.draw_date)
    } : null
  }
}

/**
 * Gets the names of the games the Atlantic Lottery API currently has results for, cached for VALID_GAMES_TTL_MS
 * @returns {Promise<string[]>} Game names in alphabetical order, e.g. ['Atlantic49', 'Bucko', ...]
 */
export const getValidGames = (): Promise<string[]> => {
  return cached('valid_games', VALID_GAMES_TTL_MS, async () => {
    const latest = await fetchJson<DrawData[]>('/latest')
    return [...new Set(latest.map(draw => draw.game))].sort()
  })
}

/**
 * Fetches the latest draw for every game
 * @returns {Promise<DrawData[]>} The latest draws with their dates converted to ISO 8601
 */
export const getFormattedLatestDraws = async (): Promise<DrawData[]> => {
  const latest = await fetchJson<DrawData[]>('/latest')
  return latest.map(getFormattedDrawData)
}

/**
 * Fetches the latest draw for one game
 * @param {string} game A valid game name, e.g. 'Lotto649'
 * @returns {Promise<DrawData>} The latest draw with its dates converted to ISO 8601
 * @throws {ApiError} 404 if the Atlantic Lottery API returns no draw for the game
 */
export const getFormattedLatestDraw = async (game: string): Promise<DrawData> => {
  const data = await fetchJson<DrawData[]>(`/latest/${game}`)

  if (!data[0]) throw new ApiError(404, `No latest ${game} draw found.`)

  return getFormattedDrawData(data[0])
}

/**
 * Fetches the available draw dates for a game, cached for DRAW_DATES_TTL_MS
 * @param {string} game A valid game name, e.g. 'Lotto649'
 * @returns {Promise<string[]>} Draw dates formatted as YYYY-MM-DD, newest first
 */
export const getFormattedDrawDates = (game: string): Promise<string[]> => {
  return cached(`draw_dates:${game}`, DRAW_DATES_TTL_MS, async () => {
    const data = await fetchJson<DrawDatesResponseData>(`/draw_dates/${game}`)
    return data.draw_dates.map((drawDate: DrawDate) => {
      return getDateAsISOString(drawDate.draw_date).slice(0, 10) // returns YYYY-MM-DD
    })
  })
}

/**
 * Fetches and formats one draw, cached because past draw results rarely change.
 * Draws from the last RECENT_DRAW_WINDOW_MS are cached for less time because they may still be edited.
 * @param {string} game A valid game name, e.g. 'Lotto649'
 * @param {string} date Draw date formatted as YYYY-MM-DD
 * @returns {Promise<DrawData>} The draw with its dates converted to ISO 8601
 * @throws {ApiError} 404 if the Atlantic Lottery API returns no draw for that date
 */
export const getFormattedDraw = (game: string, date: string): Promise<DrawData> => {
  const isRecent = Date.now() - Date.parse(date) < RECENT_DRAW_WINDOW_MS
  const ttlMs = isRecent ? RECENT_DRAW_TTL_MS : PAST_DRAW_TTL_MS

  return cached(`draw:${game}:${date}`, ttlMs, async () => {
    const data = await fetchJson<DrawData[]>(`/draw/${game}/${date}`)

    if (!data[0]) throw new ApiError(404, `No ${game} draw found for ${date}.`)

    return getFormattedDrawData(data[0])
  })
}
