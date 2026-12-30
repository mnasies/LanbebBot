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

Lanbeb’s source code is available under the [MIT License](LICENSE).

### Reader profiles and Telegram group reports

Build the Mini App with `node --import tsx scripts/build-mini-app.ts`. Apply migrations through
`0010_book_management.sql` before deploying the Worker. The local SQLite entrypoint migrates automatically.
Configure the bot's Main Mini App in BotFather with the HTTPS Mini App URL for direct
`startapp` profile, challenge and logging links. Enable group joining for the bot.
Keep the existing five-minute Worker cron and allow message and my_chat_member updates.
Polling also checks reports when the Mini App URL is configured.

Open **Profile → Edit profile** to set a cover, bio, book visibility and
profile privacy. All profile visitors see achievements and daily page totals. Share links use the permanent Lanbeb reader ID. A private profile only opens
for its owner. Shared challenge records remain available to authorized members.

Open **Manage challenge → Telegram group reports** as the challenge owner. Generate a
ten-minute link, choose a group you administer, then refresh the connection in Lanbeb.
If the bot is already present, use the displayed command in that group. Preview a style,
select a delivery time and timezone, enable delivery and save. Multiple challenges can use
one group. Each challenge has one destination. Changing groups pauses reports until enabled again.

- Summary mode sends totals only. Named modes omit private profiles from individual rows.
- Accountability includes the latest closed day's finalized misses and per-recipient penalties
  where finalized reading days are available. Reading dates and grace periods use EAT.
- The first check at or after the selected local time sends the daily report. Enabling after
  that time can send today's report immediately. Paused, archived and ended challenges do not send.
- Anyone in the connected group can use `/report` for enabled challenges once per minute.
  Manual reports do not replace scheduled delivery. Disable reports or disconnect in the same settings.

For a staging check, connect a test group, preview each mode, verify the name and logging
links in Telegram, then verify a scheduled delivery and pause the schedule.

### Managing library books

Archive hides a book from the shelf, public profile and personal reminders. Restore it from
**Library → Archived**. Challenge commitments continue while archived.

Deletion removes the library copy and private entries permanently. Review linked challenges
before confirming. Pending applications containing the book are withdrawn. Approved members
keep shared logs and balances, with the book's targets ending after the current EAT day.
If it was the last book, use **Set up your books** in the challenge the next day.
