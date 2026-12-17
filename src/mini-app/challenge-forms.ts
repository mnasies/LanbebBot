import { button, element } from './dom.js';
import type { MiniAppChallengeDetails } from './contracts';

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

function descriptionField(value = '') {
  const input = element('textarea');
  input.name = 'description';
  input.rows = 3;
  input.maxLength = 500;
  input.value = value;
  return label('Description (optional)', input);
}

export function challengeDetailsForm(item: MiniAppChallengeDetails) {
  const form = formShell();
  form.append(field('Challenge name', 'name', { maxLength: 100, value: item.name }), descriptionField(item.description ?? ''));
  if (item.management?.scheduleEditable) {
    form.append(field('End date (EAT, optional)', 'endDate', { type: 'date', optional: true, value: item.endDate ?? '' }));
  } else {
    form.append(element('p', 'detail-state', 'The schedule and scoring settings are locked after enrollment or reading begins.'));
  }
  return {
    form,
    values() {
      const data = new FormData(form);
      return {
        name: data.get('name'),
        description: data.get('description'),
        endDate: item.management?.scheduleEditable ? data.get('endDate') || null : undefined,
      };
    },
  };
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
  const mode = element('select');
  for (const [value, caption] of [['none', 'No penalty'], ['etb', 'ETB penalty']] as const) {
    const option = element('option', undefined, caption);
    option.value = value;
    mode.append(option);
  }
  const amount = field('Penalty per missed day (ETB)', 'penaltyBirr', { type: 'number', min: 1, max: 1_000_000 });
  const amountInput = amount.querySelector('input')!;
  function updatePenalty() {
    amountInput.disabled = amount.hidden = mode.value !== 'etb';
  }
  mode.addEventListener('change', updatePenalty);
  updatePenalty();
  const start = field('Start date (EAT)', 'startDate', { type: 'date' });
  const end = field('End date (EAT, optional)', 'endDate', { type: 'date', optional: true });
  start.addEventListener('change', () => { end.querySelector('input')!.min = start.querySelector('input')!.value; });
  form.append(
    field('Challenge name', 'name', { maxLength: 100 }),
    descriptionField(),
    label('Penalty', mode),
    amount,
    start,
    end,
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
        description: data.get('description'),
        penaltyBirr: Number(data.get('penaltyBirr')),
        startDate: data.get('startDate'),
        endDate: data.get('endDate') || null,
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
