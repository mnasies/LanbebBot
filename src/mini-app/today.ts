import type { MiniAppToday, MiniAppTodayChallenge } from './contracts';
import { button, element } from './dom.js';

interface TodayActions {
  open(challenge: MiniAppTodayChallenge): void;
  log(challenge: MiniAppTodayChallenge, bookId: number): void;
  history(): void;
  browse(): void;
  create(): void;
}

export function todayContent(view: MiniAppToday, actions: TodayActions): DocumentFragment {
  const content = document.createDocumentFragment();
  content.append(element('p', 'detail-state', `${view.date} · East Africa Time`));
  if (!view.challenges.length) {
    const controls = element('div', 'form-actions');
    controls.append(
      button('Browse challenges', actions.browse, 'primary-button'),
      button('Create Challenge', actions.create, 'secondary-button'),
    );
    content.append(element('p', 'notice', 'Join a challenge or create one to start logging reading.'), controls);
  }

  const challenges = [...view.challenges].sort((a, b) => Number(isDue(b)) - Number(isDue(a)));
  for (const challenge of challenges) {
    const section = element('section', 'today-challenge');
    section.append(element('h3', undefined, challenge.name));
    if (challenge.books.length > 0) {
      const goal = challenge.pagesToday >= challenge.dailyTarget ? ' · Goal met' : '';
      section.append(element('p', 'detail-state', `${challenge.pagesToday} / ${challenge.dailyTarget} challenge pages today${goal}`));
      for (const book of challenge.books) {
        const row = element('div', 'reading-summary today-book');
        const position = Math.min(book.pagesLogged, book.totalPages);
        const progress = element('progress');
        progress.max = book.totalPages;
        progress.value = position;
        progress.setAttribute('aria-label', `${book.title} book completion`);
        row.append(
          element('h4', undefined, book.title),
          element('p', 'book-position', `Page ${position} of ${book.totalPages}`),
          progress,
          button(book.loggedToday ? 'Edit today’s log' : 'Log today', () => actions.log(challenge, book.id), 'primary-button'),
        );
        section.append(row);
      }
    } else {
      section.append(element('p', 'detail-state', challenge.pending ? 'Pending approval' : 'Set up your books to start logging.'));
    }
    section.append(button('Open challenge', () => actions.open(challenge), 'back-button'));
    content.append(section);
  }
  if (view.challenges.length > 0) {
    content.append(button('Log a different date', actions.history, 'secondary-button'));
  }
  return content;
}

function isDue(challenge: MiniAppTodayChallenge): boolean {
  return challenge.books.length > 0 && challenge.pagesToday < challenge.dailyTarget;
}
