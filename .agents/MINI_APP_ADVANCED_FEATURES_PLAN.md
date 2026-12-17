# Advanced Mini App implementation plan

The basic release ends with an isolated Telegram staging deploy. All new features below are used in the Mini App. The production Worker and its D1 database require a separate merge and rollout decision. Use the existing feature branch, commit by logical change, run the checks for each phase, and deploy each verified phase to the test bot.

## Phase A · Finalized days, balances, and notifications

1. Convert each challenge date and grace period into an exact East Africa Time cutoff. Select eligible commitments and apply the final page cap. Allow a late joiner their first full eligible day. Store the goal, pages, outcome, penalty and rule version when the day closes.
2. Begin with new staging challenges. Preserve the legacy calculation before the policy start date. Charge only for dates when both members were eligible, and show the date, recorded pages, target, and recipients. Keep the original result when an owner records an adjustment with a reason.
3. Create a notice in the same database batch as a zero-page result. Include the member who missed the day in the recipients. Notify on membership requests and decisions and challenge activity. Keep notifications and optional daily reminders in the Mini App inbox. Recheck access on read and suppress a reminder when the target is met.
4. Use a bounded scheduled Worker run and make local calls use the same functions with a supplied clock. Keep rollout disabled unless expressly configured for the environment. [Cloudflare scheduled Workers](https://developers.cloudflare.com/workers/configuration/cron-triggers/) · [D1 transactions](https://developers.cloudflare.com/d1/worker-api/d1-database/)

**Stage check.** Test the cutoff, grace, absent and zero entries, below target, late joins, completion, concurrent finalization, owner adjustments, zero and positive penalties, and notice deduplication. Verify SQLite, local D1, a scheduled run, and the staging asset and webhook checks.

## Phase B · Invite and membership controls

1. Let owners set invite expiry and use limits, list their invites, and revoke a link. Prevent a revoked or exhausted link from accepting a request, including if it was previewed earlier.
2. Let readers withdraw pending applications and leave, and let owners remove a member. Keep dated periods of participation so a departure or rejoin preserves prior books and obligations. Use the new day rules for groups created under the policy. Keep archive and restore available to owners.
3. Enable ETB challenge lifecycle and book changes only where dated eligibility and finalized balances can handle them. Give the reader an explicit effective date.

**Stage check.** Verify revoked links, competing joins, withdrawal versus approval, departure versus a log write, and rejoining with preserved records. Compare amounts before and after lifecycle changes. Test on both local databases and stage the verified revision.

## Phase C · Beta readiness

1. Rehearse the upgrade and restore from an older SQLite snapshot. Compare challenge, membership, book and log identities, and carry-in amounts across the cutoff. Verify old chat continues to open the same records.
2. Exercise a penalty-free challenge and an ETB challenge with synthetic readers. Review the invite, daily log, balance details, notifications, archive, and recovery flows at phone widths.
3. Provide a short staging review guide and define rollout and rollback controls. Opening public discovery and enabling the policy for existing production groups depend on live beta results and the production release decision.

**Stage check.** Record fixture and staging results, the physical Telegram checks still pending, and any differences found when comparing legacy balances.
