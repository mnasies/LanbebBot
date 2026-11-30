# Lanbeb Bot

Telegram bot for reading challenges. Members join challenges, commit to daily reading targets, log their progress, and track penalty balances for missed days. Currency: birr.

## Prerequisites

- Node.js 20+
- A Telegram bot token from [@BotFather](https://t.me/BotFather)

## Setup

```bash
git clone git@github.com:mnasie/LanbebBot.git
cd LanbebBot
npm install
cp .env.example .env
# Edit .env and add your BOT_TOKEN
```

## Run

```bash
npm start
```

The bot uses long-polling — no webhook or public URL needed.

## Stack

TypeScript · grammY · better-sqlite3 · dotenv · tsx
