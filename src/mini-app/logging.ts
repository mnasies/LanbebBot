import type { MiniAppLogEntry, MiniAppReadingOptions, MiniAppSavedLog } from './contracts';
import { button, element } from './dom.js';

interface LogFormActions {
  load(book: number, date: string): Promise<{ entry: MiniAppLogEntry | null }>;
  save(book: number, date: string, entry: MiniAppLogEntry): Promise<MiniAppSavedLog>;
  errorText(error: unknown): string;
  saved(result: MiniAppSavedLog): void;
}

function field<T extends HTMLElement>(name: string, control: T): HTMLLabelElement {
  const label = element('label', 'form-field', name);
  label.append(control);
  return label;
}

export function readingForm(options: MiniAppReadingOptions, actions: LogFormActions): HTMLFormElement {
  const form = element('form', 'challenge-form');
  const selection = element('fieldset');
  const book = element('select');
  for (const item of options.books) {
    const option = element('option', undefined, `${item.title} · ${item.pagesPerDay} pages/day`);
    option.value = String(item.id);
    book.append(option);
  }
  const date = element('input');
  date.type = 'date';
  date.required = true;
  date.min = options.firstDate;
  date.max = options.lastDate;
  date.value = options.lastDate;

  const shortcuts = element('div', 'form-actions');
  for (const [index, value] of options.dates.entries()) {
    const choice = button(['Today', 'Yesterday', '2 days ago'][index]!, () => {
      date.value = value;
      void load();
    }, 'secondary-button');
    choice.disabled = value < date.min || value > date.max;
    shortcuts.append(choice);
  }
  selection.append(element('legend', undefined, 'Book and reading date'), field('Book', book), field('Date (EAT)', date), shortcuts);

  const editor = element('fieldset');
  const pages = element('input');
  pages.type = 'number';
  pages.required = true;
  pages.min = '0';
  pages.max = '50000';
  const note = element('textarea');
  note.maxLength = 300;
  note.rows = 3;
  const reviewButton = element('button', 'primary-button', 'Review log');
  reviewButton.type = 'submit';
  editor.append(element('legend', undefined, 'Reading log'), field('Pages read', pages), field('Note (optional)', note), reviewButton);

  const status = element('p', 'notice');
  status.setAttribute('role', 'status');
  const confirmation = element('section', 'log-confirmation');
  confirmation.hidden = true;
  form.append(selection, status, editor, confirmation);

  let requestId = 0;
  async function load() {
    const id = ++requestId;
    editor.disabled = true;
    pages.value = '';
    note.value = '';
    if (!date.value || !date.validity.valid) {
      status.textContent = 'Choose an available challenge date in EAT.';
      return;
    }
    status.textContent = 'Loading reading log…';
    try {
      const { entry } = await actions.load(Number(book.value), date.value);
      if (id !== requestId) return;
      status.textContent = entry ? `Editing an existing log of ${entry.pagesRead} pages.` : '';
      pages.value = entry ? String(entry.pagesRead) : '';
      note.value = entry?.note ?? '';
      editor.disabled = false;
    } catch (error) {
      if (id === requestId) status.textContent = actions.errorText(error);
    }
  }
  book.addEventListener('change', () => void load());
  date.addEventListener('change', () => void load());

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (editor.disabled || !form.checkValidity()) return;
    const entry = { pagesRead: Number(pages.value), note: note.value.trim() || null };
    const selectedDate = date.value;
    const bookId = Number(book.value);
    selection.disabled = editor.disabled = editor.hidden = true;
    confirmation.hidden = false;
    const back = button('Back to edit', () => {
      selection.disabled = editor.disabled = editor.hidden = false;
      confirmation.hidden = true;
    }, 'secondary-button');
    const save = button('Save log', async () => {
      save.disabled = back.disabled = true;
      status.textContent = 'Saving log…';
      try {
        actions.saved(await actions.save(bookId, selectedDate, entry));
      } catch (error) {
        status.textContent = actions.errorText(error);
      } finally {
        save.disabled = back.disabled = false;
      }
    }, 'primary-button');
    confirmation.replaceChildren(
      element('h3', undefined, 'Confirm log'),
      element('p', undefined, `${book.selectedOptions[0]?.textContent} · ${selectedDate} (EAT)`),
      element('p', undefined, `${entry.pagesRead} pages read`),
    );
    if (entry.note) confirmation.append(element('p', 'notice', entry.note));
    const controls = element('div', 'form-actions');
    controls.append(save, back);
    confirmation.append(controls);
  });
  void load();
  return form;
}
