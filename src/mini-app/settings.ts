import type { ReaderSettings } from './contracts';
import { element } from './dom.js';

export function settingsForm(settings: ReaderSettings, telegramName: string) {
  const form = element('form', 'challenge-form');
  function field(label: string, input: HTMLElement) {
    const wrapper = element('label', 'form-field', label);
    wrapper.append(input);
    form.append(wrapper);
  }
  function choice(label: string, options: Array<[string, string]>, current: string) {
    const select = element('select');
    for (const [value, caption] of options) select.add(new Option(caption, value));
    select.value = current;
    field(label, select);
    return select;
  }
  const name = element('input');
  name.maxLength = 64;
  name.placeholder = telegramName;
  name.value = settings.displayName;
  field('Display name', name);
  const bio = element('textarea');
  bio.maxLength = 240;
  bio.value = settings.bio;
  field('Public bio', bio);
  const privacy = choice('Reader profile', [['public','Everyone on Lanbeb'],['private','Only me']], settings.privateProfile?'private':'public');
  const cover = choice('Cover', [['berry','Berry'],['forest','Forest'],['ocean','Ocean']],settings.cover);
  const activity = choice('Reading calendar', [['private','Only me'],['public','Profile visitors']],settings.publicActivity?'public':'private');
  const visibility = choice('Who can see your books?', [
    ['private', 'Shared challenge members only'], ['public', 'Everyone on Lanbeb'],
  ], settings.publicBooks ? 'public' : 'private');
  form.append(element('p', 'detail-state', 'Challenge members can always see the books you share in that challenge. Personal notes stay private.'));
  const theme = choice('Theme', [['auto','Follow Telegram'],['light','Light'],['dark','Dark']], settings.theme);
  const zone = element('input');
  zone.required = true;
  zone.setAttribute('list', 'timezones');
  zone.value = settings.timezone;
  field('Time zone', zone);
  const list = element('datalist');
  list.id = 'timezones';
  const zones = (Intl as typeof Intl & { supportedValuesOf?(key: string): string[] }).supportedValuesOf?.('timeZone') ?? [];
  for (const value of new Set(['UTC', 'Africa/Addis_Ababa', settings.timezone, ...zones])) list.append(new Option(value));
  form.append(list);
  const hours: Array<[string,string]> = [['off', 'Off']];
  for (let hour = 0; hour < 24; hour++) hours.push([String(hour), String(hour).padStart(2,'0') + ':00']);
  const reminder = choice('Daily Telegram reminder', hours, String(settings.reminderHour ?? 'off'));
  form.append(element('p', 'detail-state', 'Reminders use your local time. Shared reading dates and challenge deadlines use East Africa Time.'));
  return { form, values: () => ({
    privateProfile: privacy.value==='private', publicActivity: activity.value==='public', cover:cover.value,
    displayName: name.value, bio: bio.value, publicBooks: visibility.value === 'public',
    theme: theme.value, timezone: zone.value.trim(), reminderHour: reminder.value === 'off' ? null : Number(reminder.value),
  }) };
}
