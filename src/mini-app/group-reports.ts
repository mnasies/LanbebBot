import { button, element } from './dom.js';

export interface ReportSettings {
  title:string|null;
  chat:number|null;
  time:string;
  timezone:string;
  mode:string;
  enabled:boolean;
  link?:string;
  preview:string;
}

export function reportControls(state:ReportSettings, send:(data:object)=>Promise<ReportSettings>, reload:()=>void) {
  const form = element('form','challenge-form');
  const message = element('p','notice');
  message.hidden = true;
  message.setAttribute('role','status');
  const preview = element('pre','report-preview',state.preview);
  const enabled = element('input');
  enabled.type='checkbox';
  enabled.checked=state.enabled;
  const mode = element('select');
  mode.add(new Option('Summary only · anonymous totals','summary'));
  mode.add(new Option('Encouraging · individual progress','encouraging'));
  mode.add(new Option('Accountability · progress and penalties','accountability'));
  mode.value=state.mode;
  const time = element('input');
  time.type='time';
  time.required=true;
  time.value=state.time;
  const zone = element('input');
  zone.required=true;
  zone.value=state.timezone;
  const zones = element('datalist');
  zones.id='report-zones';
  zone.setAttribute('list',zones.id);
  const names = (Intl as typeof Intl & {supportedValuesOf?(key:string):string[]}).supportedValuesOf?.('timeZone') ?? [];
  for (const name of ['UTC','Africa/Addis_Ababa',...names]) zones.append(new Option(name));
  const linkArea = element('div','action-list');
  const status = element('h3',undefined,state.title ? state.title+(state.enabled?' · Enabled':' · Paused') : 'Connect Telegram group');
  function field(label:string,input:HTMLElement) {
    const wrap = element('label','form-field',label);
    wrap.append(input);
    form.append(wrap);
  }
  let busy=false;
  async function run(action:string) {
    if (busy) return;
    busy=true;
    message.hidden=true;
    try {
      const result = await send({action,chat:state.chat,mode:mode.value,time:time.value,timezone:zone.value.trim(),enabled:enabled.checked});
      if (result.link) {
        const link = element('a','secondary-button','Choose group in Telegram');
        link.href=result.link;
        const code = element('code',undefined,'/connect@'+link.pathname.slice(1)+' '+new URL(result.link).searchParams.get('startgroup'));
        linkArea.replaceChildren(link,element('p','detail-state','Already added the bot? Send this command in the group within 10 minutes.'),code,
          button('Refresh connection',reload,'secondary-button'));
      } else if (action==='disconnect') reload();
      else {
        preview.textContent=result.preview;
        if (action==='save') {
          status.textContent=result.title+(result.enabled?' · Enabled':' · Paused');
          message.textContent='Report settings saved.';
          message.hidden=false;
        }
      }
    } catch {
      message.hidden=false;
      message.textContent='Unable to update reports. Check the time, timezone and connection, then try again.';
    } finally { busy=false; }
  }
  form.append(status,element('p','detail-state','Connect a group you administer. After adding the bot, refresh here to enable reports.'),
    button(state.chat?'Change group':'Create connection link',()=>run('connect'),'secondary-button'),linkArea);
  if (state.chat) {
    const disconnect = button('Disconnect group',()=>{
      disconnect.replaceWith(button('Confirm disconnect',()=>run('disconnect'),'secondary-button'));
    },'back-button');
    form.append(disconnect);
  }
  field('Report style',mode);
  field('Daily delivery',time);
  field('Delivery timezone',zone);
  form.append(zones,element('p','detail-state','Reading dates follow East Africa Time. Delivery runs every five minutes. Named reports share progress with the entire group. Accountability also shows finalized misses and penalties. Private readers count only in totals.'),
    button('Preview report',()=>run('preview'),'secondary-button'),preview);
  if (state.chat) {
    field('Enable daily reports and /report',enabled);
    const save = element('button','primary-button','Save settings');
    save.type='submit';
    form.append(save);
  }
  form.append(message);
  form.onsubmit=e=>{e.preventDefault();if(state.chat) void run('save')};
  return form;
}
