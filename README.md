# atlantic-lottery-node-proxy-server
A node proxy server for the Canadian Atlantic Lottery API

## Motivation
Creating a way to access the Atlantic Lottery API from within an application making requests through a browser. This node proxy server sets the **Access-Control-Allow-Origin** header to "*" in order to prevent CORS errors when accessing the API. It also provides a simplified API for hitting the more verbose Atlantic Lottery API endpoints.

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
MIT License

Copyright (c) 2023 Trevor Watkinson

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.