import type { MiniAppMemberDetails, MiniAppMemberProgress } from './contracts';
import { button, element } from './dom.js';
import { editionCover } from './book-art.js';

function todayLabel(pages: number, target: number, active: boolean) {
  if (active && target > 0) return `Today ${pages}/${target} pages`;
  return pages ? `Today ${pages} pages recorded` : 'No reading goal today';
}

function sharedPosition(book: MiniAppMemberDetails['books'][number]) {
  const position = Math.min(book.totalPages, (book.startingPage ?? 0) + book.pagesLogged);
  const bar = element('progress');
  bar.max = book.totalPages;
  bar.value = position;
  bar.setAttribute('aria-label', `${book.title}, challenge position ${position} of ${book.totalPages}`);
  const text = element('p', 'detail-state', `Page ${position} of ${book.totalPages} · ${book.pagesLogged} pages credited`);
  return [text, bar];
}

export function memberList({ members }: MiniAppMemberProgress, active: boolean, open: (id: number, name: string) => void, profile: (id: number) => void): HTMLElement {
  if (!members.length) return element('p', 'notice', 'There are no approved members yet.');
  const list = element('div', 'challenge-list');
  for (const member of members) {
    const row = element('article', 'reading-summary member-summary');
    const heading = element('h3');
    heading.append(button(member.name, () => profile(member.readerId), 'history-book-link'));
    row.append(heading,
      element('p', 'detail-state', todayLabel(member.todayPagesLogged, member.dailyTarget, active)));
    if (active) {
      for (const book of member.books) {
        const group = element('div', 'member-book');
        const text = element('div', 'book-card-text');
        text.append(element('h4', 'book-title', book.title), ...sharedPosition(book));
        group.append(editionCover(book.title), text);
        row.append(group);
      }
    }
    const reading = button('View reading', () => open(member.id, member.name), 'secondary-button');
    reading.setAttribute('aria-label', `View reading for ${member.name}`);
    row.append(reading);
    list.append(row);
  }
  return list;
}

export function memberDetails(data: MiniAppMemberDetails, active: boolean): DocumentFragment {
  const content = document.createDocumentFragment();
  content.append(
    element('p', 'detail-state', todayLabel(data.todayPagesLogged, data.dailyTarget, active)),
    element('h3', undefined, 'Committed books'),
  );
  if (!data.books.length) content.append(element('p', 'notice', 'No book commitments yet.'));
  for (const book of data.books) {
    const group = element('section', 'reading-summary edition-summary');
    const text = element('div', 'book-card-text');
    text.append(
      element('h4', 'book-title', book.title),
      ...sharedPosition(book),
      element('p', 'detail-state', `Pace: ${book.pagesPerDay} pages/day`),
    );
    group.append(editionCover(book.title), text);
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
