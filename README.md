![A candle lights the pages of an open book](docs/images/lanbeb-header.png)

# Lanbeb

Build a reading habit with friends. Lanbeb is a Telegram bot and Mini App for tracking books, setting daily page goals, and running reading challenges together.

**[Open Lanbeb in Telegram](https://t.me/LanbebBot)** · Send `/start` and tap **Open Lanbeb**.

## What you can do

- **Read on your own.** Track your place in each book, log pages and private notes, and browse your reading history.
- **Read with friends.** Create a challenge or join by invite. Set daily page goals and optionally add an ETB penalty for missed days.
- **See your progress.** Explore your reading calendar, weekly and cumulative page counts, and streaks. Challenge dashboards show how the group is doing.
- **Get a reading reminder.** Choose a local hour in Settings. Telegram reminders let you log pages in chat or open the right book in the Mini App. Shared challenge dates use East Africa Time.
- **Choose what you share.** Books are private by default. Challenge members can see books shared in their challenge, and personal notes stay private.

## Run locally

Lanbeb uses TypeScript and [grammY](https://grammy.dev/). The local bot runs on SQLite. The hosted bot runs on Cloudflare Workers with D1.

Use Node.js 22.12+ and a Telegram bot token from [BotFather](https://t.me/BotFather).

```sh
npm ci
cp .env.example .env
```

Set `BOT_TOKEN` in `.env`, then run `npm start` and send `/start` to your bot. See the [setup guide](.agents/README.md#mini-app-local-testing) for Mini App development and the [deployment guide](.agents/MINI_APP_CUTOVER.md) for Workers, D1, and Telegram webhook configuration.

## Verify changes

```sh
npm run typecheck
node --import tsx scripts/build-mini-app.ts
node --import tsx --test tests/*.test.ts
```

Set `LANBEB_TEST_D1=1` to include the local D1 integration tests.

## License

The source is publicly visible. The repository does not currently include an open-source license.
