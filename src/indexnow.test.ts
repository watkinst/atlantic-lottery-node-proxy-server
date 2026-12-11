import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import { INDEXNOW_API_URL, INDEXNOW_CHECK_INTERVAL_MS, INDEXNOW_MAX_WAIT_MS } from './config'
import { changedPages, createIndexNowNotifier, fetchSitemap, parseSitemap, startIndexNow, submitToIndexNow } from './indexnow'

/**
 * Makes a sitemap like the site's, with the other language's address in each entry
 * @param {Record<string, string>} pages Each page's address and its lastmod date, or '' for none
 * @returns {string}
 */
const sitemap = (pages: Record<string, string>): string => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${Object.entries(pages).map(([page, lastmod]) => `  <url>
    <loc>${page}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''}
    <xhtml:link rel="alternate" hreflang="fr-CA" href="https://example.com/fr/"/>
  </url>`).join('\n')}
</urlset>
`

const BEFORE_DRAW = sitemap({
  'https://example.com/': '2026-12-10',
  'https://example.com/lotto-max/': '2026-12-08',
  'https://example.com/lotto-649/': '2026-12-09',
  'https://example.com/about.html': ''
})

const AFTER_DRAW = sitemap({
  'https://example.com/': '2026-12-11',
  'https://example.com/lotto-max/': '2026-12-11',
  'https://example.com/lotto-649/': '2026-12-09',
  'https://example.com/about.html': ''
})

describe('reading a sitemap', () => {
  it('reads each page and its lastmod date, ignoring the other languages\' addresses', () => {
    assert.deepEqual(parseSitemap(BEFORE_DRAW), new Map([
      ['https://example.com/', '2026-12-10'],
      ['https://example.com/lotto-max/', '2026-12-08'],
      ['https://example.com/lotto-649/', '2026-12-09'],
      ['https://example.com/about.html', '']
    ]))
  })

  it('decodes the XML entities in an address', () => {
    assert.deepEqual([...parseSitemap(sitemap({ 'https://example.com/?a=1&amp;b=2': '' })).keys()], ['https://example.com/?a=1&b=2'])
  })
})

describe('finding the pages that changed', () => {
  it('lists pages with a new lastmod date, and new pages, but not removed ones', () => {
    const before = parseSitemap(BEFORE_DRAW)
    const after = parseSitemap(sitemap({
      'https://example.com/': '2026-12-11',
      'https://example.com/lotto-max/': '2026-12-08',
      'https://example.com/lotto-max/2026-12-11/': '2026-12-11'
    }))

    assert.deepEqual(changedPages(before, after), ['https://example.com/', 'https://example.com/lotto-max/2026-12-11/'])
  })
})

describe('telling IndexNow after a redeploy', () => {
  let sitemaps: string[]
  let submitted: string[][]
  let waited: number
  let time: number
  let notify: ReturnType<typeof createIndexNowNotifier>

  beforeEach(() => {
    sitemaps = []
    submitted = []
    waited = 0
    time = 0
    notify = createIndexNowNotifier(
      async () => {
        const next = sitemaps.length > 1 ? sitemaps.shift() : sitemaps[0]
        if (next === undefined || next === 'error') throw new Error('The site responded with status 503')
        return next
      },
      async pages => { submitted.push(pages) },
      async ms => { waited++; time += ms },
      () => time
    )

    mock.method(console, 'log', () => {})
    mock.method(console, 'warn', () => {})
    mock.method(console, 'error', () => {})
  })

  afterEach(() => {
    mock.restoreAll()
  })

  it('waits for the new sitemap, then sends the pages that changed', async () => {
    sitemaps = [BEFORE_DRAW, BEFORE_DRAW, BEFORE_DRAW, AFTER_DRAW]
    await notify()

    assert.deepEqual(submitted, [['https://example.com/', 'https://example.com/lotto-max/']])
    assert.equal(waited, 3)
  })

  it('keeps checking if the sitemap can\'t be read while the site deploys', async () => {
    sitemaps = [BEFORE_DRAW, 'error', 'error', AFTER_DRAW]
    await notify()

    assert.deepEqual(submitted, [['https://example.com/', 'https://example.com/lotto-max/']])
  })

  it('sends nothing, and stops, if the sitemap hasn\'t changed after INDEXNOW_MAX_WAIT_MS', async () => {
    sitemaps = [BEFORE_DRAW]
    await notify()

    assert.deepEqual(submitted, [])
    assert.equal(waited, INDEXNOW_MAX_WAIT_MS / INDEXNOW_CHECK_INTERVAL_MS)
  })

  it('sends nothing if the sitemap can\'t be read before the redeploy, since there\'s nothing to compare with', async () => {
    sitemaps = ['error', AFTER_DRAW]
    await notify()

    assert.deepEqual(submitted, [])
    assert.equal(waited, 0)
  })

  it('waits for a redeploy that starts while it\'s waiting, and sends what each changed', async () => {
    const afterJackpot = AFTER_DRAW.replace('<lastmod>2026-12-09</lastmod>', '<lastmod>2026-12-12</lastmod>')
    sitemaps = [BEFORE_DRAW, BEFORE_DRAW, AFTER_DRAW, AFTER_DRAW, afterJackpot]

    const first = notify()
    await notify()
    await first

    assert.deepEqual(submitted, [
      ['https://example.com/', 'https://example.com/lotto-max/'],
      ['https://example.com/lotto-649/']
    ])
  })
})

describe('talking to the site and IndexNow', () => {
  let requests: { url: string, init: RequestInit }[]
  let status: number

  beforeEach(() => {
    requests = []
    status = 200
    mock.method(globalThis, 'fetch', async (input: string | URL | Request, init: RequestInit) => {
      requests.push({ url: String(input), init })
      return new Response(status === 200 ? BEFORE_DRAW : 'Forbidden', { status })
    })
  })

  afterEach(() => {
    mock.restoreAll()
  })

  it('fetches the sitemap with a query no cache has seen', async () => {
    assert.equal(await fetchSitemap('https://example.com/sitemap.xml'), BEFORE_DRAW)
    assert.match(requests[0].url, /^https:\/\/example\.com\/sitemap\.xml\?fresh=\d+$/)
  })

  it('throws if the site doesn\'t serve the sitemap', async () => {
    status = 404
    await assert.rejects(fetchSitemap('https://example.com/sitemap.xml'), /status 404/)
  })

  it('sends the pages to IndexNow with the site and its key', async () => {
    await submitToIndexNow(['https://example.com/', 'https://example.com/lotto-max/'], 'abc123')

    assert.equal(requests[0].url, INDEXNOW_API_URL)
    assert.equal(requests[0].init.method, 'POST')
    assert.deepEqual(JSON.parse(String(requests[0].init.body)), {
      host: 'example.com',
      key: 'abc123',
      urlList: ['https://example.com/', 'https://example.com/lotto-max/']
    })
  })

  it('sends nothing when there are no pages', async () => {
    await submitToIndexNow([], 'abc123')
    assert.equal(requests.length, 0)
  })

  it('throws with what IndexNow said if it refuses', async () => {
    status = 403
    await assert.rejects(submitToIndexNow(['https://example.com/'], 'abc123'), /status 403: Forbidden/)
  })
})

describe('starting IndexNow', () => {
  beforeEach(() => {
    mock.method(console, 'log', () => {})
    mock.method(console, 'warn', () => {})
  })

  afterEach(() => {
    mock.restoreAll()
  })

  it('does nothing when it isn\'t set up', () => {
    assert.equal(startIndexNow('', ''), undefined)
  })

  it('warns, and does nothing, when only one setting is set', () => {
    assert.equal(startIndexNow('https://example.com/sitemap.xml', ''), undefined)
    assert.equal(startIndexNow('', 'abc123'), undefined)
    assert.equal((console.warn as unknown as ReturnType<typeof mock.fn>).mock.callCount(), 2)
  })

  it('returns the function to call when a redeploy starts', () => {
    assert.equal(typeof startIndexNow('https://example.com/sitemap.xml', 'abc123'), 'function')
  })
})
