import compression from 'compression'
import express, { Express } from 'express'
import { rateLimit } from 'express-rate-limit'
import { ApiError } from './api-error'
import { RATE_LIMIT_MAX_REQUESTS, RATE_LIMIT_WINDOW_MS, TRUST_PROXY } from './config'
import { errorHandler, notFoundHandler } from './error-handler'
import { router } from './routes'

export interface AppOptions {
  /** Number of proxies in front of the server, used to find each client's IP */
  trustProxy?: number
  /** Requests each client IP may make per rate limit window */
  rateLimitMaxRequests?: number
}

/**
 * Creates the Express app, without starting a server, so it can also be used in tests
 * @param {AppOptions} [options] Overrides for settings that otherwise come from config
 * @returns {Express} The configured app
 */
export const createApp = ({
  trustProxy = TRUST_PROXY,
  rateLimitMaxRequests = RATE_LIMIT_MAX_REQUESTS
}: AppOptions = {}): Express => {
  const app = express()

  app.disable('x-powered-by')
  app.set('trust proxy', trustProxy)

  // Compresses responses for clients that accept it (all browsers do). The JSON is unchanged once decompressed.
  app.use(compression())

  app.use((_req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*')
    next()
  })

  // Registered before the rate limiter, so hosting platforms' health checks are never limited
  app.get('/health', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ status: 'ok' })
  })

  // TEMPORARY: shows which addresses reach the app behind the hosting platform's proxies, to set up rate limiting. Remove once done.
  app.get('/debug-ip', (req, res) => {
    res.set('Cache-Control', 'no-store').json({
      ip: req.ip,
      ips: req.ips,
      socket: req.socket.remoteAddress,
      'x-forwarded-for': req.get('x-forwarded-for') ?? null,
      'do-connecting-ip': req.get('do-connecting-ip') ?? null,
      'cf-connecting-ip': req.get('cf-connecting-ip') ?? null,
      'x-real-ip': req.get('x-real-ip') ?? null
    })
  })

  app.use(rateLimit({
    windowMs: RATE_LIMIT_WINDOW_MS,
    limit: rateLimitMaxRequests,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(new ApiError(429, 'Too many requests! Please try again later.'))
    }
  }))

  app.use(router)
  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
