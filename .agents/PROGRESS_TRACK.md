# Progress Track — Lanbeb Bot

## Stage 1 — Setup + Docs ✅

- [x] 1.1 Create `.agents/` docs
- [x] 1.2 `package.json`, deps, `tsconfig.json`
- [x] 1.3 Source directory structure with stub files
- [x] 1.4 `.gitignore`, `.env.example`
- [x] 1.5 `README.md`
- [x] 1.6 Git init, commit, create repo, push
- [x] 1.7 Mark Stage 1 complete

## Stage 2 — Bot Boots, DB Init, /start, User Registration ✅

- [x] 2.1 `config.ts`
- [x] 2.2 `core/db.ts`
- [x] 2.3 `core/models/user.ts`
- [x] 2.4 `bot/index.ts`
- [x] 2.5 `bot/handlers/start.ts`
- [x] 2.6 Commit and push

## Stage 3 — Create Challenge, Rules, Invite Link ✅

- [x] 3.1 `bot/session.ts`
- [x] 3.2 `core/services/challenge.ts`
- [x] 3.3 `bot/handlers/challenge.ts`
- [x] 3.4 Invite link generation
- [x] 3.5 Handle `/start invite_TOKEN`
- [x] 3.6 Commit and push

## Stage 4 — Browse Challenges, Join Flow, Commitment Validation ✅

- [x] 4.1 `core/models/challenge.ts`
- [x] 4.2 Browse public challenges
- [x] 4.3 Join request flow
- [x] 4.4 Owner approval
- [x] 4.5 `core/services/commitment.ts`
- [x] 4.6 Commit and push

## Stage 5 — Logging Flow ✅

- [x] 5.1 `core/models/reading-log.ts`
- [x] 5.2 Log reading flow
- [x] 5.3 View others' reading
- [x] 5.4 Commit and push

## Stage 6 — Balances ✅

- [x] 6.1 `core/date.ts`
- [x] 6.2 `core/services/balance.ts`
- [x] 6.3 `bot/handlers/balance.ts`
- [x] 6.4 Hand-checkable test scenarios
- [x] 6.5 Edit-and-recalculate test
- [x] 6.6 Commit and push

## Stage 7 — Hardening ✅

- [x] 7.1 Input validation
- [x] 7.2 Error handling
- [x] 7.3 Edge cases
- [x] 7.4 DB backup
- [x] 7.5 Deploy notes
- [x] 7.6 Final doc review
- [x] 7.7 Commit and push

## Stage 8 — Cloudflare Workers + D1 Migration ✅

- [x] 8.1 `migrations/0001_init.sql` & `.agents/` plan updates
- [x] 8.2 Async `DbClient` (`core/db.ts`) & SQLite adapter (`core/db-sqlite.ts`)
- [x] 8.3 Async `core/models/*` & `core/services/*` (Web Crypto + `db.batch`)
- [x] 8.4 D1 session adapter & async bot handlers
- [x] 8.5 `src/worker.ts`, `wrangler.toml`, & deploy/backup docs
- [x] 8.6 Full verification (typecheck, SQLite e2e, Worker + D1 mock)
- [x] 8.7 Commit and push

## Mini App migration — Phase 1

- [x] Create the migration branch and move project Markdown into `.agents/`.
- [x] Verify a local SQLite backup and restore against the current checkout’s database.
- [x] Capture the synthetic bot and database baseline on SQLite and local D1.
- [x] Run type checks for the app and baseline test.
- [x] Confirm the live group uses Cloudflare Workers and D1. Use the local SQLite copy and isolated D1 fixtures for implementation tests.
- [x] Review the verified Phase 1 baseline before starting Phase 2. Approved by the user.

### Phase 1 baseline and restore results

- `npm run typecheck` and strict TypeScript checking of the baseline test passed.
- `LANBEB_TEST_D1=1 node --import tsx --test tests/mini-app-baseline.test.ts` runs the mocked Telegram workflow against in-memory SQLite and an isolated local D1 binding. The combined run passed both backends and the SQLite restore check. D1 uses the project’s Wrangler toolchain in local mode. The optional `LANBEB_TEST_SQLITE_SOURCE` and `LANBEB_TEST_SQLITE_RESTORE` paths enable the restore check.
- The fixture covers challenge creation and rules, invites, approval and rejection, first-time book setup, public pagination, zero and edited logs, member progress, and balance direction. The fixed-time assertions capture the existing EAT midnight and grace behavior for comparison during migration.
- Restored a snapshot of the checkout’s `lanbeb.db` in a private temporary directory. The restored database passed SQLite integrity checking, and all table contents matched the source. This verifies the local SQLite file only.
- The user confirmed Cloudflare D1 holds the live group’s data. The checkout baseline is `fab688c`. Phase 1 verification uses the restored local SQLite file and a separate synthetic local D1 binding. Live webhook, deployed revision, and production recovery verification belong to Phase 6 before any production cutover.


## Mini App migration — Phase 2

- [x] Build the Mini App shell, add a private-chat launch button, and authenticate Telegram users through the existing account records.
- [x] Verify routing, sign-in, and the bot baseline against local SQLite and local D1.
- [ ] Verify the launch on a physical mobile Telegram client with a separate test bot and HTTPS test URL.


### Phase 2 verification

- Type checking, the browser build, and all four Phase 2 automated tests passed. The Phase 1 Telegram workflow and balance tests still pass on SQLite and local D1.
- Exercised the built UI in mobile-size Chromium against both the Node/SQLite server and the local Worker/D1 server with a mocked Telegram bridge. The app displayed the authenticated profile on both runtimes. Opening the app directly in Chromium displayed the Telegram entry instructions.
- Testing used only local fixtures. The remaining gate is opening the HTTPS Mini App from a separate test bot on a physical mobile Telegram client and confirming the account can reopen successfully.


## Mini App migration — Phase 3

- [x] Port My Challenges, public discovery, pagination, and role-aware challenge details. The user approved starting this phase while the Phase 2 mobile check remains open.
- [x] Verify the legacy invite handoff and record the Phase 3 gate results.


### Phase 3 verification

- Type checking, the browser build, and the Phase 2 and Phase 3 automated tests passed. The original bot workflow and balance checks still pass on SQLite and local D1.
- The bot and app list the same challenges for owners, approved members, pending applicants, and unrelated viewers. The fixture checks five-item public pagination, access to private details, and valid, missing, expired, and exhausted invites. Viewing an invite does not consume a use.
- Exercised the API and mobile-size Chromium against both local runtimes. Verified switching between My Challenges and Browse, opening a detail and returning to the same page, opening an invite, returning to the bot, and the expired-link state. The original Telegram invite still opens the chat join flow.
- Built and verified an offline preview from the current browser code and sample API responses. The Phase 2 launch check on a physical mobile Telegram client remains open. Phase 4 begins after review.


## Mini App migration — Phase 4

- [x] Migrate challenge creation, book setup, joining, invite generation, and request decisions through shared chat and Mini App services.
- [x] Wire and verify the Mini App forms and owner queue.


### Phase 4 verification

- The Mini App now supports Create Challenge, initial book setup, invite generation, join requests, and owner approvals and rejections. Challenge settings, rules, and the existing chat notifications use the same services from both interfaces.
- Type checking, the browser build, and the migration suite passed with 11 tests and one optional SQLite restore test skipped. Phase 4 chat/app parity, rollback, duplicate submissions, capped invite races, one-time book setup, and simultaneous review passed on both SQLite and local D1.
- Verified the built app in Chromium on isolated SQLite with a mocked Telegram bridge. The browser flow covered challenge creation, rule validation feedback, adding and removing draft books, invites, joining as a second reader, and owner approval. The offline Phase 4 preview includes a working sample Create Challenge form and saves example changes in memory.
- The physical mobile Telegram launch check from Phase 2 remains open. Phase 5 begins after review.


## Mini App migration — Phase 5

- [x] Share reading-log access, date validation, and upsert behavior.
- [x] Expose reading options, existing entries, and log saves through the Mini App API.
- [x] Expose approved-member progress and recent logs.
- [x] Expose per-challenge and aggregate balances from the shared calculation.
- [x] Build the Mini App logging and confirmation flow.
- [x] Build member progress and recent reading views.
- [x] Build the personal and challenge balance views.
- [x] Run chat and Mini App reading-log parity tests.
- [x] Run member progress, access, and balance parity tests.
- [x] Verify the migration suite and offline browser preview.


### Phase 5 verification

- The Mini App now supports logging and editing reading, viewing member book progress and recent logs, and viewing personal and per-challenge balances. The bot and Mini App share the reading entries and use the same balance calculations.
- TypeScript and the browser build passed. The migration suite passed 15 checks on SQLite and local D1. The optional SQLite restore check was skipped because no source and restored backup paths were supplied.
- Phase 5 checks covered chat-to-app and app-to-chat log updates, blank notes, zero-page entries under the existing rules, multiple books per day, duplicate saves, invalid dates, and progress and balance parity across EAT midnight and grace periods. They also covered single-member and ended challenges and denied pending and unrelated users access to private challenge data.
- Mobile-size Chromium passed log entry, confirmation, reopening, member progress, and personal and per-challenge balances against isolated SQLite with a mocked Telegram bridge. The offline preview also passed with sample data. The physical mobile Telegram launch check from Phase 2 remains open. Phase 6 begins after review.



## Mini App migration — Phase 6

- [x] Package the Worker assets and gate the app with a reversible entry point.
- [x] Rehearse app-to-chat rollback on isolated restored data and run the full automated parity suite.
- [x] Prepare the mobile Telegram staging checklist and production cutover procedure.
- [ ] Walk the staging checklist with real mobile Telegram accounts on a separate test bot.
- [ ] Obtain approval to merge, then verify production preflight before any separately authorized rollout.


### Phase 6 local verification

- Type checking, the browser build, and the Worker deployment dry run passed. All 17 migration tests passed across SQLite and local D1, including the SQLite restore check. The backup test used the repository backup command and compared every table of the restored synthetic database with the source.
- The restored SQLite rehearsal saved a log and a join request from the app, found both in chat during rollback, then checked their original row IDs and values when the app resumed. A separate local Wrangler rehearsal verified asset, health, API, and webhook routing during disable and re-enable, and confirmed the same D1 account and log were available after restart.
- Mobile-size Chromium with a mocked Telegram bridge passed back navigation, loading, handling a late response, retry after an API error, and reopening with the same account and log. It also exercised challenge creation, invites, joining, owner approval, logging, member progress, and balances.
- Physical mobile verification using a separate staging bot is pending, including the Phase 2 launch check. The production Worker, webhook and D1 database have not been changed.



## Mini App visual refresh

- [x] Follow Telegram light and dark mode and respond to theme changes.
- [x] Apply the visual refresh to the existing Mini App screens. Verified 320px and 390px Chromium layouts, theme switching, and the existing flows with isolated data. The staging bot serves the rebuilt CSS and client. Physical Telegram review is pending.



## Basic Mini App features — Phase 0

- [x] Build a clickable sample for Today-first, Challenges-first, and Library-first navigation.
- [x] Verify first visit, invite, single and multiple challenges, pending approval, and goal met in phone-width Chromium.
- [x] Verify quick logging and editing, private sample notes, continuing at page 81, Library history, and the sample owner controls.
- [x] User approved Today first, book completion on Today, and personal-only reading.
- [x] User approved archive and restore for all challenges and approved-member access to challenge notes. Personal entries stay private.
- [x] Verify separate personal and challenge logs update one book position while only challenge logs update group credit.
- [x] User approved proceeding to Phase 1.

Use the [prototype](../dev/mini-app/basic-features.html) with sample data. The feature branch starts from the migration UI revisions. The prototype has no database or Telegram integration.


## Basic Mini App features — Phase 1

- [x] Open on Today and show completion for committed books alongside the daily challenge goal.
- [x] Open a specific book’s editor from Today and save in one step. Show the saved total and the pages remaining for the date.
- [x] Keep existing notes on page-only edits and retain the draft while confirming a lost save response. Retrying uses the existing entry.
- [x] Verify the SQLite suite, focused local D1 tests, and the phone-width Chromium workflow including reopening.
- [x] Verified the staging Worker serves the Phase 1 assets and responds to the webhook.
- [x] User approved proceeding to Phase 2.

The Today screen derives position from each book commitment’s reading entries. Personal books and the Library follow in later phases. Browse, historical logging, and balances are available from Challenges.


## Basic Mini App features — Phase 2

- [x] Default creation to no penalty and migrate positive penalties and existing challenge relationships in place.
- [x] Add owner editing, separate enrollment controls, dated activity transitions, and archive and restore. Pending applications can be reviewed while the challenge is active, even when enrollment is closed.
- [x] Keep date changes locked after group activity. Gate pause, resume and early end on ETB challenges until balances can account for those changes. Keep prior amounts and history accessible after archiving.
- [x] Verify the SQLite and focused local D1 suites, concurrent requests and log writes, and the mobile-width Chromium owner workflow.
- [x] Apply the migration and verify the running Mini App on the isolated staging Worker.
- [x] User approved proceeding to Phase 3.


## Basic Mini App features — Phase 3

- [x] Give legacy commitments separate library identities and preserve their prior logs.
- [x] Add private Library books and dated logs, and continue a library book when joining or setting up a challenge.
- [x] Share the book position across personal and challenge entries. Credit one selected challenge per challenge entry and keep personal notes private.
- [x] Cap final-day targets and schedule book switches from the next EAT day for penalty-free challenges. Keep prior commitments and logs.
- [x] Preserve existing ETB target and credit rules until balance handling can support completion and book changes.
- [x] Verify the SQLite and local D1 regressions, migration rehearsal, and the phone-width Chromium workflow.
- [x] Apply the library migration and verify the running test bot build.
- [x] The user approved continuing through the remaining feature phases.
- [ ] Review Library and book continuation on a phone before merging.

## Basic Mini App features — Phase 4

- [x] Add Reading, Completed, and History views with book, challenge, and date filters.
- [x] Include archived reading records, grouped challenge member progress, and declined application status.
- [x] Check history privacy, pagination, archive and restore, and existing challenge progress on SQLite and local D1.
- [x] Check the phone layout in Chromium, then verify the Phase 4 assets, session protection and webhook on the test Worker.
- [ ] Review the full invite and reading workflow on a physical Telegram client before merging.

## Advanced Mini App features — Phase A

- [x] Finalize eligible EAT reading days, calculate dated ETB charges and record owner adjustments.
- [x] Add the Mini App inbox and opted-in reminders. Finalizing a zero-page day creates a notice for each approved member.
- [x] Verify cutoff, overlap, late joins, zero pages, adjustment, retry and notice access on SQLite and local D1. Verify reminder settings in phone-width Chromium.
- [x] Apply migrations 0004 and 0005 to isolated staging, deploy Worker version `2974bb66` with its scheduled trigger, and verify assets, session protection and webhook.

## Advanced Mini App features — Phase B

- [x] Issue limited and expiring invites, revoke issued links and show their status to owners.
- [x] Withdraw applications, leave, remove and rejoin with dated participation periods. Enable ETB lifecycle and switch controls for challenges using finalized days.
- [x] Run SQLite and local D1 checks for membership and invite races, history and ETB carry-over. Exercise the invite controls at phone width.
- [x] Apply migration 0006 and verify staging Worker version `7f9a6b5d`.

## Advanced Mini App features — Phase C

- [x] Rehearse legacy balance carry-in, no backdated notices, and migration/restore on test data.
- [x] Verify signed launch, invites, applications, approvals, a saved position, private history, and archives for both penalty modes on the test Worker with synthetic accounts.
- [x] Document the phone walkthrough, rollout and rollback in [the beta review guide](MINI_APP_BETA_REVIEW.md).
- [x] Run all Mini App regressions on SQLite and local D1. 29 passed. The additional backup integrity check passed separately with an isolated source and restore.
- [x] Redeploy and verify the beta candidate as staging Worker version `a4729d2b`.
- [ ] Complete the physical Telegram trial before production release.

## Mini App visual refresh — Reading design

- [x] Apply the paper and ink themes, book cover treatment, and accessible page progress to Today and Library.
- [x] Apply the same design to challenge details, member books, balances, notices and forms.
- [x] Verify the full Chromium workflow at 320px, 390px and 680px, including light and dark themes, switching themes, and layout overflow.
- [x] Verify the two visual deployments on the test bot, first `efe79802` and then `ea81b9ac`. The final Worker passed asset, session and webhook checks.

## Reading Stats and reminders — Phase 1

- [x] Add private and challenge statistics with a reading calendar, weekly chart, 12, 26 and 52 week windows, and accessible daily totals.
- [x] Verify that private pages stay out of shared charts and positive activity follows the EAT calendar on SQLite and local D1.
- [x] Verify calendar selection, period changes, group totals, and phone layout in Chromium at 320px and 390px.

## Reading Stats and reminders — Phase 2

- [x] Keep reminders open until positive reading is logged or the date expires. Include yesterday during its grace window and give standalone reading a catch-up day.
- [x] Add rotating prompts and open the matching book and date directly from Notifications.
- [x] Verify opt-out, scheduled hour, midnight, paused dates, zero-page saves, and positive corrections on SQLite and local D1.
- [x] Verify that the actual editor opens yesterday and the reminder clears after saving in phone-width Chromium. Recheck both themes and the wider layout.
- [x] Pass all 34 SQLite and local D1 regression checks, including the isolated backup restore.
- [x] Deploy Worker version `cc0cb0f7` to the test bot. Verify signed access, private totals, zero and positive saves, assets, and the webhook.

---

## Decisions / Notes Log

| Date | Note |
|------|------|
| 2026-11-30 | Stage 1 started. Project initialized. |
| 2026-11-30 | Stage 1 complete. Repo pushed to github.com/mnasies/LanbebBot (private). |
| 2026-11-30 | Stage 2 complete: config, DB init & tables, user model, bot startup, /start handler & menus. |
| 2026-12-02 | Committed pending Stage 2 work (`3446049`). Stage 3 complete: typed session, challenge/rules/invite service, create-challenge flow, My Challenges view, and `/start invite_TOKEN` handling. |
| 2026-12-02 | Stage 4 complete: challenge/membership/commitment models, commitment rule validation service, paginated public browse, multi-book join request flow, and owner approve/reject notifications. |
| 2026-12-02 | Stage 5 complete: reading-log upsert model, reading-log & member progress service, multi-step log/edit reading flow, initial owner book setup, and member reading viewer. |
| 2026-12-02 | Stage 6 complete: EAT `dateRange`/`evaluableEndDate`, dynamic missed-day & per-pair net balance derivation, balance summary/challenge handlers, 4 hand-checked scenarios + edit-recalculation verified. |
| 2026-12-02 | Stage 7 complete: input sanitization & bounds validation, safe message edit/callback helpers, global `bot.catch` error handler, empty/single-member/zero-penalty/future-start edge cases, WAL-safe `scripts/backup.ts`, and deployment docs in `README.md`. |
| 2026-12-03 | Stage 8 complete: migrated `core/` to async `DbClient` (Cloudflare D1 + local `better-sqlite3` adapter), added `migrations/0001_init.sql` with D1 `sessions` table, `createDbSessionStorage`, `src/worker.ts` (`cloudflare-mod` webhook), `wrangler.toml`, and verified with `tsc`, `esbuild --conditions=workerd`, and D1/Worker e2e tests. |

## Reading profile and interface

- [x] Make Profile a keyboard-accessible destination for personal statistics and balances. Keep group statistics inside Members & Reading.
- [x] Return readers to their originating view after saving, with a confirmation and refreshed progress. Remove duplicate navigation from Today, Library, and challenge details.
- [x] Exercise profile navigation, filter persistence, both log types and challenge statistics in Chromium at 390px.
- [x] Add a cumulative pages chart, weekday totals, most pages in a day and active-day percentage using the existing filtered daily data. Check empty, personal-only, combined and challenge results in Chromium.
- [x] Restyle the mini app in plum, cream and citron with square controls, a compact masthead, responsive reading lists and a sticky top navigation. Group owner tools in Manage challenge.
- [x] Verify the reading workflow, profile, filters, empty stats and group totals in Chromium at 320px, 390px and 1100px. Pass all 34 SQLite and local D1 checks.
- [x] Deploy revision `4bcce1e` to the staging test bot as Worker version `52469e05-ee62-4d94-9a1c-2eadc2a0c2a4`. Verify deployed assets, health, signed access, webhook, reminder saves and private reading totals.

## Launch features

- [x] Keep browser events out of navigation callbacks, collapse history filters, and organize challenge actions as vertical menus.
- [x] Add account settings, authenticated reader profiles with server-enforced book visibility, and a challenge contribution dashboard with owner-only activity details.
- [x] Send scheduled, opt-in Telegram reminders with direct chat and Mini App logging. Deduplicate daily sends, honor the local reminder hour and keep challenge reading dates on EAT. Keep app-enabled chat focused on logging and launching the Mini App.
- [x] Verify all 38 regression checks across SQLite and local D1 (backup restore checked separately), typecheck, build and phone-width navigation. Deploy revision `ea8b0ee` to staging as Worker `7cde11f6` with the five-minute trigger and migration 0007. Verify live assets, health, signed settings updates and reader profiles.
