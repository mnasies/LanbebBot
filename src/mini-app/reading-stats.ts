import { button, element } from './dom.js';

export interface ReadingStats {
  firstDay: string;
  today: string;
  days: Array<{ date: string; pages: number }>;
  challenges: Array<{ id: number; name: string; archivedOn: string | null }>;
  members?: Array<{ readerId:number; name: string; pages: number; activeDays?: number; lastRead?: string | null }>;
  totalPages: number;
  readingDays: number;
  bestStreak: number;
  averagePages: number;
}

export interface StatsSelection {
  weeks: '12' | '26' | '52';
  source: string;
}

const number = new Intl.NumberFormat();
const date = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
const weekdayDate = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthDate = new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' });
const labelDate = (value: string, formatter = date) => formatter.format(new Date(value + 'T00:00:00Z'));
const pagesLabel = (count: number) => `${number.format(count)} ${count === 1 ? 'page' : 'pages'}`;

function filters(view: ReadingStats, selected: StatsSelection, group: boolean, change: (selection: StatsSelection) => void, profile?: (id:number)=>void) {
  const controls = element('div', 'stats-filters');
  const period = element('label', 'form-field', 'Period');
  const weeks = element('select');
  for (const [length, text] of [['12', '12 weeks'], ['26', '26 weeks'], ['52', '52 weeks']] as const) {
    const option = element('option', undefined, text);
    option.value = length;
    weeks.append(option);
  }
  weeks.value = selected.weeks;
  weeks.addEventListener('change', () => change({ ...selected, weeks: weeks.value as StatsSelection['weeks'] }));
  period.append(weeks);
  controls.append(period);
  if (!group) {
    const label = element('label', 'form-field', 'Source');
    const source = element('select');
    const options: Array<[string, string]> = [['all', 'All reading'], ['personal', 'Personal reading'], ...view.challenges.map((challenge): [string, string] => [
      String(challenge.id), challenge.name + (challenge.archivedOn ? ' (archived)' : ''),
    ])];
    for (const [key, name] of options) {
      const option = element('option', undefined, name);
      option.value = key;
      source.append(option);
    }
    source.value = selected.source;
    source.addEventListener('change', () => change({ ...selected, source: source.value }));
    label.append(source);
    controls.append(label);
  }
  return controls;
}

function cumulativePages(view: ReadingStats) {
  const figure = element('figure', 'cumulative-chart');
  const caption = element('figcaption', undefined, 'Cumulative pages');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 320 60');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  let total = 0;
  const points = view.days.map((day, index) => {
    total += day.pages;
    const x = (index + 1) * 320 / view.days.length;
    const y = 58 - total * 56 / Math.max(1, view.totalPages);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });
  const line = document.createElementNS(svg.namespaceURI!, 'polyline');
  line.setAttribute('points', ['0,58', ...points].join(' '));
  line.setAttribute('vector-effect', 'non-scaling-stroke');
  svg.append(line);
  const axis = element('div', 'chart-axis');
  axis.append(element('span', undefined, labelDate(view.firstDay)), element('span', undefined, labelDate(view.today)));
  figure.append(caption, svg, axis);
  return figure;
}

function metrics(view: ReadingStats) {
  const cards = element('dl', 'stats-metrics');
  const lead = element('div', 'stats-metric stats-total');
  const amount = element('dd', undefined, number.format(view.totalPages));
  const chart = element('dd', 'stats-trend');
  chart.append(cumulativePages(view));
  lead.append(element('dt', undefined, 'Pages read'), amount, chart);
  cards.append(lead);
  const best = view.days.reduce<ReadingStats['days'][number] | undefined>((peak, day) =>
    day.pages > (peak?.pages ?? 0) ? day : peak, undefined);
  const rate = view.days.length ? Math.round(100 * view.readingDays / view.days.length) : 0;
  for (const [label, value, note] of [
    ['Active days', view.readingDays, `${rate}% of this period`],
    ['Best streak', view.bestStreak, 'consecutive days'],
    ['Average pages', view.averagePages, 'per active day'],
    ['Most pages in a day', best?.pages ?? 0, best ? labelDate(best.date, weekdayDate) : 'No entries yet'],
  ] as const) {
    const item = element('div', 'stats-metric');
    const count = element('dd', undefined, number.format(value));
    count.append(element('span', 'metric-note', note));
    item.append(element('dt', undefined, label), count);
    cards.append(item);
  }
  return cards;
}

function weekdayPages(days: ReadingStats['days']) {
  const section = element('section', 'stats-section weekday-pages');
  section.append(element('h3', undefined, 'Pages by weekday'));
  const totals = [0, 0, 0, 0, 0, 0, 0];
  for (const day of days) {
    const index = (new Date(day.date + 'T00:00:00Z').getUTCDay() + 6) % 7;
    totals[index] = totals[index]! + day.pages;
  }
  const peak = Math.max(1, ...totals);
  const rows = element('dl', 'weekday-chart');
  for (const [index, label] of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].entries()) {
    const value = totals[index]!;
    const row = element('div');
    const count = element('dd', undefined, pagesLabel(value));
    const track = element('span', 'weekday-track');
    track.setAttribute('aria-hidden', 'true');
    const bar = element('span');
    bar.style.width = `${100 * value / peak}%`;
    track.append(bar);
    count.prepend(track);
    row.append(element('dt', undefined, label), count);
    rows.append(row);
  }
  section.append(rows);
  return section;
}

function readingCalendar(days: ReadingStats['days']) {
  const section = element('section', 'stats-section');
  section.append(element('h3', undefined, 'Reading calendar'));
  const screen = element('div', 'stats-calendar-screen');
  const labels = element('div', 'stats-weekday-labels');
  labels.setAttribute('aria-hidden', 'true');
  for (const label of ['', 'Mon', '', 'Wed', '', 'Fri', '', 'Sun']) labels.append(element('span', undefined, label));
  const scroll = element('div', 'stats-scroll');
  const grid = element('div', 'stats-calendar');
  grid.setAttribute('aria-label', 'Reading activity by date');
  grid.setAttribute('role', 'group');
  const selected = element('p', 'stats-selection');
  selected.setAttribute('role', 'status');
  const max = Math.max(1, ...days.map((day) => day.pages));
  const cells: HTMLButtonElement[] = [];
  let active = days.length - 1;
  function select(index: number, focus = false) {
    const previous = cells[active];
    if (previous) {
      previous.tabIndex = -1;
      previous.setAttribute('aria-pressed', 'false');
    }
    const current = cells[index];
    if (!current) return;
    active = index;
    current.setAttribute('aria-pressed', 'true');
    current.tabIndex = 0;
    selected.textContent = current.getAttribute('aria-label');
    if (focus) current.focus();
  }
  const steps: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
  days.forEach((day, index) => {
    const column = Math.floor(index / 7) + 1;
    if (index % 7 === 0 && (index === 0 || day.date.slice(0, 7) !== days[index - 7]?.date.slice(0, 7))) {
      const month = element('span', 'stats-month', labelDate(day.date, monthDate));
      month.style.gridColumn = String(column);
      month.setAttribute('aria-hidden', 'true');
      grid.append(month);
    }
    const cell = button('', () => select(index, true), 'stats-cell');
    const label = `${labelDate(day.date, weekdayDate)} · ${pagesLabel(day.pages)}`;
    cell.tabIndex = -1;
    cell.dataset['level'] = String(Math.ceil(day.pages / max * 4));
    cell.style.gridColumn = String(column);
    cell.style.gridRow = String(index % 7 + 2);
    cell.setAttribute('aria-label', label);
    cell.setAttribute('aria-pressed', 'false');
    cell.title = label;
    cell.addEventListener('keydown', (event) => {
      const step = steps[event.key];
      if (step === undefined) return;
      event.preventDefault();
      select(Math.max(0, Math.min(cells.length - 1, index + step)), true);
    });
    cells.push(cell);
    grid.append(cell);
  });
  scroll.append(grid);
  screen.append(labels, scroll);
  const legend = element('div', 'stats-legend');
  legend.setAttribute('aria-hidden', 'true');
  legend.append(element('span', undefined, 'Less'));
  for (let level = 0; level <= 4; level++) {
    const swatch = element('span', 'stats-cell');
    swatch.dataset['level'] = String(level);
    legend.append(swatch);
  }
  legend.append(element('span', undefined, 'More'));
  select(active);
  section.append(screen, selected, legend);
  requestAnimationFrame(() => { scroll.scrollLeft = scroll.scrollWidth; });
  return section;
}

function weeklyPages(days: ReadingStats['days']) {
  const section = element('section', 'stats-section');
  section.append(element('h3', undefined, 'Pages by week'));
  const groups = Array.from({ length: Math.ceil(days.length / 7) }, (_, index) => days.slice(index * 7, index * 7 + 7));
  const totals = groups.map((group) => group.reduce((sum, day) => sum + day.pages, 0));
  const max = Math.max(1, ...totals);
  const scroll = element('div', 'stats-scroll');
  const chart = element('div', 'stats-week-chart');
  const result = element('p', 'stats-selection');
  result.setAttribute('role', 'status');
  let active: HTMLButtonElement | undefined;
  for (const [index, group] of groups.entries()) {
    const count = totals[index] ?? 0;
    const first = group[0]!;
    const last = group.at(-1)!;
    const label = `${labelDate(first.date)} – ${labelDate(last.date)} · ${pagesLabel(count)}`;
    const column = button('', () => {
      active?.setAttribute('aria-pressed', 'false');
      column.setAttribute('aria-pressed', 'true');
      active = column;
      result.textContent = label;
    }, 'stats-week');
    const bar = element('span', 'stats-week-bar');
    bar.style.setProperty('--height', `${count > 0 ? Math.max(4, count / max * 100) : 2}%`);
    column.append(bar);
    column.setAttribute('aria-label', label);
    column.setAttribute('aria-pressed', 'false');
    column.title = label;
    chart.append(column);
  }
  (chart.lastElementChild as HTMLButtonElement | null)?.click();
  scroll.append(chart);
  section.append(scroll, result);
  requestAnimationFrame(() => { scroll.scrollLeft = scroll.scrollWidth; });
  return section;
}

function dataTable(days: ReadingStats['days']) {
  const details = element('details', 'stats-section');
  details.append(element('summary', undefined, 'View daily totals'));
  details.addEventListener('toggle', () => {
    if (!details.open || details.querySelector('table')) return;
    const table = element('table', 'stats-table');
    const header = table.createTHead().insertRow();
    for (const text of ['Reading date (EAT)', 'Pages']) {
      const cell = element('th', undefined, text);
      cell.scope = 'col';
      header.append(cell);
    }
    const body = table.createTBody();
    for (const day of [...days].reverse()) {
      const row = body.insertRow();
      row.insertCell().textContent = day.date;
      row.insertCell().textContent = number.format(day.pages);
    }
    details.append(table);
  });
  return details;
}

export function statsContent(view: ReadingStats, selection: StatsSelection, group: boolean, change: (selection: StatsSelection) => void, profile?: (id:number)=>void) {
  const content = document.createDocumentFragment();
  content.append(filters(view, selection, group, change), metrics(view));
  content.append(element('p', 'detail-state', group
    ? 'Totals include pages credited to this challenge. A group streak counts dates when anyone in the group read.'
    : 'Totals use the pages you logged across the selected sources. Dates use East Africa Time.'));
  if (!view.totalPages) content.append(element('p', 'notice', 'No reading pages in this period yet.'));
  if (view.members?.length) {
    const section = element('section', 'stats-section');
    const owner = view.members[0]?.activeDays !== undefined;
    section.append(element('h3', undefined, owner ? 'Owner dashboard' : 'Member contributions'));
    const table = element('table', 'stats-table');
    const header = table.createTHead().insertRow();
    for (const label of owner ? ['Reader', 'Pages', 'Active days', 'Last read'] : ['Reader', 'Pages']) {
      const column = element('th', undefined, label);
      column.scope = 'col';
      header.append(column);
    }
    const body = table.createTBody();
    for (const member of view.members) {
      const row = body.insertRow();
      row.insertCell().append(button(member.name,()=>profile?.(member.readerId),'history-book-link'));
      row.insertCell().textContent = number.format(member.pages);
      if (owner) {
        row.insertCell().textContent = number.format(member.activeDays ?? 0);
        row.insertCell().textContent = member.lastRead ? labelDate(member.lastRead) : '—';
      }
    }
    section.append(table);
    content.append(section);
  }
  const charts = element('div', 'stats-charts');
  charts.append(readingCalendar(view.days), weeklyPages(view.days), weekdayPages(view.days), dataTable(view.days));
  content.append(charts);
  return content;
}
