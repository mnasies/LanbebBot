import type { MiniAppLibraryBook, MiniAppLibraryHistory } from './contracts';
import { button, element } from './dom.js';

export type HistorySelection = { book?: string; challenge?: string; from?: string; to?: string };

export function bookProgress(book: MiniAppLibraryBook): HTMLProgressElement {
  const progress = element('progress');
  progress.value = book.position;
  progress.max = book.totalPages;
  progress.setAttribute('aria-label', `${book.title}, page ${book.position} of ${book.totalPages}`);
  return progress;
}

export function historyFilters(
  books: MiniAppLibraryBook[], history: MiniAppLibraryHistory, selected: HistorySelection,
  apply: (selection: HistorySelection) => void,
): HTMLDetailsElement {
  const form = element('form', 'history-filters');
  function field<T extends HTMLInputElement | HTMLSelectElement>(label: string, input: T): T {
    const wrapper = element('label', 'form-field', label);
    wrapper.append(input);
    form.append(wrapper);
    return input;
  }
  function choices(label: string, items: Array<[string, string]>, selectedValue?: string) {
    const select = element('select');
    for (const [value, name] of items) {
      const option = element('option', undefined, name);
      option.value = value;
      select.append(option);
    }
    select.value = selectedValue ?? '';
    return field(label, select);
  }
  function dateField(label: string, value?: string) {
    const input = element('input');
    input.type = 'date';
    input.max = history.today;
    input.value = value ?? '';
    return field(label, input);
  }
  const book = choices('Book', [['', 'All books'], ...books.map((item): [string, string] =>
    [String(item.id), `${item.title} · ${item.totalPages} pages`])], selected.book);
  const challenge = choices('Source', [['', 'All reading'], ['personal', 'Personal reading'],
    ...history.challenges.map((item): [string, string] =>
      [String(item.id), item.name + (item.archivedOn ? ' (archived)' : '')])], selected.challenge);
  const from = dateField('From (EAT)', selected.from);
  const to = dateField('To (EAT)', selected.to);
  from.addEventListener('input', () => { to.min = from.value; });
  to.min = from.value;
  const submit = element('button', 'secondary-button', 'Apply filters');
  form.append(submit, button('Clear', () => apply({}), 'back-button'));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    apply({ book: book.value, challenge: challenge.value, from: from.value, to: to.value });
  });
  const filters = element('details', 'history-filter-panel');
  const count = Object.values(selected).filter(Boolean).length;
  filters.append(element('summary', undefined, count ? `Filters (${count} active)` : 'Filters'), form);
  return filters;
}

export function historyEntries(entries: MiniAppLibraryHistory['entries'], open: (bookId: number) => void): HTMLElement {
  const list = element('div', 'challenge-list');
  for (const entry of entries) {
    const row = element('article', 'reading-summary');
    const title = button(entry.title, () => open(entry.bookId), 'history-book-link');
    row.append(title, element('p', 'detail-state', `${entry.date} (EAT) · ${entry.pagesRead} pages`),
      element('p', 'detail-state', (entry.challengeName ?? 'Personal reading') + (entry.archivedOn ? ' · Archived' : '')));
    if (entry.note) row.append(element('p', 'notice', entry.note));
    list.append(row);
  }
  return list;
}
