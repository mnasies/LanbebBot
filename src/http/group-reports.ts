import type { DbClient } from '../core/db';
import { localClock, renderReport, reportQuery, type Report } from '../core/services/group-reports';

export async function reportSettings(db:DbClient, id:number, owner:number, body:Record<string,unknown>|null, bot?:string) {
  const denied = {status:404,data:{error:'not_found'}};
  const invalid = {status:400,data:{error:'invalid_field'}};
  if (!await db.get('SELECT 1 FROM challenges WHERE id=? AND owner_id=? AND archived_on IS NULL',[id,owner])) return denied;
  const action = body?.['action'];
  if (action==='disconnect') await db.run('DELETE FROM group_reports WHERE challenge_id=?',[id]);
  await db.run('INSERT OR IGNORE INTO group_reports(challenge_id) VALUES (?)',[id]);
  let link:string|undefined;
  if (action==='connect') {
    if (!bot) return {status:503,data:{error:'app_unavailable'}};
    const token = crypto.randomUUID().replaceAll('-','');
    await db.run('UPDATE group_reports SET token=?,expires=? WHERE challenge_id=?',[token,Date.now()+600000,id]);
    link = `https://t.me/${bot}?startgroup=lanbeb_${token}`;
  }
  const row = await db.get<Report>(reportQuery+' WHERE c.id=?',[id]);
  if (!row) return denied;
  if (action==='save' || action==='preview') {
    const {mode,time,timezone,enabled} = body!;
    if ((mode!=='encouraging' && mode!=='accountability' && mode!=='summary')
      || typeof time!=='string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
      || typeof timezone!=='string' || timezone.length>80 || typeof enabled!=='boolean') return invalid;
    try { localClock(new Date(),timezone); } catch { return invalid; }
    if (action==='save') {
      if (!row.chat_id || row.chat_id!==body!['chat']) return invalid;
      const saved = await db.run(`UPDATE group_reports SET mode=?,send_time=?,timezone=?,enabled=?
        WHERE challenge_id=? AND chat_id=?`,[mode,time,timezone,Number(enabled),id,row.chat_id]);
      if (!saved.changes) return invalid;
    }
    Object.assign(row,{mode,send_time:time,timezone,enabled});
  } else if (action && action!=='connect' && action!=='disconnect') return invalid;
  return {status:200,data:{link,chat:row.chat_id,title:row.title,mode:row.mode,time:row.send_time,
    timezone:row.timezone,enabled:Boolean(row.enabled),preview:(await renderReport(db,row,new Date())).join('\n')}};
}
