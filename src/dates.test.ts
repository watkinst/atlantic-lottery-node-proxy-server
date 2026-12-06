import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ApiError } from './api-error'
import { getDateAsISOString } from './dates'

const EPOCH_MS = 1622255399000 // 2021-05-29T02:29:59.000Z

describe('getDateAsISOString', () => {
  it('returns local time with a negative UTC offset', () => {
    assert.equal(getDateAsISOString(`/Date(${EPOCH_MS}-0300)/`), '2021-05-28T23:29:59.000-03:00')
  })

  it('returns local time with a positive UTC offset', () => {
    assert.equal(getDateAsISOString(`/Date(${EPOCH_MS}+0530)/`), '2021-05-29T07:59:59.000+05:30')
  })

  it('handles offsets that are not whole hours', () => {
    assert.equal(getDateAsISOString(`/Date(${EPOCH_MS}-0230)/`), '2021-05-28T23:59:59.000-02:30')
  })

  it('returns UTC when there is no offset', () => {
    assert.equal(getDateAsISOString(`/Date(${EPOCH_MS})/`), '2021-05-29T02:29:59.000Z')
  })

  it('represents the same instant as the input', () => {
    for (const offset of ['-0300', '-0400', '+0530', '']) {
      const isoString = getDateAsISOString(`/Date(${EPOCH_MS}${offset})/`)
      assert.equal(new Date(isoString).getTime(), EPOCH_MS, isoString)
    }
  })

  it('keeps the local date when the UTC date is the next day', () => {
    assert.equal(getDateAsISOString(`/Date(${EPOCH_MS}-0300)/`).slice(0, 10), '2021-05-28')
  })

  it('throws a 502 ApiError for an unexpected format', () => {
    assert.throws(() => getDateAsISOString('2021-05-28'), (error: unknown) => {
      return error instanceof ApiError && error.statusCode === 502
    })
  })
})
