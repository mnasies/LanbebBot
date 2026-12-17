import { button, element } from './dom.js';

export interface Inbox {
  notices: Array<{
    id: number;
    kind: 'missed' | 'reminder' | 'request' | 'approved' | 'rejected' | 'pause' | 'resume' | 'end';
    challengeId: number;
    challengeName: string;
    memberName: string | null;
    date: string;
    read: boolean;
    corrected: boolean;
  }>;
  next: number | null;
  reminderHour: number | null;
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
    case 'reminder': return 'Your reading goal is still open';
  }
}

export function noticeCards(data: Inbox, open: (notice: Inbox['notices'][number]) => void) {
  const list = element('div', 'challenge-list');
  if (!data.notices.length) list.append(element('p', 'notice', 'You have no notifications here yet.'));
  for (const notice of data.notices) {
    const card = button('', () => open(notice), 'challenge-card');
    card.append(element('span', 'challenge-name', noticeTitle(notice)),
      element('span', 'challenge-meta', `${notice.challengeName} · ${notice.date} (EAT)`));
    if (!notice.read) card.append(element('span', 'status-pill', 'New'));
    list.append(card);
  }
  return list;
}

export function reminderForm(hour: number | null) {
  const form = element('form', 'challenge-form');
  const label = element('label', 'form-field', 'Daily reading reminder (EAT)');
  const select = element('select');
  for (let index = -1; index <= 23; index++) {
    const option = element('option', undefined, index < 0 ? 'Off' : `${String(index).padStart(2, '0')}:00`);
    option.value = String(index);
    select.append(option);
  }
  select.value = String(hour ?? -1);
  label.append(select);
  form.append(label, element('p', 'detail-state', 'Reminders appear here when you still have a challenge goal to meet.'));
  return { form, value: () => select.value === '-1' ? null : Number(select.value) };
}
