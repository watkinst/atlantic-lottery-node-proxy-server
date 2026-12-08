import { NextFunction, Request, Response } from 'express'
import { ApiError } from './api-error'

/**
 * Maps any thrown error to an HTTP status and a client-safe message
 * @param {unknown} error Anything thrown or passed to next() by a route
 * @returns {ApiError} The error itself if it is already an ApiError, otherwise a new one with the matching status
 */
export const toApiError = (error: unknown): ApiError => {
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
 * Express middleware for requests that no route matched
 * @param {Request} _req The Express request
 * @param {Response} _res The Express response
 * @param {NextFunction} next Passes a 404 ApiError to errorHandler
 * @returns {void}
 */
export const notFoundHandler = (_req: Request, _res: Response, next: NextFunction): void => {
  next(new ApiError(404, 'Invalid endpoint!'))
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
export const errorHandler = (error: unknown, req: Request, res: Response, next: NextFunction): void => {
  if (res.headersSent) return next(error)

  const { statusCode, message } = toApiError(error)

  if (statusCode >= 500) console.error(`${req.method} ${req.originalUrl} failed:`, error)

  // Errors are often temporary (e.g. the Atlantic Lottery API being down), so browsers and CDNs shouldn't reuse them
  res.status(statusCode).set('Cache-Control', 'no-store').json({ error: message })
}
