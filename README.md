# Atlantic Lottery API Proxy
[![CI](https://github.com/watkinst/atlantic-lottery-node-proxy-server/actions/workflows/ci.yml/badge.svg)](https://github.com/watkinst/atlantic-lottery-node-proxy-server/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js 26+](https://img.shields.io/badge/node-%3E%3D26-brightgreen.svg)](.nvmrc)

CORS-friendly REST proxy for Atlantic Lottery winning numbers (Lotto 6/49, Lotto Max, Daily Grand and more), with simpler endpoints, ISO 8601 dates and caching.

Used by **[Lotto Stats](https://lottery.tdub.ca)** ([source](https://github.com/watkinst/lotto-stats)), a site with results, statistics, a ticket check and a draw simulator for Atlantic Canada's lotteries, in English and French.

> This is an unofficial project. It is not affiliated with or endorsed by Atlantic Lottery.

## Why?
Atlantic Lottery's winning-numbers API is public, but it's awkward to use from a web app. This proxy smooths over the rough edges:

- **Works from the browser.** The Atlantic Lottery API doesn't send CORS headers, so a `fetch` from a web page fails. This proxy adds `Access-Control-Allow-Origin: *` to every response.
- **Readable dates.** Dates like `/Date(1796527799000-0400)/` become `2026-12-05T23:29:59.000-04:00`.
- **Fewer requests.** Need the last 10 Lotto 6/49 draws? `/draws/Lotto649/10` gets them in a single request.
- **Clear errors.** Invalid input gets a JSON error that lists the valid values.
- **Caching and rate limiting.** Responses are cached, by the server and by browsers, and each client's request rate is limited, so repeat requests are fast and the Atlantic Lottery API isn't flooded.
- **Keeps working when the Atlantic Lottery API doesn't.** If it fails, the server keeps serving the last results it fetched.

## Requirements
Node.js 26. If you use [nvm](https://github.com/nvm-sh/nvm), run `nvm use` in the project directory to switch to the version in `.nvmrc`.

## Installation
1. Clone the repository to your local machine
1. cd into the cloned directory and execute `npm install` in a terminal

## Usage
Execute `npm start` in a terminal to start the server, or use `npm run dev` to start the server with auto-reload (tsx watch) enabled when files change. To run the compiled JavaScript instead, execute `npm run build` followed by `npm run start:prod`.

The server listens on port 3001 by default. Preface each of the endpoints below with `localhost:3001` when running the server locally.

The server reads these environment variables:

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | The port to listen on (e.g. `PORT=8080 npm start`) |
| `TRUST_PROXY` | `0` | The number of proxies in front of the server, such as a hosting platform's load balancer. See [Deployment](#deployment). |
| `PRELOAD_GAMES` | none | Games to keep in the cache, as a comma-separated list (e.g. `LottoMax30,Lotto649`), so the first request for their draws is fast. See [Deployment](#deployment). |
| `REDEPLOY_GAMES` | none | Games to watch, as a comma-separated list, so a site that builds their latest results into its pages is redeployed when the results change. See [Redeploying a site after each draw](#redeploying-a-site-after-each-draw). |
| `REDEPLOY_APP_ID` | none | The DigitalOcean App Platform app to redeploy |
| `DIGITALOCEAN_TOKEN` | none | A DigitalOcean token allowed to redeploy that app |
| `INDEXNOW_SITEMAP_URL` | none | The redeployed site's sitemap, so the pages each redeploy changes can be sent to IndexNow. See [Telling search engines what changed](#telling-search-engines-what-changed). |
| `INDEXNOW_KEY` | none | The site's IndexNow key |

### Endpoints
There are 5 simplified endpoints for current games:

1. `/latest` 
     - Returns latest results for all current games

1. `/latest/:game`
     - Returns latest results for a specific game
     - Valid `:game` values are the current games the Atlantic Lottery API has results for (e.g. Lotto649, LottoMax30, DailyGrand), so new games are supported automatically. `/games` lists them.
     - Using an invalid game value will return an error message showing the list of valid game values

1. `/draw_dates/:game`
      - Returns limited list of valid previous draw dates for a specific game

1. `/draw/:game/:date`
      - Returns results for a specific game and draw date
      - Date must be formatted as `YYYY-MM-DD`
      - Using an invalid date will return an error message showing the available valid dates

1. `/draws/:game/:count`
      - Returns results for the most recent draws of a specific game, newest first
      - Count must be a positive integer and represents the number of draws to return results for
      - Using an invalid count value, or one larger than the number of draws available, will return an error message

### Games
`/games` lists every game the Atlantic Lottery API has results for, with its status and the date of its latest draw:
```json
[
  { "game": "Lotto649", "status": "current", "latest_draw_date": "2026-12-05T23:29:59.000-04:00" },
  { "game": "LottoMax", "status": "discontinued", "latest_draw_date": "2026-04-10T23:29:59.000-03:00" }
]
```

A game is **discontinued** if it hasn't been drawn for 90 days. For example, Lotto Max's results moved from `LottoMax` to `LottoMax30` when the game changed in April 2026. If a game resumes, it becomes current again.

### Discontinued games
The endpoints above only accept current games. The same endpoints for discontinued games start with `/discontinued`:

- `/discontinued/latest`
- `/discontinued/latest/:game`
- `/discontinued/draw_dates/:game`
- `/discontinued/draw/:game/:date`
- `/discontinued/draws/:game/:count`

Using a game with the wrong set of endpoints returns an error naming the right one, e.g. `/latest/LottoMax` returns `Invalid game! LottoMax is discontinued: use /discontinued/latest/LottoMax.`

For some discontinued games, such as ShaBam and Pik4, the Atlantic Lottery API no longer lists draw dates. `/draw_dates` returns an empty list for them, but `/discontinued/draw/:game/:date` still returns a draw for any date it was held, and `/discontinued/draws` returns an error because there's no list of dates to count from.

### Health check
`/health` returns `{ "status": "ok" }` when the server is running. It doesn't call the Atlantic Lottery API and isn't rate limited, so hosting platforms and uptime monitors can use it as a health check.

### Responses
- **Dates** in draw results are ISO 8601 strings in the draw's local time, including its UTC offset (e.g. `2021-05-28T23:29:59.000-03:00`).
- **Compression:** responses over 1 KB are compressed with Brotli or gzip for clients that accept it, which includes all browsers. The JSON is the same once decompressed, and clients that don't accept compression get it uncompressed.
- **Caching:** the server caches what it fetches from the Atlantic Lottery API, and each response's `Cache-Control` header lets browsers and CDNs reuse it for the same length of time:

  | Data | Cached for |
  |---|---|
  | Latest draws (`/latest`, `/latest/:game`) | 2 minutes, so new results appear soon after a draw |
  | Draw dates, draws from the last 7 days, and `/draws` | 10 minutes, since recent results may still be edited |
  | Older draws | 1 day |
  | `/games` | 1 hour |

  Errors and `/health` are sent with `Cache-Control: no-store`, so they're never reused.
- **When the Atlantic Lottery API fails:** if cached data has expired and the Atlantic Lottery API can't be reached or returns an error, the server sends the expired data instead of an error, for up to a day after it expired, and logs a warning. Each request tries the Atlantic Lottery API again, so fresh results return as soon as it recovers.
- **Rate limiting:** each client IP may make up to 60 requests a minute. Responses include `RateLimit` and `RateLimit-Policy` headers showing the limit and how many requests remain.

### Examples
`GET /draw_dates/Lotto649`
```json
["2026-12-05", "2026-12-02", "2026-11-28", "2026-11-25", "2026-11-21"]
```

`GET /latest/Lotto649` (shortened)
```jsonc
{
  "draw": {
    "providerdrawId": "42010004474",
    "winning_numbers": ["20", "25", "27", "33", "36", "41"],
    "bonus_number": "04",
    "prize_payouts": [
      {
        "type": "Lotto649_5of6Bonus",
        "number_of_prizes": 3,
        "prize_value": 70687.4,
        "atlantic_breakdowns": [
          { "city": "BERESFORD", "province": "NB", "online": false, "number_of_prizes": 1 }
        ],
        "region_breakdowns": [
          { "region": "Ontario", "number_of_prizes": 2 },
          { "region": "Atlantic", "number_of_prizes": 1 }
        ]
        // ...
      }
      // ...the other prize levels
    ],
    "tag": "566792",
    "tag_prize_payouts": [ /* ... */ ]
  },
  "draw_date": "2026-12-05T23:29:59.000-04:00",
  "game": "Lotto649",
  "next_draw": {
    "draw_date": "2026-12-09T23:29:59.000-04:00",
    "jackpot": 18000000
    // ...
  }
  // ...
}
```

`GET /latest/Nope`
```json
{ "error": "Invalid game! Please use one of: Atlantic49, Bucko, DailyGrand, HitorMiss, KenoAtlantic, Lotto4, Lotto649, LottoMax30, PokerLotto, SalsaBingo, TWIST30." }
```

### Errors
Errors are returned as JSON in the format `{ "error": "message" }` with a matching HTTP status code:
- `400` for invalid request values (game, date or count), including a current game on a `/discontinued` endpoint or the reverse
- `404` for an endpoint not listed above, or results the Atlantic Lottery API could not find
- `429` if a client exceeds the rate limit. The `Retry-After` header gives the number of seconds to wait.
- `502` if the Atlantic Lottery API could not be reached or returned an error
- `504` if the Atlantic Lottery API did not respond within 10 seconds

## Deployment
The server runs on any host that supports Node.js apps, such as Render, Fly.io, Railway or DigitalOcean App Platform:

- **Build command:** `npm ci && npm run build`. Some hosts install dependencies automatically, in which case `npm run build` is enough.
- **Start command:** `npm run start:prod`. Don't use `npm start` in production: it uses tsx, a development dependency.
- **Health check path:** `/health`
- **Environment variables:** most hosts set `PORT` automatically. Set `TRUST_PROXY` yourself, as below, `PRELOAD_GAMES` to the games your site shows, and the [redeploy settings](#redeploying-a-site-after-each-draw) if your site builds results into its pages.

> [!IMPORTANT]
> Set `TRUST_PROXY` to the number of proxies in front of the server. That's usually `1` for a host's load balancer, plus `1` if a CDN such as Cloudflare is also in front of it. DigitalOcean App Platform needs `2`, because it routes every request through Cloudflare and then its own load balancer.
>
> If it's too low, requests appear to come from the proxies rather than the clients, so many clients share one rate limit of 60 requests a minute and start getting `429` errors once the site is busy. If it's too high, clients can avoid the rate limit by sending a made-up `X-Forwarded-For` header.
>
> To check it, compare the `pk` value in a response's `RateLimit-Policy` header from two different networks, such as Wi-Fi and a phone's mobile data. It's a hash of the address the rate limit counts, so it should differ between networks and stay the same for repeat requests from one of them. Only compare responses that reached the server: a CDN replays the headers of whichever response it cached (with Cloudflare, check for `cf-cache-status: MISS`).

When the host stops the server, for example to deploy a new version, it sends `SIGTERM`. The server then stops accepting connections, lets the requests in progress finish (for up to 10 seconds), and exits.

The cache is kept in memory, so it starts empty whenever the server restarts. The first request for a game's recent draws then makes one request to the Atlantic Lottery API per draw, which can take several seconds. To avoid that wait, set `PRELOAD_GAMES` to the games your site shows: the server then loads their draw dates and draws into the cache when it starts, and refreshes them every 5 minutes, fetching only what has expired. Four games take about 15 seconds to load, and the server answers requests meanwhile. Hosts that stop the server when it's idle, such as free plans on Render, restart it often, so a plan that keeps it running gives faster responses.

### Redeploying a site after each draw
A static site that builds each game's latest results into its pages, such as [Lotto Stats](https://lottery.tdub.ca), has to be rebuilt when a new draw comes out, and when the next jackpot is announced. Scheduled jobs, such as GitHub Actions' `schedule`, can start late or not at all, but this server already fetches the latest results, so it can start the rebuild itself. It does that for a site on DigitalOcean App Platform when these are set:

- `REDEPLOY_GAMES`: the games the site shows, as a comma-separated list. Include add-on games published separately, such as `TWIST30` with `LottoMax30`.
- `REDEPLOY_APP_ID`: the site's app ID, from its address in the DigitalOcean control panel (`cloud.digitalocean.com/apps/<app ID>`).
- `DIGITALOCEAN_TOKEN`: a DigitalOcean personal access token with custom scopes limited to apps (read and update), and an expiry date you'll remember to renew. On App Platform, add it as an encrypted environment variable.

Every 2 minutes, the server compares each game's latest results with the last ones it saw. Once they've changed and then stayed the same for 21 minutes, it asks App Platform to rebuild and deploy the site. The wait lets every cached copy of the old results expire, in this server's cache and in any CDN in front of it, so the build gets the new ones; it also lets results that come out together, such as Lotto Max and its Twist, go into one deployment. If the results keep changing, it redeploys anyway an hour after the first change. If DigitalOcean refuses, for example because the token has expired, the server logs the error and tries again 2 minutes later.

The server only remembers the results while it runs, so it doesn't redeploy for results that came out while it was restarting. Run only one instance with these set, or each instance will redeploy the site.

#### Telling search engines what changed
[IndexNow](https://www.indexnow.org) lets a site tell the search engines that use it (Bing and Yandex, and through Bing, DuckDuckGo and Yahoo) that pages have changed, so they show the new results within minutes instead of days. Google doesn't use it. When the site is redeployed, the server can tell IndexNow which pages changed if these are set too:

- `INDEXNOW_SITEMAP_URL`: the site's sitemap, e.g. `https://example.com/sitemap.xml`. Date each page whose content changes with the draws with a `<lastmod>`, as only new pages and pages with a new date are sent.
- `INDEXNOW_KEY`: a key of 8 to 128 letters, digits and dashes, e.g. from `openssl rand -hex 16`. The site must serve it at its root, in a text file named after the key that holds only the key: `https://example.com/<key>.txt`. That's how IndexNow knows the pages are yours.

When a redeploy starts, the server reads the sitemap, then checks it every minute until the new version is live, and sends IndexNow the pages that are new or have a new `<lastmod>`. If the sitemap hasn't changed after 30 minutes, because the deployment failed or changed no dated page, it sends nothing.

## Development
- `npm test` runs the tests with Node's built-in test runner. The route tests use a fake Atlantic Lottery API, so they don't need network access.
- `npm run typecheck` checks for TypeScript errors. tsx does not type-check, so run this before committing.

### Project structure
| File | Contents |
|---|---|
| `src/server.ts` | Entry point: starts the server, the cache sweep, preloading, redeploying and IndexNow, and shuts down cleanly |
| `src/app.ts` | Creates the Express app (CORS header, health check, rate limiting, routes, error handling) |
| `src/routes.ts` | The endpoints and their request validation |
| `src/atlantic-lottery-api.ts` | Requests to the Atlantic Lottery API, response formatting and caching |
| `src/config.ts` | Port, proxy, rate limit, preload, redeploy and IndexNow settings, Atlantic Lottery API URL, timeouts and cache durations |
| `src/cache.ts` | In-memory cache with expiry, which serves expired data if the Atlantic Lottery API fails |
| `src/preload.ts` | Loads the `PRELOAD_GAMES` into the cache and keeps them there |
| `src/redeploy.ts` | Redeploys a DigitalOcean app when the latest `REDEPLOY_GAMES` results change |
| `src/indexnow.ts` | Tells IndexNow which pages in the site's sitemap each redeploy changed |
| `src/concurrency.ts` | Runs async work with a limit on how many run at once |
| `src/dates.ts` | Converts Atlantic Lottery API dates to ISO 8601 |
| `src/api-error.ts` | Error type that carries an HTTP status code |
| `src/error-handler.ts` | Turns errors into JSON responses |
| `src/models/` | Types for the Atlantic Lottery API's responses |

Tests sit next to the code they test, as `*.test.ts` files.

## License
[MIT](LICENSE)
