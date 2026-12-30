import type { DbClient } from '../db';
import { todayEAT } from '../date';
import { lastClosedReadingDate, listFinalizedReadingDays } from './reading-days';

export interface Report {
  challenge_id:number;
  name:string;
  start_date:string;
  end_date:string|null;
  grace_period_days:number;
  title:string|null;
  chat_id:number|null;
  enabled:number;
  mode:'summary'|'encouraging'|'accountability';
  send_time:string;
  timezone:string;
  last_day:string|null;
}

export const reportQuery = `SELECT r.*,c.name,c.start_date,c.end_date,c.grace_period_days
  FROM group_reports r JOIN challenges c ON c.id=r.challenge_id`;

export async function connectGroup(db:DbClient, token:string, telegramId:number, chat:number, title:string) {
  const result = await db.run(`UPDATE group_reports SET chat_id=?,title=?,enabled=0,token=NULL,expires=NULL
    WHERE token=? AND expires>? AND challenge_id IN (
      SELECT c.id FROM challenges c JOIN users u ON u.id=c.owner_id
      WHERE u.telegram_id=? AND c.archived_on IS NULL AND c.status!='ended')`,
    [chat,title,token,Date.now(),telegramId]);
  return result.changes===1;
}

function escape(text:string) {
  return text.replace(/[\r\n]/g,' ').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
}

export async function renderReport(db:DbClient, group:Report, now:Date, bot?:string) {
  const today = todayEAT(now);
  const id = group.challenge_id;
  const rows = await db.all<{id:number;reader:number;name:string;goal:number;pages:number;total:number;private:number}>(`
    WITH books AS (
      SELECT b.membership_id,
        MIN(b.pages_per_day,MAX(0,b.total_pages-b.starting_page-
          COALESCE(SUM(CASE WHEN l.log_date<? THEN l.pages_read END),0))) goal,
        COALESCE(SUM(CASE WHEN l.log_date=? THEN l.pages_read END),0) pages
      FROM commitments b JOIN memberships m ON m.id=b.membership_id
      LEFT JOIN reading_logs l ON l.commitment_id=b.id AND l.log_date<=?
      WHERE m.challenge_id=? AND m.status='approved' AND date(b.created_at,'+3 hours')<=?
        AND (b.effective_on IS NULL OR b.effective_on<=?) AND (b.retired_on IS NULL OR b.retired_on>?)
      GROUP BY b.id
    )
    SELECT m.id,u.id reader,COALESCE(NULLIF(p.display_name,''),u.first_name) name,p.private_profile private,
      COALESCE(SUM(b.goal),0) goal,COALESCE(SUM(b.pages),0) pages,
      COALESCE((SELECT SUM(pages_read) FROM reading_logs WHERE membership_id=m.id AND log_date<=?),0) total
    FROM memberships m JOIN users u ON u.id=m.user_id LEFT JOIN reader_preferences p ON p.user_id=u.id
    LEFT JOIN books b ON b.membership_id=m.id WHERE m.challenge_id=? AND m.status='approved'
    GROUP BY m.id ORDER BY pages DESC,m.id`,[today,today,today,id,today,today,today,today,id]);
  const readers = rows.filter(r=>r.goal>0);
  const completed = readers.filter(r=>r.pages>=r.goal).length;
  const percent = Math.round(100*completed/(readers.length||1));
  const day = (date:string)=>1+(Date.parse(date)-Date.parse(group.start_date))/86400000;
  const format = bot ? escape : (s:string)=>s;
  const lines = [`📚 ${format(group.name)} · Day ${Math.max(1,day(today))}${group.end_date?'/'+day(group.end_date):''}`,
    today+' EAT', readers.length ? `🔥 ${completed} of ${readers.length} met today’s goal` : 'No reading targets today',
    '▰'.repeat(Math.round(percent/10))+'▱'.repeat(10-Math.round(percent/10))+' '+percent+'%',
    `📖 ${rows.reduce((n,r)=>n+r.pages,0)} pages today · ${rows.reduce((n,r)=>n+r.total,0)} overall`];
  if (group.mode!=='summary') {
    const through = lastClosedReadingDate(group.grace_period_days,now);
    const results = group.mode==='accountability'
      ? await listFinalizedReadingDays(db,id,through,undefined,rows.length) : [];
    const missed = new Map(results.filter(r=>r.date===through && r.outcome!=='met').map(r=>[r.membershipId,r]));
    const streaks = await db.all<{membership:number;days:number}>(`
      WITH dates AS (
        SELECT DISTINCT l.membership_id, l.log_date FROM reading_logs l
        JOIN memberships m ON m.id=l.membership_id
        WHERE m.challenge_id=? AND l.log_date<=? AND l.pages_read>0
      ), runs AS (
        SELECT membership_id,log_date,julianday(log_date)+ROW_NUMBER() OVER (
          PARTITION BY membership_id ORDER BY log_date DESC) series FROM dates
      )
      SELECT membership_id membership,COUNT(*) days FROM runs GROUP BY membership_id,series
      HAVING MAX(log_date)>=date(?,'-1 day')`,[id,today,today]);
    const streak = new Map(streaks.map(s=>[s.membership,s.days]));
    const visible = rows.filter(r=>!r.private);
    for (const row of visible) {
      const name = format(row.name.slice(0,48));
      const link = bot ? `<a href="https://t.me/${bot}?startapp=profile_${row.reader}">${name}</a>` : name;
      const result = missed.get(row.id);
      const days = streak.get(row.id);
      const status = !row.goal ? '📖' : row.pages>=row.goal ? '✅' : '⏳';
      lines.push(`${status} ${link} · ${row.pages}${row.goal?'/'+row.goal:''} pages`+(days ? ' 🔥 '+days : '')+
        (result ? ` · Missed ${through} (${result.penaltyBirr} ETB each)` : ''));
    }
  }
  lines.push('🌱 Every page counts. Keep reading together!');
  // Split only between readers so Telegram never receives broken markup.
  const chunks:string[] = [];
  let chunk = '';
  for (const line of lines) {
    if (chunk && chunk.length+line.length>3700) { chunks.push(chunk); chunk=''; }
    chunk += (chunk?'\n':'')+line;
  }
  return [...chunks,chunk];
}

export function localClock(now:Date, timeZone:string) {
  const date = new Intl.DateTimeFormat('en-CA',{timeZone}).format(now);
  const time = new Intl.DateTimeFormat('en-GB',{timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
  return {date,time};
}
