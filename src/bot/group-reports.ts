import { InlineKeyboard, type Api, type Bot } from 'grammy';
import type { BotContext } from './session';
import type { DbClient } from '../core/db';
import { todayEAT } from '../core/date';
import { connectGroup, localClock, renderReport, reportQuery, type Report } from '../core/services/group-reports';

type Sender = Pick<Api,'getMe'|'sendMessage'>;

export async function deliverGroupReports(db:DbClient, api:Sender, now=new Date(), chat?:number) {
  const today = todayEAT(now);
  const groups = await db.all<Report>(reportQuery+`
    WHERE r.enabled=1 AND r.chat_id IS NOT NULL AND c.status='active' AND c.archived_on IS NULL
    AND c.start_date<=? AND (c.end_date IS NULL OR c.end_date>=?) AND (? IS NULL OR r.chat_id=?)`,
    [today,today,chat??null,chat??null]);
  let bot:string|undefined;
  let sent = 0;
  for (const group of groups) {
    const id = group.challenge_id;
    const {date,time} = localClock(now,group.timezone);
    if (!chat && (time<group.send_time || group.last_day===date)) continue;
    const claim = chat
      ? await db.run('UPDATE group_reports SET last_manual=? WHERE challenge_id=? AND last_manual<? AND enabled=1 AND chat_id=? AND mode=?',
        [now.getTime(),id,now.getTime()-60000,chat,group.mode])
      : await db.run(`UPDATE group_reports SET last_day=? WHERE challenge_id=? AND last_day IS ?
        AND enabled=1 AND chat_id=? AND mode=? AND timezone=? AND send_time=?`,
        [date,id,group.last_day,group.chat_id,group.mode,group.timezone,group.send_time]);
    if (!claim.changes) continue;
    let posted = false;
    try {
      bot ??= (await api.getMe()).username;
      const chunks = await renderReport(db,group,now,bot);
      const keyboard = new InlineKeyboard().url('Open challenge',`https://t.me/${bot}?startapp=challenge_${id}`)
        .url('Log reading',`https://t.me/${bot}?startapp=log_${id}`);
      for (const chunk of chunks) {
        await api.sendMessage(group.chat_id!,chunk,{parse_mode:'HTML',link_preview_options:{is_disabled:true},reply_markup:keyboard});
        posted = true;
      }
      sent++;
    } catch {
      if (!chat && !posted) await db.run('UPDATE group_reports SET last_day=? WHERE challenge_id=? AND last_day=?',
        [group.last_day,id,date]);
      console.error('Telegram group report failed for challenge',id);
    }
  }
  return sent;
}

export function registerGroupReports(bot:Bot<BotContext>, db:DbClient) {
  const groups = bot.chatType(['group','supergroup']);
  groups.command(['start','connect'],async (ctx,next)=>{
    const token = /^lanbeb_([a-f0-9]{32})$/.exec(ctx.match.trim())?.[1];
    if (!token) return next();
    const admins = await ctx.getChatAdministrators();
    if (!admins.some(admin=>admin.user.id===ctx.from.id)) {
      await ctx.reply('The challenge owner must be a group administrator to connect Lanbeb.');
      return;
    }
    const connected = await connectGroup(db,token,ctx.from.id,ctx.chat.id,ctx.chat.title);
    await ctx.reply(connected ? 'Group connected. Return to Lanbeb to preview and enable daily reports.'
      : 'This link expired or belongs to another reader. Create a new link in Manage challenge.');
  });
  groups.command('report',async ctx=>{
    if (!await deliverGroupReports(db,ctx.api,new Date(),ctx.chat.id)) {
      await ctx.reply('No active reports are available right now. Allow a minute between requests.');
    }
  });
  groups.on('my_chat_member',async ctx=>{
    if (['left','kicked'].includes(ctx.myChatMember.new_chat_member.status)) {
      await db.run('DELETE FROM group_reports WHERE chat_id=?',[ctx.chat.id]);
    }
  });
}
