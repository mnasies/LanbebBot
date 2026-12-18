# Reading Stats and reminders

## Phase 1 · Reading Stats

- Put **Reading Stats** inside Library. Keep Today and the bottom navigation as they are. Add a challenge statistics link inside Members & Reading for approved members.
- Summarize recorded pages over the last 12, 26, or 52 weeks. Show a contribution calendar with one cell per East Africa Time day, a weekly pages chart, total pages, reading days, average pages per reading day, and longest streak in the selected period. Let readers inspect exact values using keyboard, touch, or an optional daily table.
- Keep personal statistics private. Let the reader filter their activity by personal reading or a challenge. Show challenge credited pages only in shared statistics. Starting pages indicate where a book began and contribute no new reading activity.
- Verify privacy, dates at midnight in EAT, empty and zero-page activity, filters and aggregate totals on synthetic data. Verify the charts at phone width in both themes. Commit the service and UI separately and push the phase.

## Phase 2 · Pending reading reminders

- Keep the existing opt-in and EAT hour in Notifications. At the chosen hour, surface open reminders for today. Surface a second chance for yesterday while the date is eligible and its grace window is still open. For readers without an eligible challenge on that date, check standalone Library books and allow a one-day catch-up window.
- Keep each reminder actionable until a positive entry is saved for the matching day and destination. Opening a reminder does not dismiss it. A positive entry below a challenge target closes the logging reminder. The challenge outcome still shows the shortfall. Zero pages, missing entries, closed dates, and paused or ineligible days follow their own rules.
- Link each reminder to that date in the correct editor. Show the active count near Notifications on Today. Use short original messages that rotate by date, including distinct copy for a second chance. Keep inbox history for group and ownership notices. Refresh the open reminders when the Mini App loads Today or Notifications.
- Verify the chosen hour, yesterday across EAT midnight, grace expiration, zero pages versus positive entries, edits, multiple sources, opt-out, and the exact date in the editor. Commit each unit, push the phase, then deploy the final revision to the isolated test Worker.
