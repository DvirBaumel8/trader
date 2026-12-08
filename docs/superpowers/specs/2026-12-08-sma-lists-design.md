# Lists with moving averages, and a morning WhatsApp of crossings

Status: final draft, 8 Dec 2026, awaiting the owner's go-ahead.

## Why

The owner wants to see, for groups of tickers he chooses, which ones trade
above or below a simple moving average (SMA), and to be told each morning
which ones crossed one. He said what he does next does not matter: "I just
need the information". So the feature reports facts and gives no advice.

## Goals

1. A new tab, **רשימות** (Lists), where the owner creates named lists of
   tickers, renames and deletes them, and adds and removes tickers the same
   way as Holdings (several at once).
2. For the chosen list, one SMA at a time out of 20, 50, 100, 150 and 200:
   which tickers are above it and which are below, with the last close and
   how far it is from the line in percent.
3. Every US trading day's result reaches him on WhatsApp the next morning
   at 10:30 Israel time, Monday to Friday. The message is in English and grouped
   by list (see Morning job). The app itself stays Hebrew.

## Non-goals

- No advice, scores or signals beyond the crossing itself.
- No intraday crossings: closes only.
- Holdings and the watchlist are not scanned. Only tickers in lists.
- No other notification channels and no in-app notification history.
- No per-list or per-SMA alert settings. Every list ticker, every one of
  the five SMAs.

## Anti-goals (a failure even if it works)

- A missed morning with no trace, or the same morning sent twice.
- A wrong crossing because a bar was missing or provisional.
- The phone number or the CallMeBot key in the public repo, a log line or
  an API response.

## Constraints

- The repository is public. Secrets live only in Render's environment and
  in Cloudflare Worker secrets.
- Render free: the API sleeps when idle (the 5-minute ping was turned off
  on 8 Dec by the owner's choice). The morning job must wake it.
- Free services only.
- Prices come from the existing Yahoo client (`yahooClient.dailyBars`).
- Tests never call Yahoo, CallMeBot or any outside service.
- The app is Hebrew-only and right-to-left; tickers and numbers stay LTR.

## Approaches considered for the morning trigger

1. **The existing Cloudflare Worker `trader-keepalive` on a daily cron
   (chosen).** Free, already deployed by `deploy-keepalive.yml`, and
   Cloudflare crons fire on time. It calls the API, which wakes it.
2. GitHub Actions `schedule`. Free, but often 10 to 30 minutes late and
   sometimes skipped under load. Rejected for a 10:30 promise.
3. A timer inside the API. Rejected: the API is asleep at 10:30.

The owner approved this approach on 8 Dec 2026.

## Decided with the owner

- Channel: WhatsApp through CallMeBot (free; owner activates it once).
- Message days: Monday to Friday, 10:30 Israel time. Monday covers Friday.
  If the previous US session was a holiday there is nothing new and
  nothing is sent.
- Five SMAs: 20, 50, 100, 150, 200. One shown at a time in the tab.

## Design

### Data

New tables (one migration):

- `ticker_list`: `id`, `user_id`, `name` (1 to 40 chars, unique per user),
  `position`, `created_at`.
- `ticker_list_item`: `list_id`, `instrument_id`, `position`; primary key
  (`list_id`, `instrument_id`); cascade on list delete.
- `sma_alert_run`: `session_date` (the US trading day reported, primary
  key), `sent_at`, `status` (`sent`, `failed`, `empty`), `detail` (short
  text, no secrets). It is the once-per-day guard and the trace.

Limits (builder's call, stated here): 20 lists per user, 50 tickers per
list, matching the watchlist limit.

### SMA calculation (`backend/src/sma/`)

- Bars: `dailyBars(symbol, from)` with about 420 calendar days of lookback,
  enough for 201 closes. Cached in memory per symbol per session date, like
  `moves.service.ts` does.
- Only complete sessions count: drop a bar dated today (America/New_York)
  while the market is open or before the close has settled (reuse the
  helpers in `market-data/session.ts`).
- `SMA_n(t)` = mean of the `n` closes ending at session `t`. A ticker with
  fewer than `n` closes shows `—` for that SMA and is never reported as
  crossing it.
- Direction of an SMA (owner's request, 8 Dec; retuned the same night after
  TSLA's SMA 150 showed "up" at +0.31% while flat on the chart): `slopePct`
  = change of `SMA_n` over the last 20 sessions. `up` above +1%, `down`
  below -1%, otherwise `flat`. Too little history for `t-20`: no direction.
- Crossed above at session `t`: `close(t-1) <= SMA_n(t-1)` and
  `close(t) > SMA_n(t)`. Crossed below: `close(t-1) >= SMA_n(t-1)` and
  `close(t) < SMA_n(t)`.

### API (JWT, owner's lists)

- `GET /lists`, `POST /lists {name}`, `PATCH /lists/:id {name}`,
  `DELETE /lists/:id`, `PUT /lists/order {ids}`.
- `POST /lists/:id/items {symbols}` (same normalisation and `notFound`
  answer as `POST /holdings`), `DELETE /lists/:id/items/:symbol`,
  `PUT /lists/:id/items/order {symbols}`.
- `GET /lists/:id/sma?period=50` returns `{ period, sessionDate, above:
  [...], below: [...], missing: [...] }`, each row `{ symbol, name, close,
  sma, distancePct, slope: 'up'|'flat'|'down'|null, slopePct }`. Above and below are sorted by distance, largest
  first.

### Morning job

- `POST /alerts/sma/run`, `@Public()` but guarded by header
  `X-Cron-Token` compared in constant time with env `CRON_TOKEN`. 401
  otherwise.
- Steps: (1) if Israel local time is not between 10:15 and 10:59 on a
  Monday to Friday, answer `skipped` (this is how the two UTC crons
  collapse to one around daylight saving); (2) find the last complete US
  session from SPY's bars; (3) if `sma_alert_run` already has that
  session, answer `already-sent`; (4) collect the default owner's lists and
  their tickers (bars fetched once per ticker); (5) compute crossings for all five SMAs;
  (6) send one WhatsApp message; (7) write the run row.
- Message (English, owner's choice 8 Dec; grouped by list, owner's choice):
  ```
  Good morning <ALERT_NAME> 👋 Crossings on Mon 7 Dec:

  AI chips
  TSM ⬆️ crossed above SMA 50 (rising, +1.2%), SMA 150 (flat, +0.4%)
  NVDA ⬇️ fell below SMA 20 (falling, -0.8%)

  Big tech
  META ⬇️ fell below SMA 20 (falling, -0.8%)
  ```
  Each crossed SMA carries its direction and how far the close is from it
  in percent. Lists in the owner's order; tickers in list order. Lists with
  no crossing are left out; a ticker in two lists appears under both.
  No crossings anywhere: `Good morning <ALERT_NAME>, no crossings on Mon 7 Dec.`
  `ALERT_NAME` is a Render env var, so no personal name sits in the public
  repo. No list tickers at all: nothing is sent and the run is `empty`.
  Tickers whose bars failed to load are listed at the end as
  `Could not load: X, Y`.
- Sending: `GET https://api.callmebot.com/whatsapp.php?phone=…&text=…&apikey=…`
  from env `CALLMEBOT_PHONE` and `CALLMEBOT_APIKEY`. URL-encode the text;
  keep it under CallMeBot's length limit by splitting into several
  messages if needed. One retry on failure, then `status=failed`. The URL
  is never logged.

### Worker

- `keepalive/wrangler.jsonc` crons: `25 7 * * 1-5` and `25 8 * * 1-5`
  (10:25 in Israel in summer and in winter; the API's Israel-time check
  picks the right one).
- The scheduled handler POSTs to `/alerts/sma/run` with `X-Cron-Token`
  from a Worker secret, waits up to 3 minutes (cold start about 50s), and
  logs only the status.
- Rename the Worker's purpose in docs; the name `trader-keepalive` can stay.

### Frontend

- New route `/lists` and nav tab **רשימות**.
- Top: list picker, "רשימה חדשה", rename, delete (with a confirm in the
  page, not a browser dialog).
- SMA chips: 20 50 100 150 200; the choice is remembered on the device.
- Two sections: **מעל SMA 50 (n)** and **מתחת ל-SMA 50 (n)**; rows show
  ticker (link to its knowledge graph when one exists), close, distance %,
  and the SMA's direction as ↗ / → / ↘ with its 10-session change in %.
- Add box and remove, like Holdings.

## Setup the owner does once

1. In WhatsApp, activate CallMeBot as its site describes; he receives a key.
2. He stores phone and key as Render env vars, by a hidden prompt command
   that DOM gives him (never pasted in chat).
3. DOM generates `CRON_TOKEN` and sets it in Render and as the Worker secret.

## Left to the builder

- Exact Hebrew wording of buttons and empty states.
- Splitting the work into backend, job, worker and frontend tasks, with
  tests for: SMA math, crossing edges (equal to the line, missing history,
  provisional bar), the time window and once-per-session guard, message
  building and splitting, token check, and the Lists screen.
