# Lanbeb Bot

Telegram bot for reading challenges. Members create or join challenges, commit to daily reading targets, log daily pages with optional notes, inspect other members' progress, and track net penalty balances in Ethiopian Birr (ETB).

## Prerequisites

- Node.js 20+
- A Telegram bot token from [@BotFather](https://t.me/BotFather)

## Setup

```bash
git clone git@github.com:mnasie/LanbebBot.git
cd LanbebBot
npm install
cp .env.example .env
# Edit .env and set BOT_TOKEN=<your-bot-token>
```

## Run Locally

```bash
npm start
```

The bot uses long-polling — no webhook or public URL is required.

## Database Backup

Lanbeb uses SQLite in WAL mode (`lanbeb.db` by default). Run the WAL-safe online backup script (safe even while the bot is running):

```bash
npm run backup
# Backups are written to backups/lanbeb-<timestamp>.db
# Or specify a custom destination:
npm run backup -- /path/to/lanbeb-backup.db
```

Alternatively, using the `sqlite3` CLI:

```bash
sqlite3 lanbeb.db ".backup 'lanbeb-backup.db'"
```

To restore, stop the bot and copy the backup file back over `lanbeb.db` (removing any stale `lanbeb.db-wal` / `lanbeb.db-shm` files).

## Deployment

### Option 1: systemd (Recommended on Linux VPS)

Create `/etc/systemd/system/lanbeb-bot.service`:

```ini
[Unit]
Description=Lanbeb Telegram Bot
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=mnasie
WorkingDirectory=/home/mnasie/coding/js/lanbeb
ExecStart=/usr/bin/env npm start
Restart=always
RestartSec=5
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

Enable and start:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now lanbeb-bot
sudo journalctl -u lanbeb-bot -f
```

### Option 2: pm2

```bash
npm install -g pm2
pm2 start npm --name lanbeb-bot -- start
pm2 save
pm2 startup
```

### Option 3: screen

```bash
screen -S lanbeb-bot
npm start
# Detach with Ctrl+A then D; reattach with: screen -r lanbeb-bot
```

## Stack

TypeScript (strict) · grammY · better-sqlite3 · dotenv · tsx
