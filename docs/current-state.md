# Current State

> Read this when you need to know what is true now before planning, resuming, deploying, or testing work.

**Last verified:** 2026-12-08 against `backend/src/assistant/router.ts`,
`backend/src/assistant/assistant.service.ts`, `backend/src/holdings/`,
`backend/src/watchlist/`, `backend/src/ticker-lists/`, `backend/src/alerts/`, `keepalive/`, `backend/src/database/data-source.ts`,
`frontend/src/routes/`, `.github/workflows/`, `package.json`,
`backend/package.json`, `deploy/oracle/`, and `docs/DEPLOYMENT.md`.

This is a current-state reference, not a changelog. Follow the linked source
documents for decisions, implementation detail, and history.

## Current product

Trader remembers what the owner holds (symbols only; always long) and watches
(symbol), never his numbers. The only in-product AI is a free Gemini model
that routes chat messages. Several screens with a tab bar under the header,
plus Login:

- **Chat** (`/`, home). One input box; the reply to the message just sent
  appears below it. Nothing is stored except the effect on holdings and
  watchlist.
- **Holdings** (`/holdings`). Symbols only, always long. The input takes several
  tickers at once (spaces, commas or semicolons; list numbering is ignored) and
  shows a one-line summary of what was added; remove uses edit mode plus a
  second tap. In edit mode each row has a drag handle (`≡`); the order is saved
  on the server per user and new items go last. A `Show ATR` button (remembered
  on the device) adds ATR% and today's move columns from `/api/market/moves`;
  the move is coloured only when it is bigger than the ATR.
- **Watchlist** (`/watchlist`). Symbols only; bulk add like Holdings, drag to reorder, and remove (limit 50). Has the same `Show ATR` columns.
- **Lists** (`/lists`, tab רשימות). Named ticker lists (up to 20 lists, 50 tickers
  each): create, rename, delete, bulk add, drag to reorder tickers inside a list.
  Lists keep their creation order (the morning message uses it too).
  A list opens an SMA view (periods 20, 50, 100, 150, 200 on daily closes):
  tickers above and below the average, by distance, with slope and the close.
- **Earnings** (`/earnings`). This week's (Mon-Fri) reports for holdings and
  watchlist as a five-column calendar: timing icon, holding/watchlist mark,
  `~` when the date is an estimate. A Both/Holdings/Watchlist filter, and a
  "Next earnings" list with days until each report (Soonest or A-Z). Filter
  and sort are remembered on the device.
- **Know** (`/knowledge`). Lists every ticker with a knowledge graph (node
  count, last update, a dot when there are new nodes) with a ticker search.
  `/knowledge/:symbol` shows the graph left-to-right (React Flow + dagre): pan,
  pinch-zoom, a `Fit` button, new nodes outlined with a `new` tag (relative to
  the previous visit). Tapping a node opens a bottom sheet (question, text,
  sources, update date, connected nodes). A `Fundamentals` node also shows a
  live table: the last four quarters (EPS and revenue against expectations,
  revenue growth, free cash flow), the next report, and cash, debt and net
  cash; figures show the reporting currency code when it is not USD. Read-only.
  In Holdings, Watchlist and Earnings a ticker is a link to its graph, with a
  small dot when one exists.

The whole app is in Hebrew and right-to-left (`<html lang="he" dir="rtl">`, logical
Tailwind classes, tickers and numbers kept left-to-right with `dir="ltr"`; dates
use `he-IL`). The knowledge-graph canvas stays left-to-right inside the page.
User-facing API errors and chat replies are Hebrew; error codes and the `kb`
tool's messages stay English.

Chat routing: a free Gemini model (`gemini-3.5-flash-lite`) reads each message and
picks one of buy, sell, watch, unwatch or none; the backend validates and
performs it. The model never writes, and a message containing `?` never
performs an action. Several tickers can be pasted at once (up to 50). The
reply is a short summary, in Hebrew, for example `נוספו: NVDA`. Anything else gives a Gemini prompt with Copy, Copy & open Gemini and Clear buttons;
so does a failed model call or a missing `GEMINI_API_KEY`, with a note that
it could not be read automatically. The moving-average check was removed from
chat (its code, with quotes and price history, is parked in
`backend/lib/market-data`). Tickers are 1-5 letters (optional `.X` class); an unknown ticker is
reported and nothing is saved. The prompt holds the message, today's date,
holdings and watchlist symbols (`backend/src/assistant/prompt.ts`).

The old journal, transaction, stop, ranking and brief tables and the unused
watchlist columns stay in the database, unread.

## Morning message

On weekdays around 10:30 Israel time (window 10:15-10:59) the Cloudflare Worker
in `keepalive/` calls `POST /alerts/sma/run`; the API sends one English
message, grouped by list, with the tickers that
crossed their SMA. A first `⭐ SMA 150 setup` line names each ticker that
crossed above SMA 150 while the 150 line is flat or rising (the owner's setup).
A `🔴 Below SMA 150` line under it names each ticker that fell below SMA 150,
whatever the line's direction.
It is sent once per US session (`sma_alert_runs`); a failed
send is retried by the next call in the window. It goes to Telegram when
`TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` are set, else to WhatsApp through
CallMeBot (`CALLMEBOT_PHONE`, `CALLMEBOT_APIKEY`; its bot was full in Dec 2026).
Also needs `CRON_TOKEN` and `ALERT_NAME` on the VM (see
[deployment](DEPLOYMENT.md)).

## Operating facts

- For local iteration, run `npm run start:dev --prefix backend` and
  `npm run dev --prefix frontend` in separate terminals. The frontend proxies
  API requests to the backend. Root `npm run dev` is production-shaped: it
  builds the backend, then serves the API and `frontend/dist` from one process.
- Production is Cloudflare Pages for the frontend, an Oracle VM for the API, and Neon
  for PostgreSQL. The container runs compiled migrations before starting the API.
  `main` is production; there is deliberately no staging environment, while
  pushed branches receive Cloudflare previews.
- The API uses a global JWT bearer-token guard. The owner can use the shared
  app-password path; email/password accounts are supported and signup is
  open; Google sign-in is optional and remains absent until its client ID is
  configured. A token whose user no longer exists is rejected, and production
  refuses app-password sign-in when `APP_PASSWORD_HASH` is unset.
- Nothing gates production on tests: a push to `main` deploys the API and the
  frontend without a CI test run, so run the suites before pushing.
- Treat the local `trader` database as real data: never run destructive test or
  reset work against it. Use `trader_test` for backend verification and the
  disposable `trader_e2e` database for browser runs; production data is kept in
  Neon. See [deployment](DEPLOYMENT.md) for environment and migration detail.
- The API runs on the Oracle VM (24 Dec 2026) and no longer sleeps; Render and
  the Mac mini host are retired. The repository is public and the VM clones it:
  never commit a key, a graph's content or personal data.

## Active checkpoints

- The owner tries the chat on his phone.
- Hold the prompt-design session: decide what the Gemini prompt should carry.
- Decide which question type to add next (price, earnings date, list scan).
- Decide whether to drop the old tables.

## Update this document when

- A user-visible capability ships, changes materially, or is removed.
- Local run commands, deployment topology, authentication, or database
  separation changes.
- An active checkpoint is completed, reframed, or gains the owner's concrete
  input.

Keep this concise and present-tense. Put history in `git log` or the relevant
source document, rather than extending this reference into a changelog.
