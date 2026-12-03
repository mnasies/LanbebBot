# Architecture — Lanbeb Bot

## Stack

| Component      | Choice            | Why                                                        |
| -------------- | ----------------- | ---------------------------------------------------------- |
| Runtime        | Node 20+          | Specified                                                  |
| Language       | TypeScript strict | Specified; strict catches nulls early                      |
| Bot framework  | grammY            | Specified; long-polling, good TS types                     |
| Database       | better-sqlite3    | Specified; synchronous API, single-file, zero-config       |
| Config         | dotenv            | Specified                                                  |
| Runner         | tsx               | Specified; no build step, runs TS directly                 |
| Timezone       | Africa/Addis_Ababa (EAT, UTC+3) | Specified                                 |
| Currency       | Birr (integer)    | Specified; no floating-point money                         |

---

## Directory Structure

```
src/
  index.ts                  # Entry point: loads config, inits DB, starts bot
  config.ts                 # Reads .env, exports typed config object

  core/                     # Pure domain logic — NO Telegram dependency
    db.ts                   # SQLite connection singleton, schema init
    types.ts                # Domain types / interfaces
    date.ts                 # Date helpers (today in EAT, grace window, etc.)

    models/                 # Data-access layer (SQL queries, return domain types)
      user.ts
      challenge.ts
      membership.ts
      commitment.ts
      reading-log.ts

    services/               # Business logic (validation, derivation, orchestration)
      challenge.ts          # Create/update challenge, generate invite tokens
      commitment.ts         # Validate commitment against challenge rules
      balance.ts            # Derive missed days, penalties, per-pair balances
      reading-log.ts        # Log/edit reading, check daily target

  bot/                      # Telegram-specific layer
    index.ts                # Bot instance, middleware registration
    session.ts              # Session type & storage
    handlers/               # One file per conversation flow
      start.ts              # /start, main menu
      challenge.ts          # Create challenge flow
      join.ts               # Browse/join challenge flow
      log.ts                # Log reading flow
      balance.ts            # View balances
    keyboards.ts            # Inline-keyboard builders
    format.ts               # Message text formatters
```

**Decision: `core/` vs `bot/` split.**
The spec says future frontends (web, mobile) may reuse core logic. By keeping `core/` free of any grammY import, a future Express/Hono API can import the same models and services. The `bot/` layer is a thin adapter: parse Telegram input → call service → format response.

---

## Database Schema

All tables use `INTEGER PRIMARY KEY` (SQLite rowid alias). Timestamps are ISO-8601 strings in UTC. Dates (no time component) are `TEXT` in `YYYY-MM-DD` format.

### users

| Column         | Type    | Notes                              |
| -------------- | ------- | ---------------------------------- |
| id             | INTEGER | PK, auto                          |
| telegram_id    | INTEGER | UNIQUE, NOT NULL                   |
| first_name     | TEXT    | NOT NULL                           |
| last_name      | TEXT    | nullable                           |
| username       | TEXT    | nullable                           |
| created_at     | TEXT    | ISO-8601 UTC                       |

### challenges

| Column            | Type    | Notes                                           |
| ----------------- | ------- | ----------------------------------------------- |
| id                | INTEGER | PK, auto                                        |
| owner_id          | INTEGER | FK → users.id, NOT NULL                         |
| name              | TEXT    | NOT NULL                                        |
| description       | TEXT    | nullable                                        |
| penalty_birr      | INTEGER | NOT NULL, > 0                                   |
| start_date        | TEXT    | `YYYY-MM-DD` in EAT, NOT NULL                   |
| end_date          | TEXT    | `YYYY-MM-DD` in EAT, nullable (open-ended OK)   |
| grace_period_days | INTEGER | NOT NULL, >= 0, default 0                       |
| visibility        | TEXT    | `'public'` or `'private'`, default `'private'`  |
| status            | TEXT    | `'active'`, `'paused'`, `'ended'`               |
| created_at        | TEXT    | ISO-8601 UTC                                    |

### challenge_rules

Extensible rule system. Each row is one rule attached to a challenge. The `rule_type` column names the rule kind; `params` is a JSON object whose schema depends on the type. This makes adding new rule types a matter of adding a new validator — no schema migration.

| Column      | Type    | Notes                                           |
| ----------- | ------- | ----------------------------------------------- |
| id          | INTEGER | PK, auto                                        |
| challenge_id| INTEGER | FK → challenges.id, NOT NULL                    |
| rule_type   | TEXT    | e.g. `'min_books'`, `'min_pages_per_day'`       |
| params      | TEXT    | JSON object, e.g. `{"count": 2}`                |

**MVP rule types:**
- `min_books` — `{ "count": N }` — member must commit to at least N books.
- `min_pages_per_day` — `{ "pages": N }` — member's daily target must be ≥ N.

### memberships

| Column       | Type    | Notes                                           |
| ------------ | ------- | ----------------------------------------------- |
| id           | INTEGER | PK, auto                                        |
| challenge_id | INTEGER | FK → challenges.id, NOT NULL                    |
| user_id      | INTEGER | FK → users.id, NOT NULL                         |
| status       | TEXT    | `'pending'`, `'approved'`, `'rejected'`, `'left'` |
| joined_at    | TEXT    | ISO-8601 UTC (when approved)                    |
| created_at   | TEXT    | ISO-8601 UTC (when requested)                   |

UNIQUE(challenge_id, user_id).

### commitments

One row per book a member commits to in a challenge.

| Column          | Type    | Notes                                        |
| --------------- | ------- | -------------------------------------------- |
| id              | INTEGER | PK, auto                                     |
| membership_id   | INTEGER | FK → memberships.id, NOT NULL                |
| book_title      | TEXT    | NOT NULL                                     |
| book_author     | TEXT    | nullable                                     |
| total_pages     | INTEGER | NOT NULL, > 0                                |
| pages_per_day   | INTEGER | NOT NULL, > 0                                |
| target_end_date | TEXT    | `YYYY-MM-DD`, nullable                       |
| created_at      | TEXT    | ISO-8601 UTC                                 |

**Note:** A member's overall daily target is the **sum** of `pages_per_day` across all their commitments in that challenge. This lets them commit to multiple books with different paces.

### reading_logs

| Column        | Type    | Notes                                          |
| ------------- | ------- | ---------------------------------------------- |
| id            | INTEGER | PK, auto                                       |
| membership_id | INTEGER | FK → memberships.id, NOT NULL                  |
| commitment_id | INTEGER | FK → commitments.id, NOT NULL                  |
| log_date      | TEXT    | `YYYY-MM-DD` in EAT, NOT NULL                  |
| pages_read    | INTEGER | NOT NULL, >= 0                                 |
| note          | TEXT    | nullable, one-sentence takeaway                |
| created_at    | TEXT    | ISO-8601 UTC                                   |
| updated_at    | TEXT    | ISO-8601 UTC                                   |

UNIQUE(membership_id, commitment_id, log_date) — one log per book per day. Re-logging is an UPSERT.

### invite_links

| Column       | Type    | Notes                                           |
| ------------ | ------- | ----------------------------------------------- |
| id           | INTEGER | PK, auto                                        |
| challenge_id | INTEGER | FK → challenges.id, NOT NULL                    |
| token        | TEXT    | UNIQUE, NOT NULL, random string                  |
| created_by   | INTEGER | FK → users.id, NOT NULL                         |
| expires_at   | TEXT    | ISO-8601 UTC, nullable                           |
| max_uses     | INTEGER | nullable (unlimited if null)                     |
| use_count    | INTEGER | default 0                                        |
| created_at   | TEXT    | ISO-8601 UTC                                     |

---

## Balance Derivation

**Principle:** Balances are never stored. They are computed on-the-fly from `reading_logs`, `memberships`, `commitments`, and `challenges`. Editing or backdating a log automatically corrects all numbers.

### Algorithm

For a challenge C with penalty P and grace period G:

1. **Determine the evaluation window:**
   - Start: `C.start_date`
   - End: `today_in_EAT - G days` (days still within grace are not yet evaluable)

2. **For each approved member M in C:**
   - M's daily target = `SUM(pages_per_day)` across M's commitments in C.
   - For each date D in the window where M was an active member:
     - Total pages logged by M on D = `SUM(reading_logs.pages_read)` where `membership_id = M.id AND log_date = D`.
     - If total < M's daily target → D is a **missed day** for M.

3. **Penalty obligations:**
   - For each missed day of member A, A owes P birr to **every other approved member** of C.
   - `A owes B` = (count of A's missed days) × P
   - `B owes A` = (count of B's missed days) × P
   - **Net(A→B)** = `A owes B` − `B owes A` (positive = A owes B; negative = B owes A)

4. **Total owed by A** = SUM of positive Net(A→X) for all other members X.
5. **Total owed to A** = SUM of positive Net(X→A) for all other members X.

### SQL Sketch

```sql
-- Missed days for a member in a challenge
SELECT m.id AS membership_id, d.date AS missed_date
FROM memberships m
CROSS JOIN date_series(c.start_date, evaluable_end) d
LEFT JOIN (
  SELECT membership_id, log_date, SUM(pages_read) AS total
  FROM reading_logs GROUP BY membership_id, log_date
) rl ON rl.membership_id = m.id AND rl.log_date = d.date
WHERE m.challenge_id = ? AND m.status = 'approved'
  AND d.date >= m.joined_at_date
  AND COALESCE(rl.total, 0) < member_daily_target(m.id)
```

SQLite has no `generate_series` by default. We will generate date ranges in application code and query logs for them. For MVP data sizes (tens of members, hundreds of days), this is fast enough. If it becomes slow, we can add a materialized cache later — the derivation stays the source of truth.

---

## Conversation / State-Flow Design

**Decision: Session-based state machine (no `@grammyjs/conversations` plugin).**

Each user has an in-memory session object (grammY's built-in session middleware). The session tracks:

```ts
interface SessionData {
  flow: string | null;       // e.g. 'create_challenge', 'join', 'log_reading'
  step: string | null;       // e.g. 'enter_name', 'pick_book', 'confirm'
  draft: Record<string, unknown>; // accumulated inputs for the current flow
}
```

Handlers check `session.flow` and `session.step` to decide what the user's message means. When a flow completes or is cancelled, session resets to `{ flow: null, step: null, draft: {} }`.

**Why not `@grammyjs/conversations`?**
- Adds an extra dependency.
- Uses generator functions that are harder to debug and serialize.
- Our flows are short (3–6 steps); a simple state machine is clearer.
- If flows grow complex in the future, we can adopt conversations then — the handler structure supports both patterns.

**Main menu** is an inline keyboard after `/start`:
- 📚 My Challenges
- ➕ Create Challenge
- 🔍 Browse Challenges
- 📖 Log Reading
- 💰 My Balances

---

## Extensibility Plan

| Future feature              | How the design supports it                                  |
| --------------------------- | ----------------------------------------------------------- |
| New rule types              | Add a row to `challenge_rules`; add a validator function in `services/commitment.ts`. No migration. |
| Payment settlement          | New `settlements` table referencing memberships; derive "remaining" from balances minus settlements. |
| Notifications / reminders   | Scheduled job reads memberships + logs, sends via `bot.api`. Core logic untouched. |
| Web / mobile frontend       | Import `core/` directly; add an HTTP API layer like `bot/` but for REST. |
| Logging on behalf of others | Add `logged_by` column to `reading_logs`; permission check in service layer. |
| Metrics / graphs            | Query `reading_logs` aggregations; return data from service; render in handler. |
| Owner dashboard             | New handler calling existing services; no core changes.     |
| More complex commitments    | Extend `commitments` table or add `commitment_details` table. |

---

## Decisions Log

| #  | Decision                           | Reason                                                                 |
| -- | ---------------------------------- | ---------------------------------------------------------------------- |
| D1 | `core/` + `bot/` separation        | Frontend-independence requirement; testability.                        |
| D2 | Session state machine, no conversations plugin | Simpler, no extra dep, sufficient for MVP flows.               |
| D3 | `challenge_rules` as type+JSON     | Extensible rule system without schema migrations.                      |
| D4 | Commitments per-book, not per-membership | Supports multi-book commitments; daily target = sum of per-book targets. |
| D5 | `reading_logs` per-book per-day    | Tracks progress per book; allows book-level analytics later.           |
| D6 | Balances derived, never stored     | Spec requirement; backdated edits auto-correct.                        |
| D7 | Date ranges generated in app code  | SQLite lacks `generate_series`; for MVP scale this is fine.            |
| D8 | Invite links as random tokens      | Simple deep-link: `t.me/bot?start=invite_TOKEN`. No auth complexity.   |
| D9 | Timestamps in UTC, dates in EAT    | Timestamps are unambiguous; display dates use the challenge timezone.   |
| D10| Async `DbClient` + D1/SQLite split | `core/` uses a runtime-agnostic async `DbClient` interface (`createD1Db` on Cloudflare Workers, `db-sqlite.ts` for local Node dev/tests) with zero `better-sqlite3` imports in Worker bundle. |
| D11| D1 persistent `sessions` table     | Workers are stateless across requests; storing grammY sessions in D1 prevents losing mid-flow drafts. |
| D12| `webhookCallback` (`cloudflare-mod`) | Built into `grammy` (no extra npm dependency); replaces long-polling on Cloudflare Workers while keeping `src/index.ts` for local polling. |

---

## Open Questions

1. **Commitment mutability:** Can a member change their commitment (books, pace) after joining? The spec doesn't say. Current assumption: commitments are immutable once approved. If editable, we need versioning or an edit log to keep balance derivation consistent for past days.

2. **Member departure:** If a member leaves mid-challenge, do their missed days before departure still count? Current assumption: yes, obligations up to the leave date persist. Only days after leaving are excluded.

3. **Challenge end behavior:** When a challenge ends (or `end_date` passes), are balances frozen? Current assumption: yes, the evaluation window stops at `end_date`.

4. **Multiple logs per day across books:** A member with 3 books can log each separately on the same day. The daily total is the sum. Is that the intended behavior, or should there be one log entry per day regardless of books? Current design: per-book per-day (more granular, supports book-level progress).

5. **Owner auto-membership:** Is the challenge owner automatically a member, or do they join separately? Current assumption: owner is auto-approved as a member upon creation.

6. **Penalty direction:** Spec says "a missed day costs 200 birr to each other member." This means the penalty is owed TO each other member (not from). Confirmed: a missed day by A means A owes P to each other member. If there are 5 members total, A owes 4P for one missed day.

---

## Risks

1. **Balance computation cost at scale.** Deriving balances scans all logs for all members over the full date range. For MVP (small groups, weeks/months), this is negligible. For large challenges or long durations, we may need to add a cache or materialized view. The design allows this as an optimization layer without changing the derivation logic.

2. **Session loss on restart.** In-memory sessions are lost when the process restarts. Mid-flow users will see their draft disappear. For MVP this is acceptable — flows are short. Future: persist sessions to SQLite.

3. **Timezone edge cases.** "Today" in EAT matters for grace period evaluation. If the bot process runs in a different timezone, `date.ts` must always use `Africa/Addis_Ababa` explicitly, never system-local time.

4. **Concurrent edits.** SQLite in WAL mode handles concurrent reads well, but the single-process design means no write conflicts. If we ever go multi-process, we need a different DB or locking strategy.

5. **Deep-link token leakage.** Invite tokens in Telegram deep links are visible in chat. If a private challenge's invite link is shared publicly, unwanted users can request to join. Mitigation: owner must approve all joins, and tokens can have expiry/max-uses.
