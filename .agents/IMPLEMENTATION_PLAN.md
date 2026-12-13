# Implementation Plan — Lanbeb Bot

Each stage is broken into small tasks with acceptance criteria (AC) and manual test steps.

---

## Stage 1 — Setup + Docs

| Task | Description | AC | Manual Test |
|------|-------------|-----|-------------|
| 1.1 | Create `.agents/` docs: RULES, ARCHITECTURE, IMPLEMENTATION_PLAN, PROGRESS_TRACK | All 4 files exist and are internally consistent | Read each file; cross-check references |
| 1.2 | `package.json` (type: module), install deps, `tsconfig.json`, "start" script | `npm install` succeeds; `npx tsc --noEmit` has no errors (on empty files) | Run `npm install && npx tsc --noEmit` |
| 1.3 | Create source directory structure with empty stub files (one-line header comment each) | All files from ARCHITECTURE § Directory Structure exist | `find src/ -name '*.ts'` matches the structure |
| 1.4 | `.gitignore`, `.env.example` | `.gitignore` covers node_modules, .env, *.db, *.db-journal; `.env.example` has keys without values | `cat .gitignore && cat .env.example` |
| 1.5 | `README.md` | Contains: what it is, prerequisites, setup steps, how to run | Read the file |
| 1.6 | Git init, first commit, create private repo `LanbebBot` with `gh`, push | `gh repo view` shows the repo; `git log` shows the commit | `gh repo view mnasie/LanbebBot` |
| 1.7 | Update PROGRESS_TRACK: mark Stage 1 complete | All tasks checked off; Stage 1 marked done | Read PROGRESS_TRACK.md |

---

## Stage 2 — Bot Boots, DB Init, /start, User Registration

| Task | Description | AC | Manual Test |
|------|-------------|-----|-------------|
| 2.1 | Implement `config.ts`: read BOT_TOKEN from .env, export typed config | Importing config with a valid .env returns token; missing token throws | Set/unset BOT_TOKEN, run `tsx src/index.ts`, observe error or success |
| 2.2 | Implement `core/db.ts`: open SQLite file, create all tables (IF NOT EXISTS), enable WAL | Running the app creates `lanbeb.db` with all tables | Start app, then `sqlite3 lanbeb.db ".tables"` |
| 2.3 | Implement `core/models/user.ts`: findByTelegramId, createOrUpdate | Unit-testable functions that insert/find users | Call from a scratch script, check DB |
| 2.4 | Implement `bot/index.ts`: create Bot instance, attach session middleware | Bot instantiates without error | Start app, see "Bot started" log |
| 2.5 | Implement `bot/handlers/start.ts`: /start command registers user, shows main menu | Sending /start to bot creates user row and shows menu | Message bot /start in Telegram, check DB |
| 2.6 | Commit and push | Clean commit, pushed | `git log`, `gh repo view` |

---

## Stage 3 — Create Challenge, Rules, Invite Link

| Task | Description | AC | Manual Test |
|------|-------------|-----|-------------|
| 3.1 | Implement `bot/session.ts`: session type with flow/step/draft | Session middleware typed and working | Bot starts without error |
| 3.2 | Implement `core/services/challenge.ts`: createChallenge, addRules | Creates challenge + rules rows in DB | Call from handler, check DB |
| 3.3 | Implement `bot/handlers/challenge.ts`: multi-step create flow (name → penalty → start date → grace → visibility → rules → confirm) | Full flow works via inline buttons and text input | Walk through flow in Telegram |
| 3.4 | Implement invite link generation: `core/services/challenge.ts` generates token, handler returns `t.me/bot?start=invite_TOKEN` | Token stored in DB; link works as deep link | Create challenge, get link, check DB |
| 3.5 | Handle `/start invite_TOKEN`: detect invite payload, show challenge info | Starting bot with invite link shows challenge details | Click invite link in Telegram |
| 3.6 | Commit and push | Clean commit | `git log` |

---

## Stage 4 — Browse Challenges, Join Flow, Commitment Validation

| Task | Description | AC | Manual Test |
|------|-------------|-----|-------------|
| 4.1 | Implement `core/models/challenge.ts`: listPublic, getById | Queries return correct data | Check with test data in DB |
| 4.2 | Implement `bot/handlers/join.ts`: browse public challenges (paginated list) | User sees list of public challenges with join buttons | Create public challenges, browse |
| 4.3 | Join request flow: user selects challenge → enters commitment (books, pages, pace) → system validates against rules → sends pending request | Membership created as 'pending'; rejection shows reasons | Join with valid/invalid commitments |
| 4.4 | Owner approval: owner notified of pending request, can approve/reject | Approval changes status to 'approved'; member notified | Request join, approve/reject as owner |
| 4.5 | Implement `core/services/commitment.ts`: validate commitments against challenge rules | Returns pass/fail with reasons per rule | Test with various rule/commitment combos |
| 4.6 | Commit and push | Clean commit | `git log` |

---

## Stage 5 — Logging Flow

| Task | Description | AC | Manual Test |
|------|-------------|-----|-------------|
| 5.1 | Implement `core/models/reading-log.ts`: upsert, getByMembershipAndDate | Inserts and updates logs correctly | Check DB after operations |
| 5.2 | Implement `bot/handlers/log.ts`: select challenge → select book → select date → enter pages → enter note → confirm | Full flow works; re-logging same day updates | Walk through in Telegram, re-log a day |
| 5.3 | Implement viewing others' reading: list members → select → see their logs | Shows books, pages, progress for selected member | View another member's reading |
| 5.4 | Commit and push | Clean commit | `git log` |

---

## Stage 6 — Balances

| Task | Description | AC | Manual Test |
|------|-------------|-----|-------------|
| 6.1 | Implement `core/date.ts`: todayEAT, dateRange, evaluableEndDate | Correct dates in EAT timezone | Log outputs, compare to wall clock |
| 6.2 | Implement `core/services/balance.ts`: getMissedDays, getBalances | Returns correct missed days and per-pair balances | Hand-calculate a scenario, compare |
| 6.3 | Implement `bot/handlers/balance.ts`: show "I owe / owed to me" summary | Formatted message shows correct amounts | Check against hand-calculated scenario |
| 6.4 | Test with hand-checkable cases: 2 members, known logs, verify math | At least 3 scenarios tested and passing | Document scenarios and expected results |
| 6.5 | Test that editing a past log recalculates balance correctly | Edit a log, re-check balance, numbers change | Edit log in Telegram, re-view balance |
| 6.6 | Commit and push | Clean commit | `git log` |

---

## Stage 7 — Hardening

| Task | Description | AC | Manual Test |
|------|-------------|-----|-------------|
| 7.1 | Input validation: all handlers validate and sanitize inputs; friendly error messages | Invalid inputs get clear rejection messages | Send garbage to each flow step |
| 7.2 | Error handling: global error handler catches unhandled errors, logs them, sends user a generic message | Bot doesn't crash on errors; user sees "Something went wrong" | Force an error, observe behavior |
| 7.3 | Edge cases: empty challenges, single-member challenge, zero-penalty, future start date | All edge cases handled gracefully | Test each case |
| 7.4 | DB backup script or instructions | Simple backup method documented | Run backup, verify file |
| 7.5 | Deploy notes in README: systemd / pm2 / screen instructions | README has deployment section | Read README |
| 7.6 | Final review: all docs up to date, PROGRESS_TRACK complete | Everything consistent | Read all .agents/ docs |
| 7.7 | Commit and push | Clean commit, all stages done | `git log`, `gh repo view` |

---

## Stage 8 — Cloudflare Workers + D1 Migration

| Task | Description | AC | Manual Test |
|------|-------------|-----|-------------|
| 8.1 | Update docs (`ARCHITECTURE.md`, `IMPLEMENTATION_PLAN.md`, `PROGRESS_TRACK.md`) and add `migrations/0001_init.sql` (including `sessions` table) | Migration SQL covers all tables & indexes | Inspect SQL against `core/db.ts` schema |
| 8.2 | Refactor `core/db.ts` to async `DbClient` + `createD1Db`, and extract `better-sqlite3` adapter into `core/db-sqlite.ts` | Zero Node-only imports in `core/db.ts`; `DbClient` supports query/run/batch | Typecheck passes |
| 8.3 | Convert `core/models/*` and `core/services/*` to accept `DbClient`, use `async`/`await`, `db.batch()`, and Web Crypto tokens | All `core/` logic is async and Worker-compatible | Run core unit/integration tests |
| 8.4 | Implement D1 `StorageAdapter` in `bot/session.ts` and update `bot/index.ts` + `bot/handlers/*` to await `core/` & pass `db` | Sessions persist across separate bot instances | Multi-instance bot flow test passes |
| 8.5 | Add `src/worker.ts` (`webhookCallback` `'cloudflare-mod'`), `wrangler.toml`, and update `src/index.ts`, `package.json`, `README.md` | Worker compiles & handles Telegram webhook `POST` + `/health` | Test `worker.fetch` with mock D1 & secret token |
| 8.6 | Run full verification suite (`npm run typecheck`, SQLite `DbClient` e2e test, Worker D1 mock test) | All checks pass with exit code 0 | Run verification suite |
| 8.7 | Update `PROGRESS_TRACK.md`, commit, and push | Clean commit | `git log` |

## Current work — Mini App migration

Follow the [Mini App migration plan](MINI_APP_MIGRATION_PLAN.md) in phase order. Each phase ends with its documented tests and review under [RULES.md](RULES.md). The earlier stages above record the original bot implementation.
