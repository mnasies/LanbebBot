# Mini App Telegram staging and cutover

Use the migration branch for the test. The production Worker and D1 database stay outside staging. Use a separate Telegram bot, synthetic challenge data, and a new local D1 state directory.

## Start the staging Worker

1. From the repo root, build the browser assets and create an isolated D1 state directory.

   ```bash
   node --import tsx scripts/build-mini-app.ts
   export LANBEB_STAGING_STATE=$(mktemp -d)
   export LANBEB_STAGING_ENV="$LANBEB_STAGING_STATE/staging.env"
   umask 077
   touch "$LANBEB_STAGING_ENV"
   ```

2. In the private env file, set `BOT_TOKEN` to the separate staging bot token. Set `WEBHOOK_SECRET` to a random value using letters, digits, `_` or `-`, and `MINI_APP_SESSION_SECRET` to a different random value. Both can be generated with `openssl rand -hex 32`. Apply the local schema and start the Worker.

   ```bash
   npx --yes wrangler@4.170.0 d1 migrations apply lanbeb-mini-app-local --local \
     --config dev/mini-app/wrangler.toml --persist-to "$LANBEB_STAGING_STATE/d1" \
     --env-file "$LANBEB_STAGING_ENV"
   npx --yes wrangler@4.170.0 dev --local --config dev/mini-app/wrangler.toml \
     --persist-to "$LANBEB_STAGING_STATE/d1" --env-file "$LANBEB_STAGING_ENV" \
     --ip 127.0.0.1 --port 8787
   ```

3. In a second terminal, run `npx --yes wrangler@4.170.0 tunnel quick-start http://127.0.0.1:8787`. Keep the tunnel running. Add `MINI_APP_URL=https://<staging-host>/app/` to the private env file using the printed hostname. Restart the same Worker command and confirm the public `/health` responds. Opening `/app/` directly should show the Telegram sign-in instructions. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)

4. Verify the token belongs to the staging bot, then register the staging webhook. The script requires the expected bot username and reads the token from the private env file.

   ```bash
   node --env-file "$LANBEB_STAGING_ENV" --input-type=module - staging_bot_username <<'JS'
   const expectedUsername = process.argv[2];
   const { BOT_TOKEN, WEBHOOK_SECRET, MINI_APP_URL } = process.env;
   if (!BOT_TOKEN || !WEBHOOK_SECRET || !MINI_APP_URL || !expectedUsername) {
     throw new Error('Set the staging env file and staging bot username.');
   }
   const app = new URL(MINI_APP_URL);
   if (app.protocol !== 'https:' || app.pathname !== '/app/') throw new Error('Expected an HTTPS /app/ URL.');
   const webhook = new URL('/telegram', app).href;
   async function telegram(method, body) {
     try {
       const response = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify(body ?? {}),
       });
       const data = await response.json();
       if (response.ok && data.ok) return data.result;
     } catch {
       // Keep the token-bearing URL out of error output.
     }
     throw new Error(`Telegram ${method} failed.`);
   }
   const bot = await telegram('getMe');
   if (bot.username !== expectedUsername) throw new Error('The token belongs to a different bot.');
   await telegram('setWebhook', { url: webhook, secret_token: WEBHOOK_SECRET });
   const info = await telegram('getWebhookInfo');
   if (info.url !== webhook) throw new Error('Telegram returned a different webhook URL.');
   console.log(`@${bot.username} staging webhook is ${info.url}`);
   JS
   ```

   Run `/start` in private chat on a physical phone and open **Open Lanbeb**. The local Worker keeps its staging D1 records across restarts. [Telegram Mini Apps](https://core.telegram.org/bots/webapps#inline-keyboard-button-mini-apps) · [Telegram Bot API webhooks](https://core.telegram.org/bots/api#setwebhook)

## Walk the mobile parity checklist

Use an owner, a reader and an applicant account. Record the tested commit, Telegram clients and devices, challenge names, results, and any mismatches.

| Workflow | Check on staging |
| --- | --- |
| Start and reopen | Run `/start` and check the chat menu. Open Lanbeb from the private-chat button, check the signed-in name, close, and reopen. Verify the account and existing challenge list match. |
| Create and discover | Create a private challenge with a positive ETB penalty, EAT start date, grace period and minimum-book and minimum-page rules. Verify the settings and owner membership in chat. Create a public challenge in chat and find it in the app. Check public pagination with six or more fixtures and use Back from a detail to return to the same page. |
| Invites and membership | Use an invite generated in chat before the test and open the same challenge in the app. Verify an invalid invite shows an error and an unrelated account cannot browse a private challenge. Generate a link in the app, request to join in chat, and approve in the app. Submit another request from the app and reject it from chat. Verify the owner and applicant each get the expected messages. Check that pending and approved roles match in both places. |
| Book setup and logs | Set up multiple books, including one with an author, and confirm the rules give useful feedback. Save a log with a note in chat, edit it in the app, and check the edited pages and aggregate against the same date in chat. Create another log in the app and reopen it in chat. Try a future date and a repeated save. |
| Progress and balances | Compare today’s EAT target, individual book progress, recent entries and notes. Check that pending and unrelated users cannot view member data. Compare overall and per-challenge ETB totals, who owes whom, and the evaluated missed days. |
| Navigation and recovery | Use Back from book or member details. Check the loading state and retry from the same tab after a failed fetch. Open an old chat callback and confirm chat still responds. |

### Switch back to chat and resume

1. Leave one app-created join request pending and save a log in the app. Record the challenge, reader, book, EAT date, pages, and request state.
2. Restart the staging Worker with `--var MINI_APP_ENABLED:false` added to the same command. Keep the tunnel and D1 state directory. Verify `/health`, the registered webhook, and a fresh `/start` with chat controls. An earlier launch button should open an unavailable page. Verify the owner can open the pending request and the app-created log in chat.
3. Restart the staging Worker with the original command to re-enable the app. Reopen from `/start` and check the same request and log with the same values. Compare the app and chat views before marking the checkpoint complete.

## Production preflight after mobile sign-off

- Get explicit approval before merging to `main`. Confirm rollout timing separately before changing the live Worker or bot configuration.
- Record the current Worker deployment version, production bot username, `getWebhookInfo` URL and status, HTTPS host, and the ID bound to `DB`. Verify that the Worker name, webhook route and D1 binding in the deployment configuration match these values. Keep configuration and credentials in the operator environment. [Worker deployments](https://developers.cloudflare.com/workers/wrangler/commands/workers/) · [Telegram webhook status](https://core.telegram.org/bots/api#getwebhookinfo)
- Record the D1 Time Travel bookmark and make a protected SQL export. Verify the export can be restored to a fresh isolated D1 database. Record pre-rollout counts for users, challenges, memberships by status, commitments, reading logs, and invites, plus the identities of any test records agreed for the live check. [D1 Time Travel and backups](https://developers.cloudflare.com/d1/reference/time-travel/) · [D1 import and export](https://developers.cloudflare.com/d1/best-practices/import-export-data/)
- Build the browser assets and run `npx --yes wrangler@4.170.0 deploy --dry-run` with the confirmed production configuration. Check for both `ASSETS` and `DB`. Apply the confirmed revision’s migrations to the approved D1 binding before deploying the Worker. The production configuration keeps the Mini App and new scheduled rules off until explicitly enabled.
- For an approved pilot, configure `MINI_APP_SESSION_SECRET` and `MINI_APP_URL` for the live Worker. Deploy the approved revision with `--keep-vars --var MINI_APP_ENABLED:true` and the existing D1 binding. Verify `/health`, webhook delivery, app sign-in, and old chat commands and invite links. Ask the current group to open Lanbeb from `/start`. Compare post-pilot counts and sample records with the baseline, accounting for new writes and updates during the trial. Review the pilot results before making the app the primary entry point.
- To roll back the entry point, redeploy the same revision and binding with `--keep-vars --var MINI_APP_ENABLED:false`. Verify chat operations, including the app-created records, and the webhook again. If a data problem requires recovery, first capture the current state, identify writes since the recovery point, and agree how to preserve them before restoring production.
