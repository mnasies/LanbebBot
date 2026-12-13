import { button, element } from './dom.js';

function label(text: string, control: HTMLElement) {
  const node = element('label', 'form-field', text);
  node.append(control);
  return node;
}

function field(
  caption: string, name: string,
  options: { type?: string; min?: number; max?: number; maxLength?: number; optional?: boolean; value?: string } = {}
) {
  const input = element('input');
  input.name = name;
  input.type = options.type ?? 'text';
  input.required = !options.optional;
  if (options.min !== undefined) input.min = String(options.min);
  if (options.max !== undefined) input.max = String(options.max);
  if (options.maxLength !== undefined) input.maxLength = options.maxLength;
  if (options.value !== undefined) input.value = options.value;
  return label(caption, input);
}

function formShell() {
  return element('form', 'challenge-form');
}

export function challengeForm() {
  const form = formShell();
  const visibility = element('select');
  visibility.name = 'visibility';
  for (const [value, caption] of [['private', 'Private'], ['public', 'Public']] as const) {
    const option = element('option', undefined, caption);
    option.value = value;
    visibility.append(option);
  }
  const rules = element('fieldset');
  rules.append(
    element('legend', undefined, 'Optional rules'),
    field('Minimum books', 'minBooks', { type: 'number', min: 1, max: 50, optional: true }),
    field('Minimum total pages per day', 'minPages', { type: 'number', min: 1, max: 10_000, optional: true }),
  );
  form.append(
    field('Challenge name', 'name', { maxLength: 100 }),
    field('Penalty per missed day (ETB)', 'penaltyBirr', { type: 'number', min: 1, max: 1_000_000 }),
    field('Start date (EAT)', 'startDate', { type: 'date' }),
    field('Grace period (days)', 'gracePeriodDays', { type: 'number', min: 0, max: 365, value: '0' }),
    label('Visibility', visibility),
    rules,
  );
  return {
    form,
    values() {
      const data = new FormData(form);
      return {
        name: data.get('name'),
        penaltyBirr: Number(data.get('penaltyBirr')),
        startDate: data.get('startDate'),
        gracePeriodDays: Number(data.get('gracePeriodDays')),
        visibility: data.get('visibility'),
        minBooks: data.get('minBooks') ? Number(data.get('minBooks')) : undefined,
        minPages: data.get('minPages') ? Number(data.get('minPages')) : undefined,
      };
    },
  };
}

export function booksForm() {
  const form = formShell();
  const books = element('div', 'book-fields');
  const controls = element('div', 'form-actions');
  const remove = button('Remove last book', () => {
    if (books.childElementCount > 1) books.lastElementChild?.remove();
    remove.disabled = books.childElementCount === 1;
  }, 'secondary-button');
  function addBook() {
    const group = element('fieldset');
    group.append(
      element('legend', undefined, `Book ${books.childElementCount + 1}`),
      field('Book title', 'bookTitle', { maxLength: 150 }),
      field('Author (optional)', 'bookAuthor', { maxLength: 100, optional: true }),
      field('Total pages', 'totalPages', { type: 'number', min: 1, max: 50_000 }),
      field('Pages per day', 'pagesPerDay', { type: 'number', min: 1, max: 10_000 }),
    );
    books.append(group);
    remove.disabled = books.childElementCount === 1;
  }
  controls.append(button('Add another book', addBook, 'secondary-button'), remove);
  form.append(books, controls);
  addBook();
  return {
    form,
    values() {
      const data = new FormData(form);
      const authors = data.getAll('bookAuthor');
      const totals = data.getAll('totalPages');
      const daily = data.getAll('pagesPerDay');
      return data.getAll('bookTitle').map((bookTitle, index) => ({
        bookTitle, bookAuthor: authors[index] || null,
        totalPages: Number(totals[index]), pagesPerDay: Number(daily[index]),
      }));
    },
  };
}
