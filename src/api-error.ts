/**
 * An error with the HTTP status code and client-safe message to respond with
 */
export class ApiError extends Error {
  statusCode: number

  constructor(statusCode: number, message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause })

    this.name = new.target.name
    this.statusCode = statusCode
  }
}
