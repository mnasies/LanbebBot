import type { MiniAppReadingDays } from './contracts';
import { button, element } from './dom.js';

const outcomes = { none: 'No reading recorded', below: 'Below target', met: 'Target met' };

export function readingDayCards(data: MiniAppReadingDays, profile:(id:number)=>void, adjust: (row: MiniAppReadingDays['results'][number]) => void) {
  const view = document.createDocumentFragment();
  const deadline = new Date(data.deadline).toLocaleString(undefined, {
    timeZone: 'Africa/Addis_Ababa', dateStyle: 'medium', timeStyle: 'short',
  });
  view.append(element('p', 'detail-state', `Today’s reporting deadline is ${deadline} EAT.`));
  view.append(element('p', 'detail-state', `Detailed results start ${data.policyFrom}. Earlier amounts appear in balances.`));
  if (!data.results.length) view.append(element('p', 'notice', 'There are no finalized reading days to show yet.'));
  const list = element('div', 'challenge-list');
  for (const row of data.results) {
    const card = element('article', 'reading-summary');
    card.append(button(`${row.name} · ${row.date}`,()=>profile(row.readerId),'history-book-link'),
      element('p', 'detail-state', `${outcomes[row.outcome]} · ${row.pages}/${row.goal} pages`));
    if (row.recipients.length) {
      card.append(element('p','detail-state',row.penaltyBirr+' ETB each to'));
      row.recipients.forEach((name,i)=>card.append(button(name,()=>profile(row.recipientIds[i]!),'history-book-link'),' '));
    }
    if (row.adjustmentReason) {
      card.append(element('p', 'notice', `Adjusted from ${row.originalPages} pages. ${row.adjustmentReason}`));
    }
    if (data.owner) card.append(button('Adjust result', () => adjust(row), 'back-button'));
    list.append(card);
  }
  view.append(list);
  return view;
}

export function adjustmentForm(pages: number) {
  const form = element('form', 'challenge-form');
  form.append(element('p', 'detail-state', 'This updates the day’s result and any charge. The original reading log stays in Library.'));
  const pagesLabel = element('label', 'form-field', 'Adjusted pages');
  const pagesInput = element('input');
  pagesInput.type = 'number';
  pagesInput.min = '0';
  pagesInput.max = '2500000';
  pagesInput.value = String(pages);
  pagesInput.required = true;
  pagesLabel.append(pagesInput);
  const reasonLabel = element('label', 'form-field', 'Reason visible to the reader');
  const reason = element('textarea');
  reason.maxLength = 300;
  reason.required = true;
  reasonLabel.append(reason);
  form.append(pagesLabel, reasonLabel);
  return { form, values: () => ({ pages: pagesInput.valueAsNumber, reason: reason.value }) };
}
