import { button, element } from './dom.js';
import type { MiniAppReadingReminder } from './contracts';

export interface Inbox {
  notices: Array<{
    id: number;
    kind: 'missed' | 'request' | 'approved' | 'rejected' | 'pause' | 'resume' | 'end';
    challengeId: number;
    challengeName: string;
    readerId:number|null;
    memberName: string | null;
    date: string;
    read: boolean;
    corrected: boolean;
  }>;
  next: number | null;
  reminderHour: number | null;
  reminders: MiniAppReadingReminder[];
}

function noticeTitle(item: Inbox['notices'][number]): string {
  switch (item.kind) {
    case 'missed': return item.corrected ? `${item.memberName ?? 'A member'}’s reading result was corrected`
      : `${item.memberName ?? 'A member'} recorded no reading`;
    case 'request': return `${item.memberName ?? 'A reader'} requested to join`;
    case 'approved': return 'Your application was approved';
    case 'rejected': return 'Your application was declined';
    case 'pause': return 'Challenge paused';
    case 'resume': return 'Challenge resumed';
    case 'end': return 'Challenge ended';
  }
}

export function noticeCards(data: Inbox, profile:(id:number)=>void, open: (notice: Inbox['notices'][number]) => void) {
  const list = element('div', 'challenge-list');
  if (!data.notices.length) list.append(element('p', 'notice',
    data.reminders.length ? 'No other notifications yet.' : 'You have no notifications here yet.'));
  for (const notice of data.notices) {
    const card = button('', () => open(notice), 'challenge-card');
    let title = noticeTitle(notice);
    if (notice.readerId && notice.memberName && title.startsWith(notice.memberName)) {
      list.append(button(notice.memberName,()=>profile(notice.readerId!),'history-book-link'));
      title = title.slice(notice.memberName.length).replace(/^’s /,'').trim();
    }
    card.append(element('span', 'challenge-name', title),
      element('span', 'challenge-meta', `${notice.challengeName} · ${notice.date} (EAT)`));
    if (!notice.read) card.append(element('span', 'status-pill', 'New'));
    list.append(card);
  }
  return list;
}

const todayPrompts = [
  'Your bookmark called. It misses you.',
  'One more page is a perfectly good plot twist.',
  'The good part might be on the next page.',
  'Sneak in a few pages before the credits roll on today.',
  'Your book has been holding your place.',
  'Even a short chapter counts as a good detour.',
];
const catchUpPrompts = [
  'Yesterday left a loose end. You can still tie it up.',
  'Read yesterday? Give those pages their moment.',
  'Yesterday’s chapter gets one more chance.',
  'The day turned. Your pages can still make the record.',
];

export function reminderCards(reminders: MiniAppReadingReminder[], open: (item: MiniAppReadingReminder) => void) {
  const list = element('section', 'reading-reminders');
  if (!reminders.length) return list;
  list.append(element('h3', undefined, 'Reading reminders'));
  for (const item of reminders) {
    const yesterday = item.relative === 'yesterday';
    const prompts = yesterday ? catchUpPrompts : todayPrompts;
    const index = Math.floor(Date.parse(item.date + 'T00:00:00Z') / 86_400_000) + item.bookId;
    const card = element('article', 'reading-summary reminder-card');
    card.append(element('p', 'reminder-context', `${yesterday ? 'Yesterday' : 'Today'} · ${item.date} (EAT)`),
      element('h4', undefined, prompts[((index % prompts.length) + prompts.length) % prompts.length]),
      element('p', 'detail-state', item.challengeName ?? item.bookTitle),
      button(yesterday ? 'Log yesterday’s reading' : 'Log today’s reading', () => open(item), 'primary-button'));
    list.append(card);
  }
  return list;
}

