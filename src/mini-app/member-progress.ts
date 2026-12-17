import type { MiniAppMemberDetails, MiniAppMemberProgress } from './contracts';
import { button, element } from './dom.js';

export function memberList({ members }: MiniAppMemberProgress, open: (id: number, name: string) => void): HTMLElement {
  if (!members.length) return element('p', 'notice', 'There are no approved members yet.');
  const list = element('div', 'challenge-list');
  for (const member of members) {
    const row = button('', () => open(member.id, member.name), 'challenge-card');
    row.append(
      element('span', 'challenge-name', member.name),
      element('span', 'challenge-meta', `Today ${member.todayPagesLogged}/${member.dailyTarget} pages`),
    );
    list.append(row);
  }
  return list;
}

export function memberDetails(data: MiniAppMemberDetails): DocumentFragment {
  const content = document.createDocumentFragment();
  content.append(
    element('p', 'detail-state', `Today ${data.todayPagesLogged}/${data.dailyTarget} pages`),
    element('h3', undefined, 'Committed books'),
  );
  if (!data.books.length) content.append(element('p', 'notice', 'No book commitments yet.'));
  for (const book of data.books) {
    const group = element('section', 'reading-summary');
    const bar = element('progress');
    bar.max = 100;
    bar.value = book.percentComplete;
    bar.setAttribute('aria-label', `${book.title} progress`);
    const position = Math.min(book.totalPages, (book.startingPage ?? 0) + book.pagesLogged);
    group.append(
      element('h4', undefined, book.title),
      element('p', 'detail-state', `${position}/${book.totalPages} pages · ${book.percentComplete}% challenge progress`),
      bar,
      element('p', 'detail-state', `Pace: ${book.pagesPerDay} pages/day`),
    );
    if (book.startingPage) group.append(element('p', 'detail-state', `${book.pagesLogged} pages credited to this challenge`));
    content.append(group);
  }
  content.append(element('h3', undefined, 'Recent reading logs'));
  if (!data.recentLogs.length) content.append(element('p', 'notice', 'No reading logs yet.'));
  for (const log of data.recentLogs) {
    const group = element('section', 'reading-summary');
    group.append(
      element('h4', undefined, log.bookTitle),
      element('p', 'detail-state', `${log.date} (EAT) · ${log.pagesRead} pages`),
    );
    if (log.note) group.append(element('p', 'notice', log.note));
    content.append(group);
  }
  return content;
}
