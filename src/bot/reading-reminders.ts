import { GrammyError, type Api } from 'grammy';
import type { DbClient } from '../core/db';
import { addDays } from '../core/date';
import { listReadingReminders } from '../core/services/reading-reminders';
import { readingButtons } from './keyboards';

type Schedule = { id: number; chat: number; timezone: string; hour: number; next: number };

const prompts = [
  'Your bookmark is holding your place in',
  'A few quiet pages? Pick up',
  'Find out what happens next in',
  'Make a little room for one more chapter of',
  'Your next page is waiting in',
];

function localClock(zone: string) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  });
  return (ms: number) => {
    const parts = Object.fromEntries(formatter.formatToParts(ms).map(p => [p.type, p.value]));
    return { date: `${parts['year']}-${parts['month']}-${parts['day']}`, hour: Number(parts['hour']) };
  };
}

// Resolve the next wall-clock hour across fractional UTC offsets and DST transitions.
function nextHour(now: number, clock: ReturnType<typeof localClock>, date: string, hour: number) {
  let low = Math.floor(now / 60000), high = low + 48 * 60;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const local = clock(mid * 60000);
    if (local.date > date || (local.date === date && local.hour >= hour)) high = mid;
    else low = mid + 1;
  }
  return high * 60000;
}

export async function deliverReadingReminders(db: DbClient, api: Pick<Api,'sendMessage'>, appUrl: string, now = new Date()) {
  const time = now.getTime();
  const schedules = await db.all<Schedule>(
    `SELECT s.user_id id,u.telegram_id chat,COALESCE(p.timezone,'Africa/Addis_Ababa') timezone,
       s.hour_eat hour,s.next_check AS [next] FROM mini_app_reminder_settings s
       JOIN users u ON u.id=s.user_id LEFT JOIN reader_preferences p ON p.user_id=u.id
       WHERE s.hour_eat IS NOT NULL AND s.next_check<=? ORDER BY s.next_check,s.user_id LIMIT 8`, [time]);
  for (const row of schedules) {
    const clock = localClock(row.timezone);
    const local = clock(time);
    const next = nextHour(time, clock, local.hour < row.hour ? local.date : addDays(local.date, 1), row.hour);
    const lease = time + 10 * 60000;
    const claimed = await db.run(`UPDATE mini_app_reminder_settings SET next_check=?
      WHERE user_id=? AND next_check=? AND hour_eat=?`, [lease,row.id,row.next,row.hour]);
    if (!claimed.changes) continue;
    let nextCheck = next;
    if (local.hour === row.hour || (row.next > 0 && clock(row.next).date === local.date && local.hour > row.hour)) {
      const reminders = await listReadingReminders(db, row.id, now);
      const item = reminders.find(r => r.relative === 'today');
      if (item) {
        const once = await db.run(`INSERT OR IGNORE INTO telegram_reading_reminders(user_id,local_date)
          SELECT ?,? WHERE EXISTS (SELECT 1 FROM mini_app_reminder_settings WHERE user_id=? AND next_check=? AND hour_eat=?)`,
          [row.id, local.date, row.id, lease, row.hour]);
        if (once.changes) {
          const index = Math.floor(Date.parse(local.date) / 86400000) + row.id;
          try {
            await api.sendMessage(row.chat, `${prompts[index % prompts.length]} “${item.bookTitle}”.`, {
              reply_markup: readingButtons(appUrl, item.challengeId ?? 0, item.bookId, item.date),
            });
          } catch (error) {
            // Retry explicit temporary rejections. A lost response may already have delivered.
            if (error instanceof GrammyError && (error.error_code === 429 || error.error_code >= 500)) {
              await db.run('DELETE FROM telegram_reading_reminders WHERE user_id=? AND local_date=?', [row.id,local.date]);
              nextCheck = time + Math.max(60, error.parameters.retry_after ?? 300) * 1000;
            } else if (error instanceof GrammyError && (error.error_code === 403 || error.description.includes('chat not found'))) {
              await db.run('UPDATE mini_app_reminder_settings SET hour_eat=NULL WHERE user_id=? AND next_check=?', [row.id,lease]);
            } else console.error('[Lanbeb] Reminder delivery could not be confirmed.');
          }
        }
      }
    }
    await db.run('UPDATE mini_app_reminder_settings SET next_check=? WHERE user_id=? AND next_check=?', [nextCheck,row.id,lease]);
  }
}
