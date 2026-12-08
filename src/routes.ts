import { Router } from 'express'
import { ApiError } from './api-error'
import {
  GameStatus,
  getFormattedDraw,
  getFormattedDrawDates,
  getFormattedLatestDraw,
  getFormattedLatestDraws,
  getGames
} from './atlantic-lottery-api'
import { mapWithConcurrency } from './concurrency'
import { MAX_CONCURRENT_UPSTREAM_REQUESTS } from './config'

const DISCONTINUED_PATH = '/discontinued'

/**
 * Creates the draw endpoints for either current or discontinued games. Both sets of endpoints work the same way;
 * only the games they accept differ.
 * @param {GameStatus} status The games the endpoints accept
 * @returns {Router} The endpoints
 */
const createGameRouter = (status: GameStatus): Router => {
  const gameRouter = Router()

  /**
   * Validates the :game parameter for every route that has one, before the route handler runs.
   * A game on the wrong set of endpoints gets an error naming the right endpoint.
   */
  gameRouter.param('game', async (req, _res, next, game: string) => {
    const games = await getGames()
    const match = games.find(summary => summary.game === game)

    if (match?.status === 'discontinued' && status === 'current') {
      throw new ApiError(400, `Invalid game! ${game} is discontinued: use ${DISCONTINUED_PATH}${req.path}.`)
    }

    if (match?.status === 'current' && status === 'discontinued') {
      throw new ApiError(400, `Invalid game! ${game} is a current game: use ${req.path}.`)
    }

    if (!match) {
      const names = games.filter(summary => summary.status === status).map(summary => summary.game)
      throw new ApiError(400, `Invalid game! Please use one of: ${names.join(', ')}.`)
    }

    next()
  })

  gameRouter.get('/latest', async (_req, res) => {
    res.send(await getFormattedLatestDraws(status))
  })

  gameRouter.get('/latest/:game', async (req, res) => {
    res.send(await getFormattedLatestDraw(req.params.game))
  })

  gameRouter.get('/draw_dates/:game', async (req, res) => {
    res.send(await getFormattedDrawDates(req.params.game))
  })

  gameRouter.get('/draw/:game/:date', async (req, res) => {
    const { game, date } = req.params

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ApiError(400, 'Invalid date! Please use the format YYYY-MM-DD.')

    // Validating against the (cached) list of draw dates lets the error show the client every valid date.
    // Some discontinued games have no list of draw dates, but their draws can still be requested by date.
    const drawDates = await getFormattedDrawDates(game)

    if (drawDates.length && !drawDates.includes(date)) throw new ApiError(400, `Invalid date! Please use one of: ${drawDates.join(', ')}`)

    res.send(await getFormattedDraw(game, date))
  })

  gameRouter.get('/draws/:game/:count', async (req, res) => {
    const { game } = req.params
    const count = Number(req.params.count)

    if (!/^\d+$/.test(req.params.count) || count < 1) throw new ApiError(400, 'Invalid draw count! Please use a positive integer value.')

    // The Atlantic Lottery API only provides a limited history of draw dates (roughly the last 100+)
    const drawDates = await getFormattedDrawDates(game)

    if (!drawDates.length) throw new ApiError(404, `The Atlantic Lottery API has no list of ${game} draw dates, so its draws can only be requested by date.`)

    if (drawDates.length < count) throw new ApiError(400, `Invalid draw count! There are ${drawDates.length} ${game} draws available.`)

    const draws = await mapWithConcurrency(drawDates.slice(0, count), MAX_CONCURRENT_UPSTREAM_REQUESTS, (drawDate) => {
      return getFormattedDraw(game, drawDate)
    })

    res.send(draws)
  })

  return gameRouter
}

export const router = Router()

router.get('/games', async (_req, res) => {
  res.send(await getGames())
})

router.use(DISCONTINUED_PATH, createGameRouter('discontinued'))
router.use(createGameRouter('current'))
