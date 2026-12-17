import type { MiniAppLogEntry, MiniAppLogWrite, MiniAppReadingOptions } from './contracts';
import { button, element } from './dom.js';

interface LogFormActions<Saved> {
  load(book: number, date: string): Promise<{ entry: MiniAppLogEntry | null; maxPages?: number }>;
  save(book: number, date: string, entry: MiniAppLogWrite): Promise<Saved>;
  errorText(error: unknown): string;
  saved(result: Saved, bookId: number): void;
}

function field<T extends HTMLElement>(name: string, control: T): HTMLLabelElement {
  const label = element('label', 'form-field', name);
  label.append(control);
  return label;
}

export function readingForm<Saved>(
  options: MiniAppReadingOptions, actions: LogFormActions<Saved>, initialBook?: number, initialDate?: string, personal = false,
): HTMLFormElement {
  const form = element('form', 'challenge-form quick-log');
  const selection = element('fieldset');
  const book = element('select');
  for (const item of options.books) {
    const option = element('option', undefined, `${item.title} · ${item.pagesPerDay} pages/day`);
    option.value = String(item.id);
    book.append(option);
  }
  if (options.books.some((item) => item.id === initialBook)) book.value = String(initialBook);

  const date = element('input');
  date.type = 'date';
  date.required = true;
  date.min = options.firstDate;
  date.max = options.lastDate;
  date.value = initialDate && initialDate >= date.min && initialDate <= date.max ? initialDate : options.lastDate;
  const shortcuts = element('div', 'form-actions');
  const dateButtons: Array<{ choice: HTMLButtonElement; value: string }> = [];
  for (const [index, value] of options.dates.entries()) {
    const choice = button(['Today', 'Yesterday', '2 days ago'][index]!, () => {
      date.value = value;
      void load();
    }, 'secondary-button');
    dateButtons.push({ choice, value });
    shortcuts.append(choice);
  }
  const dates = element('details', 'log-date');
  const dateSummary = element('summary', undefined, `${date.value} (EAT)`);
  dates.append(dateSummary, field('Reading date (EAT)', date), shortcuts);
  selection.append(
    element('legend', 'sr-only', 'Book and reading date'),
    options.books.length > 1 ? field('Book', book) : element('p', 'reading-book', options.books[0]?.title),
    dates,
  );

  const editor = element('fieldset');
  const pages = element('input');
  pages.type = 'number';
  pages.inputMode = 'numeric';
  pages.required = true;
  pages.min = '0';
  pages.max = '50000';
  const note = element('textarea');
  note.maxLength = 300;
  note.rows = 2;
  const submit = element('button', 'primary-button', 'Save log');
  submit.type = 'submit';
  editor.append(
    element('legend', 'sr-only', 'Reading log'),
    field('Pages read', pages), field('Note (optional)', note),
    element('p', 'detail-state', personal ? 'This entry stays in your personal library.' : 'Approved challenge members can see this note.'),
    submit,
  );

  const status = element('p', 'notice');
  status.setAttribute('role', 'status');
  const retry = button('Retry loading log', () => void load(), 'secondary-button');
  retry.hidden = true;
  form.append(selection, status, retry, editor);

  let requestId = 0;
  let savedEntry: MiniAppLogEntry | null = null;
  let saving = false;
  const savedMessage = () => savedEntry ? `Saved for this date · ${savedEntry.pagesRead} pages.` : 'No saved entry for this date.';

  async function load() {
    const id = ++requestId;
    editor.disabled = true;
    retry.hidden = true;
    pages.value = '';
    note.value = '';
    dateSummary.textContent = date.value ? `${date.value} (EAT)` : 'Choose a date (EAT)';
    if (!date.value || !date.validity.valid) {
      status.textContent = 'Choose an available challenge date in EAT.';
      return;
    }
    status.textContent = 'Loading reading log…';
    try {
      const { entry, maxPages } = await actions.load(Number(book.value), date.value);
      if (id !== requestId) return;
      savedEntry = entry;
      status.textContent = entry ? savedMessage() : '';
      pages.max = String(maxPages ?? 50_000);
      pages.value = entry ? String(entry.pagesRead) : '';
      note.value = entry?.note ?? '';
      editor.disabled = false;
    } catch (error) {
      if (id !== requestId) return;
      status.textContent = actions.errorText(error);
      retry.hidden = false;
    }
  }

  function selectBook() {
    const selected = options.books.find((item) => String(item.id) === book.value);
    date.min = selected?.firstDate && selected.firstDate > options.firstDate ? selected.firstDate : options.firstDate;
    date.max = selected?.lastDate && selected.lastDate < options.lastDate ? selected.lastDate : options.lastDate;
    if (date.value > date.max) date.value = date.max;
    if (date.value < date.min && date.min <= date.max) date.value = date.min;
    for (const { choice, value } of dateButtons) choice.disabled = value < date.min || value > date.max;
    void load();
  }
  book.addEventListener('change', selectBook);
  date.addEventListener('change', () => void load());
  date.addEventListener('invalid', () => { dates.open = true; });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving || editor.disabled || !form.reportValidity()) return;
    const entry: MiniAppLogWrite = { pagesRead: Number(pages.value) };
    const editedNote = note.value.trim() || null;
    if (editedNote !== (savedEntry?.note ?? null)) entry.note = editedNote;
    const bookId = Number(book.value);
    const selectedDate = date.value;
    saving = selection.disabled = editor.disabled = true;
    submit.textContent = 'Saving…';
    status.textContent = savedMessage();
    try {
      actions.saved(await actions.save(bookId, selectedDate, entry), bookId);
    } catch (error) {
      const message = actions.errorText(error);
      status.textContent = `${message} Last confirmed. ${savedMessage()}`;
      try {
        const { entry: current } = await actions.load(bookId, selectedDate);
        if (entry.note === undefined) note.value = current?.note ?? '';
        savedEntry = current;
        status.textContent = `${message} ${savedMessage()} Review your entries before retrying.`;
      } catch {
        // Keep the draft and the last confirmed value visible while offline.
      }
    } finally {
      submit.textContent = 'Save log';
      saving = selection.disabled = editor.disabled = false;
    }
  });
  selectBook();
  return form;
}
