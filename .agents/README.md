# Lanbeb Bot

Telegram bot for reading challenges. Members create or join challenges, commit to daily reading targets, log daily pages with optional notes, inspect other members' progress, and track net penalty balances in Ethiopian Birr (ETB).

Runs either **serverless on Cloudflare Workers + D1** (free tier, 24/7 webhook) or **locally via Node.js long-polling + SQLite**.

## Prerequisites

- Node.js 20+
- A Telegram bot token from [@BotFather](https://t.me/BotFather)
- For Cloudflare deployment: a free [Cloudflare account](https://dash.cloudflare.com/) (no credit card required for Workers + D1 free tier)

---

## Option 1: Deploy to Cloudflare Workers + D1 (Recommended, $0/month)

1. **Install dependencies & log in to Wrangler:**
   ```bash
   npm install
   npx wrangler login
   ```
2. **Create the D1 database:**
   ```bash
   npx wrangler d1 create lanbeb-db
   ```
   Copy the `database_id` printed by Wrangler into `wrangler.toml`.
3. **Apply the schema migration:**
   ```bash
   npm run db:migrate:remote
   ```
4. **Set secrets:**
   ```bash
   npx wrangler secret put BOT_TOKEN
   # Paste your @BotFather token

   # Optional but recommended (verifies requests come from Telegram):
   npx wrangler secret put WEBHOOK_SECRET
   # Enter a random secret string (letters/digits/hyphens/underscores)
   ```
5. **Deploy the Worker:**
   ```bash
   npm run deploy
   ```
   Wrangler outputs your Worker URL, e.g. `https://lanbeb-bot.<your-subdomain>.workers.dev`.
6. **Register the Telegram webhook (one-time):**
   ```bash
   curl -X POST "https://api.telegram.org/bot<YOUR_BOT_TOKEN>/setWebhook" \
     -H "Content-Type: application/json" \
     -d '{"url":"https://lanbeb-bot.<your-subdomain>.workers.dev","secret_token":"<YOUR_WEBHOOK_SECRET>"}'
   ```
   (Omit `"secret_token"` if you didn't set `WEBHOOK_SECRET`.)
   Verify health anytime by visiting `https://lanbeb-bot.<your-subdomain>.workers.dev/health`.

### D1 Backups
```bash
npx wrangler d1 export lanbeb-db --remote --output=lanbeb-d1-backup.sql
```

---

## Option 2: Run Locally (Long-Polling + Local SQLite)

```bash
npm install
cp .env.example .env
# Edit .env and set BOT_TOKEN=<your-bot-token>
npm start
```

### Local SQLite Backup & Restore
```bash
npm run backup
# Writes WAL-safe backup to backups/lanbeb-<timestamp>.db
# Or specify a custom path:
npm run backup -- /path/to/lanbeb-backup.db
```

### VPS Deployment (systemd / pm2 / screen)
If hosting on a Linux VM with local SQLite instead of Cloudflare:
- **systemd**: point `ExecStart` to `/usr/bin/env npm start` in `/home/.../lanbeb`.
- **pm2**: `pm2 start npm --name lanbeb-bot -- start && pm2 save`
- **screen**: `screen -S lanbeb-bot` then `npm start`


## Mini App local testing

Use the [Telegram staging and cutover checklist](MINI_APP_CUTOVER.md) to run the final mobile test with a separate bot and isolated D1 data.

Build the static assets from the repository root.

```bash
node --import tsx scripts/build-mini-app.ts
```

For a local SQLite test, set `MINI_APP_TEST_BOT_TOKEN` to a separate test bot’s token and `MINI_APP_SESSION_SECRET` to a dedicated random secret in a private environment file outside the repository. The web server listens on loopback at port 8788 by default. `MINI_APP_PORT` changes the port, and `MINI_APP_TEST_DB_PATH` selects a local test database. The default is `lanbeb-mini-app-test.db`.

```bash
node --env-file /path/to/lanbeb-test.env --import tsx scripts/serve-mini-app.ts
```

Open `http://127.0.0.1:8788/app/` for the browser entry check. For a mobile Telegram check, use an HTTPS test URL that serves the local app or an isolated staging instance. In the private test environment file, set `MINI_APP_URL` to the HTTPS `/app/` URL, `BOT_TOKEN` to the same separate test bot’s token, and `DB_PATH` to the same local test database. Then start the polling bot and send it `/start` in a private chat. Tap **Open Lanbeb** and verify the profile matches the account shown in the chat bot. Close and reopen the app and verify it still resolves to that account. [Telegram Mini App launch options](https://core.telegram.org/bots/webapps#implementing-mini-apps)

```bash
node --env-file /path/to/lanbeb-test.env --import tsx src/index.ts
```

For Worker parity, use the local-only configuration and an isolated persistence path. Set `BOT_TOKEN` and `MINI_APP_SESSION_SECRET` in the private test environment file. The Worker exposes `/app/`, `/api/session`, `/api/me`, and the existing health and webhook behavior.

```bash
npx wrangler d1 migrations apply lanbeb-mini-app-local --local --config dev/mini-app/wrangler.toml --env-file /path/to/lanbeb-test.env --persist-to /tmp/lanbeb-mini-app-d1
npx wrangler dev --local --config dev/mini-app/wrangler.toml --env-file /path/to/lanbeb-test.env --persist-to /tmp/lanbeb-mini-app-d1
```

The sign-in tests cover launch validation, session expiration, account reuse, and chat and Worker routing.

```bash
node --import tsx --test tests/mini-app-phase-2.test.ts
```

## Stack

TypeScript (strict) · grammY (`cloudflare-mod` webhooks + long-polling) · Cloudflare D1 / better-sqlite3 · Wrangler · tsx
