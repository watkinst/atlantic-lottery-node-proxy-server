import { Router } from 'express'
import { ApiError } from './api-error'
import {
  getFormattedDraw,
  getFormattedDrawDates,
  getFormattedLatestDraw,
  getFormattedLatestDraws,
  getValidGames
} from './atlantic-lottery-api'
import { mapWithConcurrency } from './concurrency'
import { MAX_CONCURRENT_UPSTREAM_REQUESTS } from './config'

export const router = Router()

/**
 * Validates the :game parameter for every route that has one, before the route handler runs.
 * Valid games come from the Atlantic Lottery API, so new games are supported automatically.
 */
router.param('game', async (_req, _res, next, game: string) => {
  const validGames = await getValidGames()

  if (!validGames.includes(game)) throw new ApiError(400, `Invalid game! Please use one of: ${validGames.join(', ')}.`)

  next()
})

router.get('/latest', async (_req, res) => {
  res.send(await getFormattedLatestDraws())
})

router.get('/latest/:game', async (req, res) => {
  res.send(await getFormattedLatestDraw(req.params.game))
})

router.get('/draw_dates/:game', async (req, res) => {
  res.send(await getFormattedDrawDates(req.params.game))
})

router.get('/draw/:game/:date', async (req, res) => {
  const { game, date } = req.params

  // Validating against the (cached) list of draw dates lets the error show the client every valid date
  const drawDates = await getFormattedDrawDates(game)

  if (!drawDates.includes(date)) throw new ApiError(400, `Invalid date! Please use one of: ${drawDates.join(', ')}`)

  res.send(await getFormattedDraw(game, date))
})

router.get('/draws/:game/:count', async (req, res) => {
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
