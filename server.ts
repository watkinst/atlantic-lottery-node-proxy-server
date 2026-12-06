import express, { Request, Response, NextFunction } from 'express'
import axios, { AxiosResponse } from 'axios'
import { IDrawDatesResponseData } from './models/draw-dates-response-data'
import { IDrawData } from './models/draw-data'
import { IDrawDate } from './models/draw-date'

const app = express()
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*")
  next()
})
app.disable('x-powered-by')

const port = 3001
const urlBase = 'https://dsc.alc.ca/api/winning_numbers'
const validGames = [
  'Atlantic49',
  'Bucko',
  'DailyGrand',
  'HitorMiss',
  'KenoAtlantic',
  'Lotto4',
  'Lotto649',
  'LottoMax',
  'Pik4',
  'PokerLotto',
  'SalsaBingo',
  'ShaBam'
]

class ApiError extends Error {
  statusCode: number

  constructor(statusCode: number, message: string) {
    super(message)

    this.name = new.target.name
    this.statusCode = statusCode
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

const getFormattedDrawDates = async (game: string): Promise<string[]> => {
  const { data } = await axios.get<IDrawDatesResponseData>(`${urlBase}/draw_dates/${game}`)
  return data.draw_dates.map((drawDate: IDrawDate) => {
    return getDateAsISOString(drawDate.draw_date).slice(0, 10) // returns YYYY-MM-DD
  })
}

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
 */
const toApiError = (error: unknown): ApiError => {
  if (error instanceof ApiError) return error

  if (axios.isAxiosError(error)) {
    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
      return new ApiError(504, 'The Atlantic Lottery API did not respond in time.')
    }

    if (error.response?.status === 404) {
      return new ApiError(404, 'Not found at the Atlantic Lottery API.')
    }

    return new ApiError(502, 'The Atlantic Lottery API could not be reached or returned an error.')
  }

  // Errors raised by Express itself (e.g. a malformed URL) carry a 4xx status that is safe to show the client
  const { status, message } = error as { status?: unknown, message?: unknown }

  if (typeof status === 'number' && status >= 400 && status < 500 && typeof message === 'string') {
    return new ApiError(status, message)
  }

  return new ApiError(500, 'Internal server error.')
}

const errorHandler = (error: unknown, req: Request, res: Response, next: NextFunction): void => {
  if (res.headersSent) return next(error)

  const { statusCode, message } = toApiError(error)

  if (statusCode >= 500) console.error(`${req.method} ${req.originalUrl} failed:`, error)

  res.status(statusCode).json({ error: message })
}

app.get('/latest', async (req, res, next) => {
  try {
    const latest = await axios.get<IDrawData[]>(`${urlBase}/latest`).then(({ data }) => {
      return data.map(draw => getFormattedDrawData(draw))
    })

    res.send(latest)
  } catch (error) {
    next(error)
  }
})

app.get('/latest/:game', async (req, res, next) => {
  try {
    const game = req.params.game

    if (!validGames.includes(game)) throw new ApiError(400, `Invalid game! Please use one of: ${validGames.join(', ')}.`)

    const gameLatest = await axios.get<IDrawData[]>(`${urlBase}/latest/${game}`).then(({ data }) => {
      return data.map(draw => getFormattedDrawData(draw))[0]
    })

    res.send(gameLatest)
  } catch (error) {
    next(error)
  }
})

app.get('/draw_dates/:game', async (req, res, next) => {
  try {
    const game = req.params.game

    if (!validGames.includes(game)) throw new ApiError(400, `Invalid game! Please use one of: ${validGames.join(', ')}.`)

    const drawDates = await getFormattedDrawDates(game)

    res.send(drawDates)
  } catch (error) {
    next(error)
  }
})

app.get('/draw/:game/:date', async (req, res, next) => {
  try {
    const game = req.params.game
    const date = req.params.date

    if (!validGames.includes(game)) throw new ApiError(400, `Invalid game! Please use one of: ${validGames.join(', ')}.`)

    const drawDates = await getFormattedDrawDates(game)

    if (!drawDates.includes(date)) throw new ApiError(400, `Invalid date! Please use one of: ${drawDates.join(', ')}`)

    const drawData = await axios.get<IDrawData[]>(`${urlBase}/draw/${game}/${date}`).then(({ data }) => {
      return data.map(draw => getFormattedDrawData(draw))[0]
    })

    res.send(drawData)
  } catch (error) {
    next(error)
  }
})

app.get('/draws/:game/:count', async (req, res, next) => {
  try {
    const game = req.params.game
    const count = +req.params.count

    if (!validGames.includes(game)) throw new ApiError(400, `Invalid game! Please use one of: ${validGames.join(', ')}.`)

    if (!Number.isInteger(count)) throw new ApiError(400, 'Invalid draw count! Please use an integer value.')

    const drawDates = await getFormattedDrawDates(game)

    if (drawDates.length < count) throw new ApiError(400, `Invalid draw count! There are ${drawDates.length} ${game} draws available.`)

    // drawDates returns the last 108 draw dates
    const drawDataRequests = drawDates.slice(0, count).map((drawDate: string) => {
      return axios.get<IDrawData[]>(`${urlBase}/draw/${game}/${drawDate}`)
    })

    const drawData = await Promise.all<AxiosResponse<IDrawData[]>>(drawDataRequests).then(responses => {
      const draws = responses.map(({ data }) => data[0])
      return draws.map(draw => getFormattedDrawData(draw))
    })

    res.send(drawData)
  } catch (error) {
    next(error)
  }
})

app.use((_req, _res, next) => {
  next(new ApiError(404, 'Invalid endpoint!'))
})

app.use(errorHandler)

app.listen(port, () => console.log(`http://localhost:${port}`))