import {
  INDEXNOW_API_URL,
  INDEXNOW_CHECK_INTERVAL_MS,
  INDEXNOW_MAX_WAIT_MS,
  UPSTREAM_TIMEOUT_MS
} from './config'

const MINUTE_MS = 60 * 1000

/** XML's predefined entities, as a sitemap may write them in an address */
const XML_ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" }

/**
 * Reads a sitemap's pages and their lastmod dates
 * @param {string} xml The sitemap, e.g. '<urlset><url><loc>https://example.com/</loc><lastmod>2026-12-11</lastmod></url></urlset>'
 * @returns {Map<string, string>} Each page's address and its lastmod date, or '' if it has none
 */
export const parseSitemap = (xml: string): Map<string, string> => {
  const pages = new Map<string, string>()

  for (const [, entry] of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = /<loc>\s*([^<]+?)\s*<\/loc>/.exec(entry)?.[1]
    if (!loc) continue

    const lastmod = /<lastmod>\s*([^<]+?)\s*<\/lastmod>/.exec(entry)?.[1] ?? ''
    pages.set(loc.replace(/&(?:amp|lt|gt|quot|apos);/g, entity => XML_ENTITIES[entity]), lastmod)
  }

  return pages
}

/**
 * Lists the pages that are new in a sitemap, or have a different lastmod date than before. Pages that were removed
 * aren't listed: search engines find out when they fetch them.
 * @param {Map<string, string>} before From parseSitemap
 * @param {Map<string, string>} after From parseSitemap
 * @returns {string[]} The pages' addresses
 */
export const changedPages = (before: Map<string, string>, after: Map<string, string>): string[] =>
  [...after].filter(([page, lastmod]) => before.get(page) !== lastmod).map(([page]) => page)

/**
 * Fetches a sitemap, past any cache in front of the site
 * @param {string} sitemapUrl e.g. 'https://example.com/sitemap.xml'
 * @returns {Promise<string>} The sitemap's XML
 * @throws {Error} If the site can't be reached or doesn't serve it
 */
export const fetchSitemap = async (sitemapUrl: string): Promise<string> => {
  const url = new URL(sitemapUrl)
  // A query a CDN hasn't seen before can't be answered from its cache
  url.searchParams.set('fresh', String(Date.now()))

  const response = await fetch(url, { headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) })
  if (!response.ok) throw new Error(`${sitemapUrl} responded with status ${response.status}`)

  return response.text()
}

/**
 * Tells IndexNow that pages have changed. The pages must all be on one site, which serves the key at /<key>.txt.
 * @param {string[]} pages The pages' addresses, e.g. ['https://example.com/lotto-max/']
 * @param {string} key The site's IndexNow key
 * @returns {Promise<void>} Resolves once IndexNow has accepted them
 * @throws {Error} If IndexNow can't be reached or refuses, e.g. because the key file isn't on the site
 */
export const submitToIndexNow = async (pages: string[], key: string): Promise<void> => {
  if (!pages.length) return

  const response = await fetch(INDEXNOW_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: new URL(pages[0]).host, key, urlList: pages }),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
  })

  // 200 means accepted, and 202 accepted while the key is checked, as it is the first time
  if (!response.ok) throw new Error(`IndexNow responded with status ${response.status}: ${(await response.text()).slice(0, 200)}`)

  await response.body?.cancel()
}

/**
 * Makes a function to call when a redeploy of the site starts. It reads the sitemap the site has then, checks it
 * every INDEXNOW_CHECK_INTERVAL_MS until the new version is live, and then sends IndexNow the pages that are new or
 * have a new lastmod date. If the sitemap hasn't changed after INDEXNOW_MAX_WAIT_MS, it sends nothing. If another
 * redeploy starts while it's waiting, it waits for that one too, and sends what each changed.
 * @param {() => Promise<string>} getSitemap Fetches the site's sitemap, throwing if it can't
 * @param {(pages: string[]) => Promise<void>} submit Sends pages to IndexNow, throwing if it can't
 * @param {(ms: number) => Promise<void>} wait Resolves after a time
 * @param {() => number} [now] The current time, in milliseconds
 * @returns {() => Promise<void>} Resolves once the changes have been sent, or it has stopped waiting for them
 */
export const createIndexNowNotifier = (
  getSitemap: () => Promise<string>,
  submit: (pages: string[]) => Promise<void>,
  wait: (ms: number) => Promise<void>,
  now: () => number = Date.now
) => {
  let deadline: number | undefined
  let anotherDeploy = false

  return async (): Promise<void> => {
    if (deadline !== undefined) {
      anotherDeploy = true
      deadline = now() + INDEXNOW_MAX_WAIT_MS
      return
    }

    // Set before anything is awaited, so a redeploy that starts meanwhile is waited for here rather than twice
    deadline = now() + INDEXNOW_MAX_WAIT_MS

    try {
      let before: Map<string, string>

      try {
        before = parseSitemap(await getSitemap())
      } catch (error) {
        console.warn(`Couldn't read the sitemap before the redeploy, so IndexNow won't be told what changed: ${(error as Error).message}`)
        return
      }

      while (now() < deadline) {
        await wait(INDEXNOW_CHECK_INTERVAL_MS)

        let after: Map<string, string>

        try {
          after = parseSitemap(await getSitemap())
        } catch (error) {
          console.warn(`Checking the sitemap for IndexNow failed, so trying again: ${(error as Error).message}`)
          continue
        }

        const pages = changedPages(before, after)
        if (!pages.length) continue

        try {
          await submit(pages)
          console.log(`Told IndexNow about ${pages.length} changed pages`)
        } catch (error) {
          console.error(`Telling IndexNow about ${pages.length} changed pages failed: ${(error as Error).message}`)
        }

        if (!anotherDeploy) return

        // Another redeploy started while this one was waiting: wait for what it changes too
        anotherDeploy = false
        before = after
      }

      console.log(`The sitemap didn't change within ${INDEXNOW_MAX_WAIT_MS / MINUTE_MS} minutes of the redeploy, so IndexNow wasn't told about any pages`)
    } finally {
      deadline = undefined
      anotherDeploy = false
    }
  }
}

/**
 * Sets up telling IndexNow about the pages each redeploy changes (see createIndexNowNotifier)
 * @param {string} sitemapUrl The site's sitemap, e.g. 'https://example.com/sitemap.xml'
 * @param {string} key The site's IndexNow key, which it serves at /<key>.txt
 * @returns {(() => Promise<void>) | undefined} The function to call when a redeploy starts, or undefined if a setting
 * is missing
 */
export const startIndexNow = (sitemapUrl: string, key: string): (() => Promise<void>) | undefined => {
  if (!sitemapUrl && !key) return undefined

  if (!sitemapUrl || !key) {
    console.warn('Only one of INDEXNOW_SITEMAP_URL and INDEXNOW_KEY is set, so IndexNow won\'t be told about changed pages')
    return undefined
  }

  console.log(`Telling IndexNow about the pages in ${sitemapUrl} that change after each redeploy`)
  // IndexNow takes only pages on the site whose key it is
  const { host } = new URL(sitemapUrl)

  return createIndexNowNotifier(
    () => fetchSitemap(sitemapUrl),
    pages => submitToIndexNow(pages.filter(page => new URL(page).host === host), key),
    ms => new Promise(resolve => setTimeout(resolve, ms).unref())
  )
}
