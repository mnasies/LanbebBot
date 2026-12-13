# Lanbeb public release implementation plan

The first milestone moves the current bot workflows into a Telegram Mini App with the same data and behavior. Later milestones add reading and challenge features, finalize the rules that drive balances and missed-day notices, and validate the complete release with invite-only groups. The [release audit](PUBLIC_RELEASE_AUDIT.md#public-release-checklist) tracks the full launch scope.

## Product rules the implementation depends on

### Continue a book from the last page finished

- When adding a book, ask for its total pages and offer **Start from the beginning** or **Continue where I left off**. For the second option, ask for the **last page you finished** and show the next page before saving. Use 0 for a new book and suggest the last recorded position when reusing one of the reader’s books.
- Store the starting page separately from daily logs. For a 240-page book with starting page 80, the reader resumes at page 81. Logging 12 pages moves their position to page 92, contributes 12 pages toward that day’s goal, and adds 12 pages to challenge totals. Their book progress is 92 of 240 pages. The first 80 pages count toward book completion only.
- Validate a starting position from 0 through one page short of completion for an active book. Cap the last day’s book target at the pages remaining at the start of that day. A completed book stops contributing after that day. A new book or a changed pace applies from a displayed effective date. Keep the edition, original starting position, and prior logs available in history.
- Use **Pages read today** as a daily total. When editing, prefill the saved amount and preserve the note unless the reader clears it. Recompute the current position after a correction and keep the position within the book length. Carry existing commitments forward with a starting position of 0 and preserve their recorded progress.

### Close a reading day once and use it everywhere

- Use the challenge’s East Africa Time calendar. A date closes at the following midnight in EAT plus the configured grace period. June 10 with zero grace closes at the start of June 11. With one grace day, it closes at the start of June 12. Show that exact deadline in the app. Use server time for the cutoff and for accepting edits.
- Record an eligible day’s outcome as **Target met**, **Below target**, or **No reading recorded**. Use the total pages logged across the member’s books for that challenge and date. A total of zero, from missing logs or zero-page entries, triggers the group notice after grace. A positive total below the goal counts as **Below target** and can still incur the agreed charge in a penalty challenge. Keep upcoming, pending, and excused days out of finalized results.
- Begin late joiners on their first full eligible day. Require active book commitments before a target can be missed. Use dated membership, pause, and target history to decide whether a day was eligible. Calculate per-person charges only for dates when both people were eligible. Preserve earlier obligations when someone leaves or the challenge is paused, archived, or ended.
- Use the same finalized outcome for progress views, balances, and group notices. Allow ordinary corrections until the displayed deadline. Give owners a documented adjustment action with a reason after closure, preserving the original outcome and recording what changed. Keep penalty-free challenges on the same daily status rules with a zero ETB balance.

### Notify the whole challenge when a member logs zero pages

- Once the grace period expires with zero pages recorded, create a notice for every currently approved member of that challenge, including the reader who missed it. Tell users during joining that the challenge shares these notices. Keep the text short, with the reader’s display name, reading date, and a link to challenge progress. Keep book notes and individual balances out of the notice.
- Store one event per challenge, member, and day, with a separate delivery record per recipient. Recheck access before delivery. Send through the bot’s private chat and keep a corresponding in-app notice for members who cannot receive the message. Ask for Telegram messaging access during onboarding where needed. Personal reminder settings are separate from challenge notices. [Telegram Mini App messaging permissions](https://core.telegram.org/bots/webapps#initializing-mini-apps)
- Apply the same rule to penalty-free challenges. Skip dates before notification rollout, pending days, excused days, and members who had no eligible target. A later correction updates the displayed status and links back to the revised result.

## Stage 1 — Migrate the existing bot to the Mini App

Follow the [Mini App migration plan](MINI_APP_MIGRATION_PLAN.md). It covers the baseline, authenticated launch, read-only views, challenge and membership actions, logging and balances, and cutover. Each of the six phases ends in a test gate. Feature work begins in Stage 2.

**Ready when** each existing workflow passes in the Mini App, the bot remains usable as a fallback, and both interfaces see the same records and balance results.

## Stage 2 — Add book continuation and progress views

1. Add versioned migrations for starting positions, effective dates, and book status. Backfill legacy positions and retain the original logs. Replace the one-time commitment setup with shared actions for adding, finishing, switching, and changing a book’s pace. Preserve earlier commitments and logs when replacing a book. [Current commitment setup](../src/core/services/reading-log.ts#L189) · [Current commitment storage](../src/core/models/commitment.ts#L23)
2. Add **My Reading** with filters for challenge, book, and date, a pages-versus-goal chart, and a dated list underneath. Distinguish reading recorded in the challenge from overall book position. For cross-challenge summaries, label per-challenge totals so logging the same reading in two challenges is clear.
3. Add a challenge dashboard with member summaries and an approved-member progress view. Show daily goal status, active books, and completion with accessible chart labels and a text or list view. Keep older and archived history accessible according to the membership policy, with personal notes private by default.

**Ready when** a member can start from page 80, log 12 pages, see page 92 and 12 challenge pages, finish the book, and switch books with earlier records intact. The Mini App shows the same reading totals in personal and challenge views for the same filters.

## Stage 3 — Ship creation, ownership, enrollment, and zero-penalty mode

1. Extend the migrated challenge creation and owner screens. Default new challenges to **No penalty** and preserve existing penalty amounts. Update both database paths to accept zero. Let an owner enter an optional end date and validate it against the start date. [Current challenge creation](../src/core/services/challenge.ts#L45) · [Current schema](../migrations/0001_init.sql)
2. Model enrollment separately from challenge status. Track pause, resume, end, archive, and restore dates. Archive paused or ended challenges and restore them to that state. Allow deletion of an unused challenge after explicit confirmation, with a server-side check for other membership or request records, logs, or balances at the time of deletion.
3. Build the approval queue, request withdrawal, member departure, owner removal, invite creation and revocation, and expiry or usage limits. Check invite validity when the request is saved. Preserve historical participation periods when someone leaves and later rejoins. Show the applicant and owner the current result in the app.

**Ready when** an owner can run a complete penalty-free challenge through the Mini App. A revoked private invite fails, a paused challenge can resume, archived records stay readable, and deletion is unavailable once there is shared activity or reading history.

## Stage 4 — Finalize days and repair balances

1. Implement the shared EAT deadline and eligibility calculation in the core. Add finalized day results with the goal, counted pages, report status, and rule version used. Make finalization and concurrent log editing agree on the cutoff. Store enough detail to explain a result as it appeared on the day it was evaluated. [Existing dates](../src/core/date.ts) · [Existing balances](../src/core/services/balance.ts)
2. Derive per-member ETB balances from finalized eligible dates and dated adjustments. For each charge, display the reading date, target, recorded pages, penalty, and applicable recipients. Preserve historical target and eligibility decisions when owners or readers change settings.
3. Run the new calculation on representative legacy data and compare it against what members saw before. Retain pre-cutover logs and make legacy balance history available. Confirm differences with the current groups before carrying old amounts forward. Apply the new rules from a documented date and keep historical notification backfill disabled.

**Ready when** checks cover the moment before and at the EAT cutoff, zero and positive grace, missing logs, zero-page entries, positive totals below the target, late joins, restarts, pauses, departures, book completion, penalty-free challenges, and logged corrections. A member can open a balance and see where each amount came from.

## Stage 5 — Deliver Telegram notifications

1. Write notification events alongside their challenge changes or finalized reading days. Use the Worker’s scheduled handler for due-day finalization, reminders, and delivery. Process indexed due work in bounded batches so the next run can resume after an interruption. Provide a direct way to exercise the same work locally against a controlled clock. Keep the scheduler separate from the rule that decides whether a date is due. [Cloudflare Cron Triggers and local testing](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
2. Ship opt-in daily reminders with a time setting and a mute control, plus join requests, decisions, and pause, resume, and end notices. Suppress reminders when the goal is met or a challenge or member is ineligible. Route links into the appropriate Mini App view.
3. Turn on group missed-day notices for the internal trial. Deduplicate the event and claim each recipient delivery before sending it. Retry definite retryable failures with backoff. Record ambiguous send outcomes for review and keep the notice in the app. Verify access again before sending queued messages. Track unsent, blocked, and failed deliveries so each recipient is handled independently.

**Ready when** an eligible day with zero recorded pages produces one notice after grace, whether the reader saved a zero-page entry or left the day empty. All approved members can see the notice, and members reachable through the bot receive it. Logging a positive number of pages before the deadline avoids the group notice. Re-running the scheduled job or restarting while deliveries are pending preserves the event and confirmed delivery records.

## Stage 6 — Invite-only beta, then public discovery

1. Rehearse the migration on a representative copy of existing data and verify a restore. Compare members, commitments, logs, privacy defaults, and any intended balance carry-in. Run service checks on SQLite and local D1 and try the main flows on a staging Telegram bot on mobile.
2. Run an invite-only beta covering a penalty-free challenge and an ETB challenge. Use sample dates to check expected notices and balances with the group. Measure the time from opening the app to saving a log, watch delivery and API errors, and fix issues that interrupt the reading and ownership flows.
3. Finish reporting and support, operator tools to unlist abusive public challenges, and account data access or deletion requests. Open public discovery after the core flows and permissions pass the audit checklist. Keep the option to close public enrollment and suspend scheduled sends independently during rollout.

**Ready when** an owner and several readers can create a challenge, join, continue an existing book, log, see both personal and member progress, receive the expected notices, and end or leave the challenge with intact history. The team has verified the rollback or restore path, including preservation of accepted reading logs.

In-app payments, settlement receipts, advanced reports, book lookup, and templates can follow the release.
