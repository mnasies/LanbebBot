# Mini App migration plan

Move the existing Lanbeb bot workflows into a Telegram Mini App for the current group. The bot and Mini App share the same database within each environment. Each phase has a test gate. Run it with isolated test data and record the outcome before starting the next phase.

This is Stage 1 of the [public release plan](PUBLIC_RELEASE_PLAN.md#stage-1--migrate-the-existing-bot-to-the-mini-app). The migration covers feature parity. Personal dashboards across challenges, charts, book continuation, lifecycle controls, new notifications, penalty-free mode, and revised balance rules belong to later stages.

## Current workflows to migrate

| Existing workflow | Mini App equivalent and behavior to preserve |
| --- | --- |
| Start and main menu | Open from Telegram, recognize the existing account by Telegram ID, and show **My Challenges**, **Create Challenge**, **Browse Challenges**, **Log Reading**, and **My Balances**. First-time users get the same registration behavior. |
| Create and view challenges | Keep the current fields and validation for name, positive integer ETB penalty, EAT start date, grace, visibility, and optional minimum-books and minimum-pages rules. Create the owner’s approved membership. Show the same challenge details and the same owned, approved, and pending challenges in **My Challenges**. |
| Browse and invite | Keep the existing public, active challenge list, ordering, and five-item pagination. Owners can generate the same kind of invite link. Existing links continue to open through the bot and can open the matching preview in the app. Honor expiry and usage limits already stored on a link. |
| Commitments and approvals | Keep title, optional author, total pages, and pages per day. Readers can submit multiple books with a request and see validation feedback. Owners can review pending requests, approve or reject them, and get the same Telegram messages on requests and decisions. An approved member with no commitments can set them up once. |
| Create or edit a reading log | Choose an eligible challenge, book, and EAT date. Keep the date shortcuts and manual date entry, page limits, optional note, and confirmation. Saving an existing book/date pair replaces its daily total. Preserve the current behavior of passing an empty note as null. Show the saved pages and aggregate pages versus the daily target. |
| View members and progress | Show approved members, their commitments and book completion, today’s totals, and the existing recent log view, including notes already visible to that audience. Match the bot’s coverage for the reader’s own progress. |
| View balances | Show the same overall and per-challenge ETB totals, per-person amounts, and evaluated missed-day count. Use the existing cutoff, eligibility, and sign conventions so the same data yields the same result in both surfaces. |

Sources for the inventory are the [registered bot handlers](../src/bot/index.ts#L43), [keyboards](../src/bot/keyboards.ts), [formatters](../src/bot/format.ts), and [current challenge and reading state](../src/bot/session.ts).

## Technical approach

### Hosting and data

- Cloudflare Workers and D1 serve the current group. Keep production on its existing D1 binding. Use local SQLite for development and an isolated local D1 binding with synthetic data to verify Cloudflare compatibility. Keep the live Worker, webhook, bot menu, and D1 records outside development testing.
- Use a small TypeScript browser client with regular HTML forms and CSS, plus a separate browser build configuration. Keep application code under `src/core/`, Telegram handlers under `src/bot/`, and put HTTP and browser code in separate folders. The client uses typed request and response shapes and never imports database code. The API is same-origin with the assets and uses the existing database client.
- On Workers, reserve `/app/` for the Mini App, `/api/` for JSON, and preserve the current webhook URL and `/health`. Configure Worker and asset routing so missing API paths return an API error and webhook calls reach grammY. Use the current entry point and provider documentation to test the routing on staging. [Worker entry point](../src/worker.ts) · [Worker static asset routing](https://developers.cloudflare.com/workers/static-assets/binding/)
- Keep the existing schema, IDs, invite tokens, and persisted chat sessions. The Mini App holds its form state separately from the bot’s Telegram session. Use one synthetic fixture for automated tests. Any Telegram integration test uses a separate test bot and an isolated database with local or synthetic data. [D1 schema](../migrations/0001_init.sql) · [SQLite schema](../src/core/db-sqlite.ts) · [Bot sessions](../src/bot/session.ts)

### Identity, access, and writes

- Exchange signed Telegram Mini App launch data for a short-lived application session. Validate the signature and freshness on the server before resolving the Telegram ID to the existing Lanbeb account. Keep the session in memory in the client and send it on API requests. Use a server-only signing secret and require a relaunch on expiry. Never trust identity from raw request fields. [Telegram server-side launch validation](https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app)
- Check authorization on every API operation. Match the intended UI access rules for public discovery, valid private invites, owner-only actions, and approved-member-only progress and balances. Verify a book or member belongs to the specified challenge. For private join requests, validate the invite again at submission. Access checks for the new API are part of the migration. Broader changes to old bot behavior belong to the release backlog.
- Use thin HTTP handlers with consistent validation, error codes, and response shapes. Return structured invalid-field, access, and conflict errors the app can display. Introduce shared validation where limits currently exist only in Telegram prompts. Keep `src/core/` independent of Telegram, and reuse services and models as the source of truth. Share the current join and decision senders between the two entry points so a successful app action sends the same message as its chat equivalent.
- Use explicit form submission, disable duplicate clicks while a request is pending, and refresh the relevant view when a save has an uncertain result. Keep the existing unique key and upsert for logs. Make membership review conditional on the request still being pending so simultaneous bot and app actions can only send one decision. Group coupled writes when an introduced API operation needs all-or-nothing behavior. Reuse `DbClient.batch` for SQLite and D1. [Log key and upsert](../src/core/models/reading-log.ts#L66) · [Database abstraction](../src/core/db.ts) · [D1 batch transactions](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch)

### Proposed API surface

Resource paths below are relative to `/api`. Path IDs select resources. The verified session determines the actor.

| Phase | Operations |
| --- | --- |
| 2 | `POST /session` exchanges Telegram launch data. `GET /me` verifies the resulting account. |
| 3 | `GET /me/challenges`, `GET /challenges?page=…`, and `GET /challenges/:id` cover listings and role-appropriate detail views. `POST /invites/preview` resolves an existing invite token to the permitted preview. |
| 4 | `POST /challenges`, `POST /challenges/:id/invites`, `POST /challenges/:id/join-requests`, `GET /challenges/:id/join-requests`, `POST /challenges/:id/join-requests/:id/decision`, and `POST /challenges/:id/commitments` cover existing writes, the owner’s queue, and first-time book setup. |
| 5 | `GET /me/loggable-challenges` and `GET /challenges/:id/my-commitments` load the logging choices. `GET` and `PUT /challenges/:id/logs/:commitmentId/:date` read and save the authenticated member’s daily entry. `GET /challenges/:id/members` and `GET /challenges/:id/members/:membershipId` cover progress. `GET /me/balances` and `GET /challenges/:id/balance` cover balances. |

## Phase 1 — Record the current behavior

1. Record the user-confirmed production runtime as Workers with D1, and the checkout baseline as the original bot revision. Use the README’s SQLite backup path to restore a local test copy and compare table contents. Verify the live webhook, deployment version, and production recovery separately before an authorized cutover. [Deployment and backup instructions](README.md)
2. Build a test fixture with an owner, an approved member, a pending applicant, and an unrelated user. Seed public and private challenges, rules, a valid invite, expired and exhausted invites, zero-page and nonzero logs, and balances with amounts in both directions. Include an ended challenge and examples with multiple books. Use synthetic names and notes.
3. Capture the current supported bot flows with a mocked Telegram API. Record fixture results as structured values for later comparisons, including row identity and page totals. Fix the time for date and balance comparisons. Capture the same baseline before and after midnight EAT and with positive grace so existing semantics are visible.

**End-of-phase tests**

- Run `npm run typecheck`. Run the bot against the synthetic SQLite fixture and confirm it can start, create, invite, request, approve, log, edit, show progress, and display balances. Capture the same domain assertions on local D1.
- Restore a copy of the local SQLite database and compare table contents, including challenge rules, reading logs, and invites. Confirm the production source of truth is recorded and the baseline contains expected results for later gates.

## Phase 2 — Launch and authenticate the app in staging

1. Add the browser build and a Telegram menu or welcome button to open the app. Keep the chat menu and commands available. Implement the session exchange and a minimal signed-in screen that displays the current account. Use a separate test bot and an HTTPS URL that serves the local test app or isolated staging. [Telegram Mini App launch methods](https://core.telegram.org/bots/webapps#implementing-mini-apps)
2. Add explicit routing for assets, API, health, and bot updates. Keep credentials on the server and omit launch data, session tokens, and invite tokens from logs. Provide a clear error screen when opened without a valid Telegram session.

**End-of-phase tests**

- Run type checking and build the browser assets. Open the app on a mobile Telegram client and confirm it resolves to the account the staging chat bot recognizes. Confirm a new user gets one account row and reopening preserves its ID.
- Confirm invalid, missing, or expired authentication is rejected. Confirm a request without an authenticated app session cannot read app data. Verify the chat `/start` flow and `/health` still work, and that missing API routes return JSON errors.

## Phase 3 — Migrate browsing and challenge views

1. Build **My Challenges**, public browsing, challenge detail, and invite preview. Use the same list ordering, filters, pagination, detail fields, and role-dependent actions as chat. Render data from the existing services through the API.
2. Add an **Open in Lanbeb** action to the existing invite preview. Keep the `/start invite_…` link format, token lookup, and chat fallback. Pass the invite context into the app and validate it server-side. Keep owner and member actions visibly tied to the viewer’s current membership.

**End-of-phase tests**

- Compare the bot and app results for an owner, an approved member, a pending applicant, and an unrelated viewer. Verify the same public pages and own challenge list. Confirm a valid pre-existing invite opens the right preview and that invalid, expired, and exhausted links give the expected state.
- Confirm an unrelated viewer can see only a permitted private invite preview and a pending applicant sees their own applicable challenge detail. Complete the same invite flow in chat while the app is available.

## Phase 4 — Migrate challenge creation, book setup, and joining

1. Implement forms for creation, initial commitments, and join requests using the existing inputs and rules. Keep optional author, add-books and remove-last-book behavior for drafts, and rule validation feedback. Use the challenge services for owner membership creation and rule persistence.
2. Implement owner invite generation and the pending request list with approve and reject actions. Share the existing Telegram request and decision messages across entry points. Corrections to dates, lifecycle states, penalties, or commitments beyond existing behavior are later release work.

**End-of-phase tests**

- Create equivalent challenges in separate fixture copies through chat and the app. Compare the resulting challenge settings, approved owner membership, and rules. Exercise validation failures and confirm they leave no partial records.
- Generate an invite in the app, submit a request in chat, and approve it in the app. Then submit a request through the app and reject it in chat. Confirm the same membership rows and commitments are visible from both surfaces and each successful transition sends its existing message.
- Test double submission, first-time book setup, a second setup attempt, and simultaneous decisions from bot and app. Confirm one pending request per user and challenge, one winning decision, and one matching notification.

## Phase 5 — Migrate logging, member progress, and balances

1. Port the existing log flow and its validation. Use the server’s EAT date for choices and preserve the current allowed-range behavior. Have the API load an existing entry before showing an edit and return the saved summary from the existing log service.
2. Show the same member progress and recent logs. Map existing balance service responses to the Mini App, preserving who owes whom and the displayed totals. Keep the browser free of balance calculations.

**End-of-phase tests**

- Record a log with a note in chat, open and edit it in the app, and reopen it in chat. Repeat in the other direction. Verify the same log key, page count, note, and daily total. Cover empty notes, zero pages, multiple books on a date, and rejected future, outside-range, or malformed dates.
- Compare member progress and aggregate and per-challenge balance values against the baseline at a fixed EAT time. Include both sides of the midnight boundary, grace days, single-member and multi-member challenges, and an ended challenge. Verify pending and unrelated users cannot view private progress or balances and that repeating a save leaves one log row.

## Phase 6 — Run the full parity test and switch the entry point

1. Run the automated checks on SQLite and local D1, then walk the complete checklist on a staging Telegram bot from multiple accounts on mobile. Check app reopening, back navigation, loading and errors, existing links, and both directions of bot and app visibility.
2. Rehearse the switch with a local or synthetic backup restored in isolation. Before an authorized production cutover, verify the live webhook, deployment version, D1 binding, and backup and recovery path. Introduce the Mini App entry point to the current group while keeping existing commands and callbacks accessible. Record user and data checks after the switch before making the app the main entry point.
3. Rehearse rollback by removing or disabling the app entry point and continuing in chat. Keep the live database so records already saved from the app remain available. Reserve restoring a backup for a verified data problem, with a plan for preserving writes accepted since that backup.

**End-of-phase tests**

- Execute all workflows in the parity table in Telegram. Pass when each existing flow is reachable in the app, important values equal the baseline on the same fixture, and old bot messages and invites still work.
- Save a log and submit a join request in the app, switch back to the chat entry point, and confirm both records are usable there. Resume the app and confirm they are still present. Verify production routing and data counts against the cutover record, accounting for writes made during the trial.

Migration is complete when the parity checks pass and the current group can switch between the app and chat with the same data. The next public release stage can add features on top of this baseline.
