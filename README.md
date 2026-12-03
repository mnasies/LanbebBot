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

## Stack

TypeScript (strict) · grammY (`cloudflare-mod` webhooks + long-polling) · Cloudflare D1 / better-sqlite3 · Wrangler · tsx
