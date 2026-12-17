import { button, element } from './dom.js';
import type { MiniAppChallengeDetails, MiniAppLibraryBook } from './contracts';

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

export function personalBookForm() {
  const form = formShell();
  form.append(
    field('Title', 'bookTitle', { maxLength: 150 }),
    field('Author (optional)', 'bookAuthor', { maxLength: 100, optional: true }),
    field('Total pages', 'totalPages', { type: 'number', min: 1, max: 50_000 }),
    field('Last page finished', 'startingPage', { type: 'number', min: 0, value: '0' }),
  );
  showStartingPage(form);
  return {
    form,
    values() {
      const data = new FormData(form);
      return {
        title: data.get('bookTitle'), author: data.get('bookAuthor') || null,
        totalPages: Number(data.get('totalPages')), startingPage: Number(data.get('startingPage')),
      };
    },
  };
}

function showStartingPage(group: HTMLElement) {
  const total = group.querySelector<HTMLInputElement>('[name="totalPages"]')!;
  const start = group.querySelector<HTMLInputElement>('[name="startingPage"]')!;
  const next = element('p', 'detail-state');
  next.setAttribute('aria-live', 'polite');
  function update() {
    start.max = total.valueAsNumber > 0 ? String(total.valueAsNumber - 1) : '';
    next.textContent = start.validity.valid && Number.isInteger(start.valueAsNumber)
      ? `Start at page ${start.valueAsNumber + 1}.`
      : 'Enter a last page finished below the total.';
  }
  group.addEventListener('input', update);
  group.addEventListener('change', update);
  group.append(next);
  update();
}

export function booksForm(library: MiniAppLibraryBook[], single = false) {
  const form = formShell();
  const books = element('div', 'book-fields');
  const controls = element('div', 'form-actions');
  const remove = button('Remove last book', () => {
    if (books.childElementCount > 1) books.lastElementChild?.remove();
    remove.disabled = books.childElementCount === 1;
  }, 'secondary-button');
  function addBook() {
    const group = element('fieldset');
    const source = element('select');
    source.name = 'libraryBookId';
    source.append(new Option('Add a new book', ''));
    for (const book of library) {
      if (book.position < book.totalPages) source.append(new Option(
        [book.title, book.author, `${book.totalPages} pages`].filter(Boolean).join(' · '), String(book.id),
      ));
    }
    const title = field('Book title', 'bookTitle', { maxLength: 150 });
    const author = field('Author (optional)', 'bookAuthor', { maxLength: 100, optional: true });
    const total = field('Total pages', 'totalPages', { type: 'number', min: 1, max: 50_000 });
    const start = field('Last page finished', 'startingPage', { type: 'number', min: 0, value: '0' });
    const titleInput = title.querySelector('input')!;
    const authorInput = author.querySelector('input')!;
    const totalInput = total.querySelector('input')!;
    const startInput = start.querySelector('input')!;
    source.addEventListener('change', () => {
      const book = library.find((item) => String(item.id) === source.value);
      titleInput.readOnly = authorInput.readOnly = totalInput.readOnly = Boolean(book);
      titleInput.value = book?.title ?? '';
      authorInput.value = book?.author ?? '';
      totalInput.value = book ? String(book.totalPages) : '';
      startInput.value = String(book?.position ?? 0);
    });
    group.append(
      element('legend', undefined, single ? 'Replacement book' : `Book ${books.childElementCount + 1}`),
      label('Book source', source), title, author, total, start,
      field('Pages per day', 'pagesPerDay', { type: 'number', min: 1, max: 10_000 }),
    );
    showStartingPage(group);
    books.append(group);
    remove.disabled = books.childElementCount === 1;
  }
  form.append(books);
  if (!single) {
    controls.append(button('Add another book', addBook, 'secondary-button'), remove);
    form.append(controls);
  }
  addBook();
  return {
    form,
    values() {
      const data = new FormData(form);
      const authors = data.getAll('bookAuthor');
      const totals = data.getAll('totalPages');
      const daily = data.getAll('pagesPerDay');
      const sources = data.getAll('libraryBookId');
      const starts = data.getAll('startingPage');
      return data.getAll('bookTitle').map((bookTitle, index) => ({
        bookTitle, bookAuthor: authors[index] || null,
        totalPages: Number(totals[index]), pagesPerDay: Number(daily[index]),
        libraryBookId: sources[index] ? Number(sources[index]) : undefined,
        startingPage: Number(starts[index]),
      }));
    },
  };
}
