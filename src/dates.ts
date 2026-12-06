import { ApiError } from './api-error'

/**
 * Converts Atlantic Lottery API date format to an ISO 8601 string in the draw's local time
 * @param {string} date Atlantic Lottery API date string with format '/Date(1622255399000-0300)/',
 * where the number is milliseconds since the Unix epoch (UTC) and the optional suffix is the local UTC offset
 * @returns {string} An ISO 8601 string with the local offset, e.g. '2021-05-28T23:29:59.000-03:00',
 * or in UTC ('...Z') if the input has no offset
 * @throws {ApiError} 502 if the date is not in the expected format
 */
export const getDateAsISOString = (date: string): string => {
  const match = /^\/Date\((-?\d+)(?:([+-])(\d{2})(\d{2}))?\)\/$/.exec(date)

  if (!match) throw new ApiError(502, `Unexpected date format from Atlantic Lottery API: ${date}`)

  const [, epochMs, sign, offsetHours, offsetMinutes] = match

  if (!sign) return new Date(+epochMs).toISOString()

  const offsetMs = (sign === '-' ? -1 : 1) * (+offsetHours * 3.6e6 + +offsetMinutes * 6e4)

  // Shift by the offset so the UTC fields hold the local wall-clock time, then replace 'Z' with the real offset
  const localWallClock = new Date(+epochMs + offsetMs).toISOString().slice(0, -1)

  return `${localWallClock}${sign}${offsetHours}:${offsetMinutes}`
}
