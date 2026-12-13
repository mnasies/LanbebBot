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
- [ ] Identify the active deployment and rehearse a restore with existing data.
- [ ] Capture the synthetic bot and database baseline on SQLite and local D1.
- [ ] Run the Phase 1 gate and record the results for review.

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
