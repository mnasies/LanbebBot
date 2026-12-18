import type { DbClient } from '../core/db';
import type { ReaderProfile, ReaderSettings } from '../mini-app/contracts';

export async function readerSettings(db: DbClient, id: number): Promise<ReaderSettings> {
  const row = await db.get<Omit<ReaderSettings, 'publicBooks'> & { publicBooks: number }>(
    `SELECT COALESCE(p.display_name,'') displayName, COALESCE(p.bio,'') bio,
       COALESCE(p.timezone,'Africa/Addis_Ababa') timezone, COALESCE(p.theme,'auto') theme,
       COALESCE(p.public_books,0) publicBooks, s.hour_eat reminderHour FROM users u
       LEFT JOIN reader_preferences p ON p.user_id=u.id
       LEFT JOIN mini_app_reminder_settings s ON s.user_id=u.id WHERE u.id=?`, [id]);
  if (!row) throw new Error('Account unavailable');
  return { ...row, publicBooks: Boolean(row.publicBooks) };
}

export async function saveSettings(db: DbClient, id: number, input: Record<string, unknown> | null) {
  const { displayName, bio, timezone, publicBooks, theme, reminderHour } = input ?? {};
  if (typeof displayName !== 'string' || displayName.length > 64 || typeof bio !== 'string' || bio.length > 240
    || typeof publicBooks !== 'boolean' || (theme !== 'auto' && theme !== 'light' && theme !== 'dark')
    || typeof timezone !== 'string' || timezone.length > 80 || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)*$/.test(timezone)
    || !(reminderHour === null || (typeof reminderHour === 'number' && Number.isInteger(reminderHour) && reminderHour >= 0 && reminderHour < 24))) return null;
  try { new Intl.DateTimeFormat('en', { timeZone: timezone }); } catch { return null; }
  await db.batch([
    { sql: `INSERT INTO reader_preferences(user_id,display_name,bio,timezone,theme,public_books) VALUES (?,?,?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET display_name=excluded.display_name,bio=excluded.bio,
      timezone=excluded.timezone,theme=excluded.theme,public_books=excluded.public_books`,
      params: [id,displayName.trim(),bio.trim(),timezone,theme,Number(publicBooks)] },
    { sql: `INSERT INTO mini_app_reminder_settings(user_id,hour_eat) VALUES (?,?)
      ON CONFLICT(user_id) DO UPDATE SET hour_eat=excluded.hour_eat,next_check=0`, params: [id,reminderHour] },
  ]);
  return readerSettings(db,id);
}

export async function publicProfile(db: DbClient, viewer: number, reader: number): Promise<ReaderProfile | null> {
  const profile = await db.get<Omit<ReaderProfile,'books'>>(
    `SELECT COALESCE(NULLIF(p.display_name,''),trim(u.first_name || ' ' || COALESCE(u.last_name,''))) name,
      COALESCE(p.bio,'') bio,u.username FROM users u LEFT JOIN reader_preferences p ON p.user_id=u.id WHERE u.id=?`, [reader]);
  if (!profile) return null;
  const books = await db.all<ReaderProfile['books'][number]>(
    `SELECT b.title,b.author,b.total_pages totalPages FROM library_books b
      LEFT JOIN reader_preferences p ON p.user_id=b.user_id WHERE b.user_id=? AND (
        p.public_books=1 OR EXISTS (SELECT 1 FROM commitments k
        JOIN memberships subject ON subject.id=k.membership_id AND subject.user_id=b.user_id AND subject.status='approved'
        JOIN memberships viewer ON viewer.challenge_id=subject.challenge_id AND viewer.status='approved'
        WHERE k.library_book_id=b.id AND viewer.user_id=?)) ORDER BY b.title COLLATE NOCASE,b.id`, [reader,viewer]);
  return { ...profile, books };
}
