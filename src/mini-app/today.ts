import type { MiniAppToday, MiniAppTodayChallenge } from './contracts';
import { button, element } from './dom.js';
import { editionCover } from './book-art.js';

function progressCard(title: string, position: number, total: number, action: HTMLButtonElement) {
  const card = element('article', 'reading-summary today-book');
  const text = element('div', 'book-card-text');
  const bar = element('progress');
  bar.max = total;
  bar.value = position;
  bar.setAttribute('aria-label', `${title}, page ${position} of ${total}`);
  text.append(element('h4', 'book-title', title), element('p', 'book-position', `Page ${position} of ${total}`), bar);
  card.append(editionCover(title), text, action);
  return card;
}

interface TodayActions {
  open(challenge: MiniAppTodayChallenge): void;
  log(challenge: MiniAppTodayChallenge, bookId: number): void;
  browse(): void;
  addBook(): void;
  personal(id: number): void;
}

export function todayContent(view: MiniAppToday, actions: TodayActions): DocumentFragment {
  const content = document.createDocumentFragment();
  if (!view.challenges.length && !view.personalBooks.length) {
    const controls = element('div', 'form-actions');
    controls.append(
      button('Add a personal book', actions.addBook, 'primary-button'),
      button('Browse challenges', actions.browse, 'secondary-button'),
    );
    const empty = element('section', 'start-reading');
    empty.append(element('h3', undefined, 'Start reading'), element('p', 'detail-state', 'Add a book to track your pages, or join a challenge to read with others.'), controls);
    content.append(empty);
  }

  const challenges = [...view.challenges].sort((a, b) => Number(isDue(b)) - Number(isDue(a)));
  for (const challenge of challenges) {
    const section = element('section', 'today-challenge');
    const heading = element('h3');
    heading.append(button(challenge.name, () => actions.open(challenge), 'section-link'));
    section.append(heading);
    if (challenge.books.length > 0) {
      const goal = challenge.pagesToday >= challenge.dailyTarget ? ' · Goal met' : '';
      const today = challenge.dailyTarget > 0 ? `${challenge.pagesToday} / ${challenge.dailyTarget} challenge pages today${goal}`
        : `${challenge.pagesToday} challenge pages today · No goal`;
      section.append(element('p', isDue(challenge) ? 'daily-goal' : 'daily-goal goal-clear', today));
      for (const book of challenge.books) {
        const position = Math.min(book.pagesLogged, book.totalPages);
        const row = progressCard(book.title, position, book.totalPages,
          button(book.loggedToday ? 'Edit today’s log' : 'Log today', () => actions.log(challenge, book.id), 'primary-button'),
        );
        section.append(row);
      }
    } else {
      section.append(element('p', 'detail-state', challenge.pending ? 'Pending approval' : 'Set up your books to start logging.'));
    }
    content.append(section);
  }
  if (view.personalBooks.length) {
    const personal = element('section', 'today-challenge');
    personal.append(element('h3', undefined, 'Personal reading'));
    for (const book of view.personalBooks) {
      personal.append(progressCard(book.title, book.position, book.totalPages,
        button('Log privately', () => actions.personal(book.id), 'primary-button')));
    }
    content.append(personal);
  }
  return content;
}

function isDue(challenge: MiniAppTodayChallenge): boolean {
  return challenge.books.length > 0 && challenge.pagesToday < challenge.dailyTarget;
}
