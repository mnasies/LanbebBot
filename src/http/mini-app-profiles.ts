import { todayEAT, addDays } from '../core/date';
import type { DbClient } from '../core/db';
import type { ReaderProfile, ReaderSettings } from '../mini-app/contracts';

export async function readerSettings(db: DbClient, id: number): Promise<ReaderSettings> {
  const row = await db.get<Omit<ReaderSettings, 'publicBooks'|'privateProfile'> & { publicBooks: number; privateProfile:number }>(
    `SELECT COALESCE(p.display_name,'') displayName, COALESCE(p.bio,'') bio,
       COALESCE(p.timezone,'Africa/Addis_Ababa') timezone, COALESCE(p.theme,'auto') theme,
       COALESCE(p.public_books,0) publicBooks, COALESCE(p.private_profile,0) privateProfile,
       COALESCE(p.cover,'berry') cover, s.hour_eat reminderHour FROM users u
       LEFT JOIN reader_preferences p ON p.user_id=u.id
       LEFT JOIN mini_app_reminder_settings s ON s.user_id=u.id WHERE u.id=?`, [id]);
  if (!row) throw new Error('Account unavailable');
  return { ...row, privateProfile: Boolean(row.privateProfile), publicBooks: Boolean(row.publicBooks) };
}

export async function saveSettings(db: DbClient, id: number, input: Record<string, unknown> | null) {
  const { displayName, bio, timezone, publicBooks, theme, reminderHour } = input ?? {};
  if (typeof displayName !== 'string' || displayName.length > 64 || typeof bio !== 'string' || bio.length > 240
    || typeof publicBooks !== 'boolean' || (theme !== 'auto' && theme !== 'light' && theme !== 'dark')
    || typeof timezone !== 'string' || timezone.length > 80 || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)*$/.test(timezone)
    || !(reminderHour === null || (typeof reminderHour === 'number' && Number.isInteger(reminderHour) && reminderHour >= 0 && reminderHour < 24))) return null;
  try { new Intl.DateTimeFormat('en', { timeZone: timezone }); } catch { return null; }
  const { privateProfile, cover } = input ?? {};
  if ((privateProfile !== undefined && typeof privateProfile !== 'boolean')
    || (cover !== undefined && !['berry','forest','ocean'].includes(String(cover))) || Array.isArray(cover)) return null;
  await db.batch([
    { sql: `INSERT INTO reader_preferences(user_id,display_name,bio,timezone,theme,public_books) VALUES (?,?,?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET display_name=excluded.display_name,bio=excluded.bio,
      timezone=excluded.timezone,theme=excluded.theme,public_books=excluded.public_books`,
      params: [id,displayName.trim(),bio.trim(),timezone,theme,Number(publicBooks)] },
    { sql: `UPDATE reader_preferences SET private_profile=COALESCE(?,private_profile),
      cover=COALESCE(?,cover) WHERE user_id=?`,
      params:[privateProfile === undefined ? null : Number(privateProfile),cover ?? null,id] },
    { sql: `INSERT INTO mini_app_reminder_settings(user_id,hour_eat) VALUES (?,?)
      ON CONFLICT(user_id) DO UPDATE SET hour_eat=excluded.hour_eat,next_check=0`, params: [id,reminderHour] },
  ]);
  return readerSettings(db,id);
}

export async function publicProfile(db: DbClient, viewer: number, reader: number): Promise<ReaderProfile | null> {
  const profile = await db.get<Pick<ReaderProfile,'name'|'bio'|'username'|'cover'|'avatar'|'joined'>>(
    `SELECT COALESCE(NULLIF(p.display_name,''),trim(u.first_name || ' ' || COALESCE(u.last_name,''))) name,
      COALESCE(p.bio,'') bio,u.username,u.avatar,substr(u.created_at,1,10) joined,
      COALESCE(p.cover,'berry') cover FROM users u LEFT JOIN reader_preferences p ON p.user_id=u.id WHERE u.id=? AND (COALESCE(p.private_profile,0)=0 OR u.id=?)`, [reader,viewer]);
  if (!profile) return null;
  const books = await db.all<ReaderProfile['books'][number]>(
    `SELECT b.title,b.author,b.position,b.total_pages totalPages FROM library_book_progress b
      LEFT JOIN reader_preferences p ON p.user_id=b.user_id WHERE b.user_id=? AND b.archived=0 AND (
        b.user_id=? OR p.public_books=1 OR EXISTS (SELECT 1 FROM commitments k
        JOIN memberships subject ON subject.id=k.membership_id AND subject.user_id=b.user_id AND subject.status='approved'
        JOIN memberships viewer ON viewer.challenge_id=subject.challenge_id AND viewer.status='approved'
        WHERE k.library_book_id=b.id AND viewer.user_id=?)) ORDER BY b.title COLLATE NOCASE,b.id`, [reader,viewer,viewer]);
  const today = todayEAT();
  const activity = await db.all<{date:string;pages:number}>(`
    SELECT log_date date,SUM(pages_read) pages FROM (
      SELECT log_date,pages_read FROM personal_reading_logs l JOIN library_books b ON b.id=l.book_id WHERE b.user_id=?
      UNION ALL SELECT log_date,pages_read FROM reading_logs l JOIN memberships m ON m.id=l.membership_id WHERE m.user_id=?
    ) WHERE log_date<=? GROUP BY log_date HAVING SUM(pages_read)>0 ORDER BY log_date DESC`,[reader,reader,today]);
  const challenges = await db.all<ReaderProfile['challenges'][number]>(`
    SELECT c.id,c.name,c.status,c.start_date startDate,c.end_date endDate,
      (SELECT COALESCE(SUM(pages_read),0) FROM reading_logs WHERE membership_id=m.id) pages,
      (SELECT COUNT(DISTINCT log_date) FROM reading_logs WHERE membership_id=m.id AND pages_read>0) readingDays,
      (c.status='ended' OR c.archived_on IS NOT NULL OR COALESCE(c.end_date<?,0)) done
    FROM challenges c JOIN memberships m ON m.challenge_id=c.id WHERE m.user_id=? AND m.status='approved'
    AND (c.visibility='public' OR EXISTS(SELECT 1 FROM memberships v WHERE v.challenge_id=c.id AND v.user_id=? AND v.status='approved'))
    ORDER BY done,c.id DESC`,[today,reader,viewer]);
  const totals = await db.get<{finished:number;leader:number;finisher:number}>(`
    SELECT COUNT(*) finished,EXISTS(SELECT 1 FROM challenges WHERE owner_id=?) leader,
      EXISTS(SELECT 1 FROM memberships m JOIN challenges c ON c.id=m.challenge_id
        WHERE m.user_id=? AND m.status='approved' AND (c.status='ended' OR c.end_date<?)) finisher
    FROM library_book_progress WHERE user_id=? AND position>=total_pages`,[reader,reader,today,reader]);
  const pages = activity.reduce((sum,d)=>sum+d.pages,0);
  const finished = totals?.finished ?? 0;
  let streak = 0, longest = 0, run = 0;
  for (const [i,d] of activity.entries()) {
    run = activity[i-1]?.date === addDays(d.date,1) ? run+1 : 1;
    longest = Math.max(longest,run);
    if (run === i+1 && activity[0]!.date >= addDays(today,-1)) streak = run;
  }
  const perfect = await db.get(`
    SELECT f.challenge_id FROM finalized_reading_days f
    JOIN memberships m ON m.id=f.membership_id JOIN challenges c ON c.id=f.challenge_id
    JOIN reading_day_policy p ON p.challenge_id=c.id
    LEFT JOIN reading_day_adjustments a ON a.id=(SELECT MAX(id) FROM reading_day_adjustments
      WHERE membership_id=m.id AND reading_date=f.reading_date)
    WHERE m.user_id=? AND m.status='approved' AND c.end_date<? AND p.next_date>c.end_date
      AND p.first_date<=c.start_date
    GROUP BY f.challenge_id HAVING MIN(COALESCE(a.pages,f.pages)>=f.goal)=1 LIMIT 1`,[reader,today]);
  const badges = [
    perfect && '🎯 Perfect Run',
    pages && '🌱 First Step', longest>=7 && '🔥 On Fire', longest>=30 && '💎 Unstoppable',
    finished>=10 && '📚 Bookworm', pages>=1000 && '📖 Thousand Pages',
    totals?.leader && '👑 Community Builder', totals?.finisher && '🏆 Finisher',
  ].filter((b): b is string => typeof b==='string');
  const days = activity.filter(d=>d.date>=addDays(today,-83));
  return { ...profile, today, books, challenges, pages, finished, streak, badges, days };
}
