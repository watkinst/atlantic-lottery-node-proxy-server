import express, { Express } from 'express'
import { errorHandler, notFoundHandler } from './error-handler'
import { router } from './routes'

/**
 * Creates the Express app, without starting a server, so it can also be used in tests
 * @returns {Express} The configured app
 */
export const createApp = (): Express => {
  const app = express()

  app.disable('x-powered-by')

  app.use((_req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*')
    next()
  })

  app.use(router)
  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
