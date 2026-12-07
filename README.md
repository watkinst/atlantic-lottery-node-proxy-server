# atlantic-lottery-node-proxy-server
[![CI](https://github.com/watkinst/atlantic-lottery-node-proxy-server/actions/workflows/ci.yml/badge.svg)](https://github.com/watkinst/atlantic-lottery-node-proxy-server/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js 26+](https://img.shields.io/badge/node-%3E%3D26-brightgreen.svg)](.nvmrc)

CORS-friendly REST proxy for Atlantic Lottery winning numbers (Lotto 6/49, Lotto Max, Daily Grand and more), with simpler endpoints, ISO 8601 dates and caching.

> This is an unofficial project. It is not affiliated with or endorsed by Atlantic Lottery.

## Why?
Atlantic Lottery's winning-numbers API is public, but it's awkward to use from a web app. This proxy smooths over the rough edges:

- **Works from the browser.** The Atlantic Lottery API doesn't send CORS headers, so a `fetch` from a web page fails. This proxy adds `Access-Control-Allow-Origin: *` to every response.
- **Readable dates.** Dates like `/Date(1796527799000-0400)/` become `2026-12-05T23:29:59.000-04:00`.
- **Fewer requests.** Need the last 10 Lotto 6/49 draws? `/draws/Lotto649/10` gets them in a single request.
- **Clear errors.** Invalid input gets a JSON error that lists the valid values.
- **Caching.** Responses are cached, so repeat requests are fast and the Atlantic Lottery API isn't flooded.

## Requirements
Node.js 26 or later. If you use [nvm](https://github.com/nvm-sh/nvm), run `nvm use` in the project directory to switch to the version in `.nvmrc`.

## Installation
1. Clone the repository to your local machine
1. cd into the cloned directory and execute `npm install` in a terminal

## Usage
Execute `npm start` in a terminal to start the server, or use `npm run dev` to start the server with auto-reload (tsx watch) enabled when files change. To run the compiled JavaScript instead, execute `npm run build` followed by `npm run start:prod`.

The server listens on port 3001 by default; set the `PORT` environment variable to use a different port (e.g. `PORT=8080 npm start`). Preface each of the endpoints below with `localhost:3001` when running the server locally.

There are 5 simplified endpoints available:

1. `/latest` 
     - Returns latest results for all games

1. `/latest/:game`
     - Returns latest results for a specific game
     - Valid `:game` values are the games the Atlantic Lottery API currently has results for (e.g. Lotto649, LottoMax, DailyGrand), so new games are supported automatically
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

Dates in draw results are ISO 8601 strings in the draw's local time, including its UTC offset (e.g. `2021-05-28T23:29:59.000-03:00`).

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
{ "error": "Invalid game! Please use one of: Atlantic49, Bucko, DailyGrand, HitorMiss, KenoAtlantic, Lotto4, Lotto649, LottoMax, LottoMax30, Pik4, PokerLotto, SalsaBingo, ShaBam, TWIST30." }
```

### Errors
Errors are returned as JSON in the format `{ "error": "message" }` with a matching HTTP status code:
- `400` for invalid request values (game, date or count)
- `404` for an endpoint not listed above, or results the Atlantic Lottery API could not find
- `502` if the Atlantic Lottery API could not be reached or returned an error
- `504` if the Atlantic Lottery API did not respond within 10 seconds

## Development
- `npm test` runs the tests with Node's built-in test runner. The route tests use a fake Atlantic Lottery API, so they don't need network access.
- `npm run typecheck` checks for TypeScript errors. tsx does not type-check, so run this before committing.

### Project structure
| File | Contents |
|---|---|
| `src/server.ts` | Entry point: starts the server and the cache sweep |
| `src/app.ts` | Creates the Express app (CORS header, routes, error handling) |
| `src/routes.ts` | The endpoints and their request validation |
| `src/atlantic-lottery-api.ts` | Requests to the Atlantic Lottery API, response formatting and caching |
| `src/config.ts` | Port, Atlantic Lottery API URL, timeout and cache durations |
| `src/cache.ts` | In-memory cache with expiry |
| `src/concurrency.ts` | Runs async work with a limit on how many run at once |
| `src/dates.ts` | Converts Atlantic Lottery API dates to ISO 8601 |
| `src/api-error.ts` | Error type that carries an HTTP status code |
| `src/error-handler.ts` | Turns errors into JSON responses |
| `src/models/` | Types for the Atlantic Lottery API's responses |

Tests sit next to the code they test, as `*.test.ts` files.

## License
[MIT](LICENSE)
