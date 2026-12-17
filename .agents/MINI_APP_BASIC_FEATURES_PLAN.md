# Basic Mini App features

## Scope and approval

The migration code is on `mini-app-migration`. Use `@lanbeb_test_bot` with isolated data to finish the real-device parity checks before approving a merge. Keep the migration revision available for those checks. All new workflows in this plan are Mini App workflows. Telegram remains the launch and invite channel. Existing chat workflows remain the migration fallback.

The [UX plan](MINI_APP_UX_PLAN.md) covers the screens, navigation alternatives, and prototype gate. These plans propose changes for approval. Build and verify one phase at a time, with small commits. Use SQLite and local D1 for service checks and the test bot on phones for sign-off.

## Proposed scope

| Include in the basic milestone | Defer |
| --- | --- |
| Manage owned challenges, including edit, enrollment controls, pause, resume, end, archive, and restore | Recurring challenges, templates, role delegation, and moderation tools |
| A private profile with current and completed books, personal-only reading, and searchable or filterable reading history | Public profiles, book discovery, recommendations, and advanced reports |
| Join or set up a challenge with a book already in progress, then log, finish, or switch books | Shared catalogs, automatic credit across challenges, and complex reread tracking |
| Quick daily logging, a visible application status, and owner and member progress | Social feeds, competitive leaderboards, and streaks |
| Penalty-free challenges and safe lifecycle changes | Balance overhaul and group notices as their own release milestones |

The group notice discussed earlier stays in the public-release plan. It follows a finalized EAT day with zero pages after grace and reaches all approved challenge members. A zero-page entry gives zero credit. A positive entry below target gets its own status. The delivery channel for new notices is a separate decision under the Mini App-only direction. Existing balance displays stay available in the basic milestone. [Public-release stages and day rules](PUBLIC_RELEASE_PLAN.md)

## Phase 0 · Agree on the UX and rules

Prototype Today, challenge detail, the log form, a join request with a book in progress, and the Library. Validate the common case of one active challenge as well as readers in multiple challenges. Today is the approved start screen. Use a completion bar for each book and show challenge credit as a separate daily number. The library supports personal-only books and private personal entries. Owners use archive and restore for every challenge. Approved members can see notes on challenge entries.

**Exit check.** An owner and a reader can walk through the prototype on a phone, find each primary action, and explain what is saved and visible to other members.

## Phase 1 · Navigation and the daily logging experience

Use the approved app shell with existing routes. Make **Log today** open the editor directly with EAT today and the single eligible book preselected. Keep the date picker and optional note available. Show current saved pages when editing, keep a saved note on a page-only edit, and report the resulting daily total and pages still needed. For multiple eligible challenges or books, ask the minimum needed to identify the destination and label where credit will go.

Use one server write per save. Protect against double taps and show the prior saved value after a network failure until the server result can be confirmed. Save totals in the existing per-book, per-date record so a correction replaces the same entry. Reserve confirmation for destructive or high-impact changes.

**Exit check.** One eligible book opens in one tap from the landing page. Save, edit, retry, and reopen on test accounts. Check EAT midnight defaults, permissions, empty notes, multiple books, and reading history already in the database.

## Phase 2 · Challenge ownership and safe lifecycle controls

Give owners a **Manage** screen. Description, name, and other cosmetic details can be edited after enrollment. Show enrollment separately from activity, so closing applications leaves existing members reading. Freeze scoring inputs such as penalty, grace, and daily-target rules once members have joined or reading history exists unless a later effective-date policy is approved. Validate a new optional end date and make it clear when the challenge ends.

Track state and effective dates for pause, resume, end, archive, and restore. Pause stops new reading expectations for the paused interval. Resume starts from an explicit EAT date and keeps prior progress. End closes future participation. Archive moves a paused or ended challenge out of the active list. Restore returns it to that state and retains the original history. Archive and restore are the removal and recovery controls for every challenge. Keep records and prior obligations accessible according to membership. Existing invitations and requests get readable status when enrollment closes. Decide whether owners may still review pending requests after closing enrollment before implementation.

Add **No penalty** to creation and update both database paths to accept zero while preserving existing positive amounts. Ship penalty-free lifecycle changes first if necessary. Before exposing pause, resume, or edits on an ETB challenge, verify that existing liabilities survive every transition and that paused days create no charges. If this requires the later balance milestone, keep those specific actions gated for ETB groups until it passes.

**Exit check.** Exercise new and existing challenges, all allowed transitions, repeated saves, unauthorized owner actions, and archiving that races with a join or log. Confirm a paused or archived group still appears in the correct history and that standings and historical amounts survive the transition.

## Phase 3 · Book continuation and the personal library

Add a reader-owned book identity with title, author if known, and edition page count. Let a reader add and log a book without joining a challenge. Link challenge commitments to the same reader-owned edition when the reader chooses to use it in a challenge. Keep one personal position per edition and separate challenge credit records. A personal-only reading entry updates book completion and gives no challenge credit. A challenge entry updates book completion once and credits only the selected challenge. Edits update the original entry and its credit consistently. Legacy commitments initially map one-to-one to library records and use start page zero. Avoid merging editions based on title alone.

During joining or initial setup, show **Pick from your library** and **Add a book**. For a new record offer **Start from the beginning** and **Continue where I left off**. For an existing record prefill the last appropriate position and let the user confirm it. If multiple challenge positions disagree, label the source and ask which position to use. Show the page after the last page finished before submission. A 240-page book started after page 80 and logged for 12 pages shows position 92 and gives 12 challenge pages. Keep the starting position fixed for that commitment after logging begins. Handle corrections through the original dated log, and show a resolution path if an edition length is wrong.

Keep active positions within the edition length. Check the remaining pages before accepting a correction or an entry and cap the final day's per-book target at the pages remaining at the start of that day. Apply later book changes prospectively with effective dates. Preserve completed and replaced books in history. In the first release let the reader choose personal-only or one eligible challenge for a log. Show today’s challenge goal separately from book completion. Label challenge totals and preserve private personal activity when sharing challenge progress.

**Exit check.** Cover page 0, page 80 then 12 pages, the final page, corrections to a dated entry, replacing a book, multiple editions, logging and completing a personal-only book, using personal and challenge logs on the same book, reusing a book in two challenges, and legacy history. Check that no pages read before joining are credited to the challenge. Verify target or balance effects before enabling completion-sensitive changes in ETB groups.

## Phase 4 · Profile, visible progress, and beta acceptance

Use the Telegram identity for the profile header. Add **Reading**, **Completed**, and **History** under Library. Include active and archived challenge records. Start with book, challenge, and date filtering and an accessible progress bar with page counts. Show a grouped member view inside each approved challenge. Include a reader's current position, pages logged today, and challenge goal. Keep Library, individual logs, and notes under the approved visibility policy. Add compact empty states with an action. Include personal-only reading in this release. Profile editing can follow.

Add newcomer and invite deep-link checks, visible pending and declined application states, a verified archive and recovery exercise, and migration checks with existing IDs and logs. Use pagination for long lists. Document each phase's acceptance results and test approved flows on `@lanbeb_test_bot` on phones before asking to merge.

**Exit check.** A new reader joins through an invite with a book already in progress, opens the same book in Library, saves a log, sees their challenge progress alongside another member, and finds that log after an owner archives the challenge. An unrelated user cannot open that reader's private history.
