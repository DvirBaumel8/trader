# Deployment

## Live URLs

Deployed 2026-09-05. These are the real ones — use them, not the example
names below:

| Piece | URL |
|---|---|
| App | https://trader-app-55e.pages.dev |
| API | https://trader.92.4.213.108.sslip.io |

**The Pages name is not the one we asked for, and that is normal.** Cloudflare
adds a suffix when a name is taken — `trader-app.pages.dev` was already taken by an unrelated
stranger's site, so ours became `trader-app-55e`. Opening the unsuffixed URL
shows *someone else's page*, which reads exactly like a broken deploy and
cost an hour once. Always take the URL from the deploy output, never by
assuming the project name.

Three pieces, each on a free tier — the same combination already proven in
the sibling `sapako` project:

| Piece | Host | Config |
|---|---|---|
| Frontend | Cloudflare Pages | `.github/workflows/deploy-web.yml` |
| API | Oracle VM `apps-1` (since 24 Dec 2026; Render before) | `deploy/oracle/` |
| Postgres | Neon | none — connection string set by hand |

Postgres is on Neon's free tier; only the API moved to the VM.

## 0. Create the GitHub repo and rename the branch

Cloudflare Pages and this repo's workflow both assume the production branch
is `main`, but this repository's local branch is `master`. Rename it and
push, before doing anything else below:

```bash
git branch -m master main
gh repo create <choose-a-repo-name> --private --source=. --remote=origin
git push -u origin main
```

(Or create the GitHub repo via the web UI first, then `git remote add origin <url>` and push.)

## 1. Neon (database)

1. Create a project at neon.tech. Region: `eu-central-1` (Frankfurt); the VM
   is in Turin, and every query crosses this gap.
2. Copy the **pooled** connection string. It looks like
   `postgresql://user:pass@ep-xxx-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require`.
   Use the pooled endpoint, so restarts never exhaust direct connections.

## 2. Generate the password hash

Trader has one shared password, not accounts. Generate its bcrypt hash
locally (never commit the plaintext password or the hash):

```bash
node -e "console.log(require('bcryptjs').hashSync(process.argv[1], 10))" 'choose-a-real-password'
```

This password is the only thing protecting your real trading data from the
public internet — use a long, random one from a password manager (20+
characters), not something memorable.

Keep the printed hash for the next step.

## 3. Oracle VM (API)

The API is one container on the shared VM: project `trader`, folder
`/opt/trader`, loopback port 8095. The VM's Caddy (`/opt/ghl/Caddyfile`, one
block of its own) serves it at https://trader.92.4.213.108.sslip.io. Never touch
the other apps' folders or Caddy blocks.

**Deploy** (by hand; a push alone does not deploy the API). Push to `main`, then:

```bash
ssh -i ~/oracle_vm ubuntu@92.4.213.108 sudo bash /opt/trader/repo/deploy/oracle/deploy.sh <full sha>
```

It builds that commit, starts it (migrations run first), checks
`/health/ping`, and goes back to the previous image if the check fails. An
older sha rolls back the code, not a migration.

**Settings** live only in `/opt/trader/trader.env` (root, mode 600), one
`NAME='value'` a line; the single quotes keep a `$` in the password hash
literal. After a change, run the deploy command again with the live sha and
`docker compose` recreates the container. Never print the file.

| Variable | Value |
|---|---|
| `DATABASE_URL` | the Neon pooled string from step 1 |
| `WEB_ORIGINS` | the real Pages URL, e.g. `https://trader-app-55e.pages.dev` (plus any custom domain, comma-separated). A mismatch here fails CORS and every screen shows "Can't reach the server" |
| `APP_PASSWORD_HASH` | the hash from step 2 |
| `GEMINI_API_KEY` | optional; a Gemini API key from Google AI Studio. Without it every chat message becomes a prompt for the owner's Gemini conversation |
| `ALPHAVANTAGE_API_KEY` | optional; a free Alpha Vantage key. Without it the knowledge Fundamentals table shows actuals with `—` for expected |
| `CRON_TOKEN` | the shared secret for `POST /alerts/sma/run`; the same value as the repo secret `CRON_TOKEN` (section 5). Unset means the route always answers 401 |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `ALERT_NAME` | the morning message's Telegram bot, the owner's chat with it and the name in the greeting (see Morning message setup) |
| `CALLMEBOT_PHONE`, `CALLMEBOT_APIKEY` | optional WhatsApp channel through CallMeBot, used only when the Telegram pair is unset |

`JWT_SECRET` (a long random value) and `DATABASE_SSL=true` are required too:
Neon needs TLS, and the code defaults it off so local Postgres still works.

## 4. Cloudflare Pages (frontend)

1. In this GitHub repo's settings, add:
   - Secret `CLOUDFLARE_API_TOKEN` — a Cloudflare API token with Pages edit
     permission.
   - Secret `CLOUDFLARE_ACCOUNT_ID` — from the Cloudflare dashboard.
   - Repository variable `VITE_API_BASE_URL` — the API address (`https://trader.92.4.213.108.sslip.io`).
2. Push to `main` (or run the `deploy-web` workflow manually). It creates
   the Cloudflare Pages project on first run and deploys.
3. Note the production URL from the workflow's run summary — Cloudflare may
   have suffixed the project name, as it did here
   (`https://trader-app-55e.pages.dev`). Do not assume `<project>.pages.dev`:
   that name may belong to someone else entirely.

## 4b. Twelve Data (parked)

The Twelve Data client (extended-hours prices) is parked in
`backend/lib/market-data` and is not loaded by the app. No
`TWELVEDATA_API_KEY` is needed; a key already set on the VM is
ignored and can be removed.

## 5. Morning SMA alert call

A small Cloudflare Worker under `keepalive/` calls the morning SMA alert job:

```
Cloudflare Cron Trigger (weekdays 07:25, 07:40, 08:25, 08:40 UTC)
  -> keepalive Worker scheduled handler
  -> POST https://trader.92.4.213.108.sslip.io/api/alerts/sma/run
     (header x-cron-token)
  -> backend sends the SMA alert once, if it is 10:15-10:59 in Israel
```

- The four UTC times land at 10:25 and 10:40 Israel time in both summer and
  winter. The backend decides by itself whether the time is right and
  de-duplicates per session, so the extra runs are harmless; the 10:40 run
  retries a failed morning. The request
  waits up to 180 seconds.
- `keepalive/src/index.ts` is the scheduled handler and `runMorningAlert`;
  `keepalive/src/index.test.ts` covers the request, a 401 and a network
  failure with an injected `fetch`. The token is never logged.
- `keepalive/wrangler.jsonc` declares the Worker name, entrypoint and crons.
  `workers_dev` is disabled: the Worker has no public route.
- `CRON_TOKEN` is a Worker secret, set by the workflow from the repo secret of
  the same name (`npx wrangler secret put CRON_TOKEN`, after the deploy). The
  backend needs the same value as its `CRON_TOKEN` environment variable.
- `.github/workflows/deploy-keepalive.yml` tests, typechecks, and deploys the
  Worker on pushes touching `keepalive/**`, using the same
  `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` repo secrets
  `deploy-web.yml` already uses. Every branch verifies it; only `main`
  replaces the shared production Worker and sets the secret.
- A failed call is logged to the Worker's Cloudflare logs and not retried
  inside the run; the next Cron Trigger tries again. It does not page anyone.

One-time setup: add the repo secret `CRON_TOKEN` and the same value to the
backend's environment, then push to `main`. No Cloudflare dashboard steps
beyond the Pages ones you already did in step 0 — the same API token covers
Workers.

### Morning message setup

The morning message goes to Telegram (preferred) or, when the Telegram pair is
unset, to WhatsApp through CallMeBot.

Telegram: in Telegram the owner opens @BotFather, sends `/newbot`, gets a bot
token and sends the new bot any message. `TELEGRAM_BOT_TOKEN`,
`TELEGRAM_CHAT_ID` (from the bot's `getUpdates`) and `ALERT_NAME` go in
`/opt/trader/trader.env`.

CallMeBot (WhatsApp): the owner activates it on his own WhatsApp (callmebot.com)
and gets a key. `CALLMEBOT_PHONE`, `CALLMEBOT_APIKEY` and `ALERT_NAME` go in the
same file.

## 6. Move the real data

Done once in September 2026, for the old portfolio and journal tables, which
the rebuild leaves in the database unused. Kept as the procedure for moving a
local database to Neon.

Only after steps 1–5 are deployed and you've confirmed you can log into the
**empty** production app from your phone (off Wi-Fi, to prove it's actually
public), move your real data over. That empty-app checkpoint logs in, which
calls `ensureDefaultUser()` and inserts a throwaway `users` row into Neon —
expected, and cleaned up below. Run locally, once:

```bash
pg_dump -d trader --data-only --no-owner --no-privileges --no-comments \
  --exclude-table=migrations > /tmp/trader-data.sql
psql "<the Neon pooled connection string>" < /tmp/trader-data.sql
```

`--data-only` matters: Neon's schema was already created by the migration on
first deploy, so restoring a full schema+data dump would error
"relation already exists" for every table and index. `--exclude-table=migrations`
matters too: Neon already has its own migrations bookkeeping row from
the first deploy, and this dump should only add data, not fight over
migration history.

Verify row counts match before trusting it:

```bash
psql -d trader -c "SELECT count(*) FROM transactions;"
psql "<the Neon pooled connection string>" -c "SELECT count(*) FROM transactions;"
```

Repeat for `cash_flows`, `journal_entries`, `dividends`, `instruments`,
`tags`, `entry_tags`, `stop_levels`, and `daily_closes` — these should match
exactly. `users` is the one exception: Neon may show one row **more** than
local right after the restore, because of the stray row from the empty-app
checkpoint below — resolve that next, then `users` will match too.

Then check for the stray `users` row created by the empty-app checkpoint:

```bash
psql "<the Neon pooled connection string>" -c 'SELECT id, "createdAt" FROM users ORDER BY "createdAt";'
```

This must show exactly **one** row — the real one, just restored from the
dump. If it shows two, the stray row is the one with the more recent
`createdAt` (the real row predates it, from the owner's actual history);
delete it by its `id` specifically, e.g.
`DELETE FROM users WHERE id = '<stray-id>'` — not by any other filter, since
every other table's `userId` column references the real row's `id`
specifically and deleting the wrong row orphans all of it.

This is a one-time, by-hand step — not a script that could be run twice by
accident.

## Environments

There is no staging environment, deliberately. `main` is production; work is
built and tested locally, then pushed. Every branch pushed to GitHub gets its
own Cloudflare preview URL for testing on a real phone before merging.

## Google sign-in (optional, and OFF until you set it up)

Google sign-in is built but inert until it has credentials, which only you can
create. Without them the app behaves exactly as it did: `GET /auth/config`
reports `google: false` and the button is never rendered, so there is no dead
end for anyone to press.

To turn it on:

1. In the Google Cloud console, create an **OAuth 2.0 Client ID** of type *Web
   application*.
2. Add your Pages URL to **Authorized JavaScript origins**
   (`https://trader-app-55e.pages.dev`, plus `http://localhost:5173` for local
   work).
3. Set the client id in **two** places — they are the same value:
   - VM (`/opt/trader/trader.env`): `GOOGLE_CLIENT_ID` (the API verifies the token against it)
   - GitHub repository variable: `VITE_GOOGLE_CLIENT_ID` (the browser needs it
     to render the button; it is baked into the build, and it is not a secret)

There is no client *secret* anywhere: this is the ID-token flow, where Google
signs an assertion in the browser and the API verifies the signature. Nothing
to leak, and no callback URL to keep in sync.

**Existing accounts are linked, not duplicated.** Signing in with Google using
an address that already has a password account reaches that account, because
the verifier only reports an email when Google says it is verified.

## Local development

### Iterating

Run these in separate terminals:

```bash
npm run start:dev --prefix backend
npm run dev --prefix frontend
```

The frontend runs on port 5173 and proxies API requests to the backend. After
adding a migration file to `backend/src/database/migrations/` and registering
it in `backend/src/database/data-source.ts`, run:

```bash
cd backend && npm run migration:run
```

### Production-shaped

```bash
npm run dev
```

This builds the backend and serves the API plus `frontend/dist` on port 3000.
Do not run it while the backend watcher is active, because the build replaces
`backend/dist`.
