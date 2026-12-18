# Invite only Mini App beta

Use [@lanbeb_test_bot](https://t.me/lanbeb_test_bot) from a private Telegram chat. Open the Mini App from `/start`. Use test accounts and test challenges. Follow [the cutover guide](MINI_APP_CUTOVER.md) for the eventual production rollout.

| Check | What to verify on a phone |
| --- | --- |
| First visit | Today opens first. Add a personal edition, log pages, and reopen the app. Library shows the saved position. |
| Join by invite | An owner creates a private challenge and shares a link. A reader starts from a saved page and sees their pending request in Challenges. The owner reviews it from Notifications. |
| Reading and privacy | Log once privately and once for the challenge. Library shows both sources. The owner sees challenge credit and challenge notes. Test access from an unrelated account. |
| Ownership | Revoke a link after a reader previews it. Try to submit through the revoked link. Pause and resume the challenge, then archive and restore it. Check its dated history. |
| Penalties and grace | Repeat with an ETB challenge. Verify the deadline in East Africa Time. After grace and the next scheduled run, look for a zero-page notice in all approved members’ inboxes. Check the outcome and eligible recipients for a positive entry below goal. |
| Adjustment and departure | Correct a finalized outcome with a reason. Check the original figure, updated charge, and corrected notice. Leave and rejoin using a new invitation. Verify earlier credit and amounts. |

## Rollout and rollback

- `MINI_APP_FINALIZED_DAYS=true` gives newly created Mini App challenges the new rule and enables scheduled work. Existing challenges retain the legacy rule until a policy date is set for them.
- Before moving an existing group, preserve a D1 recovery point and compare prior amounts on a staging copy. Choose a prospective start date for the new rules and notices.
- To pause scheduled work, disable `MINI_APP_FINALIZED_DAYS` and remove its Cron Trigger. To restore data, first capture accepted writes and follow the recovery procedure in the cutover guide.
- Record the device, Telegram version, revision, and results in the tracker. Complete the phone walkthrough and invite only trial before public release.
