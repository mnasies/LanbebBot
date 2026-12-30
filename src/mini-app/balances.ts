import type { MiniAppBalances, MiniAppChallengeBalance } from './contracts';
import { button, element } from './dom.js';

const number = new Intl.NumberFormat('en', { signDisplay: 'never' });
const etb = (amount: number) => `${number.format(amount)} ETB`;

function totals(items: Array<[string, string]>): HTMLDListElement {
  const summary = element('dl', 'challenge-facts');
  for (const [label, value] of items) {
    const cell = element('div');
    cell.append(element('dt', undefined, label), element('dd', undefined, value));
    summary.append(cell);
  }
  return summary;
}

export function balanceSummary(view: MiniAppBalances, open: (id: number) => void): DocumentFragment {
  const content = document.createDocumentFragment();
  if (!view.challenges.length) {
    content.append(element('p', 'notice', 'There are no active or ended challenges to show balances for.'));
    return content;
  }
  const netLabel = view.netOverall > 0 ? 'Net in your favor' : view.netOverall < 0 ? 'Net owed' : 'Net overall';
  content.append(totals([
    ['Total you owe', etb(view.totalOwedByMe)],
    ['Total owed to you', etb(view.totalOwedToMe)],
    [netLabel, etb(view.netOverall)],
  ]));
  for (const challenge of view.challenges) {
    const card = button('', () => open(challenge.challengeId), 'challenge-card');
    card.append(
      element('span', 'challenge-name', challenge.challengeName),
      element('span', 'challenge-meta', `You owe ${etb(challenge.totalOwedByMe)} · Owed to you ${etb(challenge.totalOwedToMe)}`),
    );
    content.append(card);
  }
  return content;
}

export function challengeBalance(view: MiniAppChallengeBalance, profile:(id:number)=>void): DocumentFragment {
  const content = document.createDocumentFragment();
  content.append(
    element('p', 'detail-state', `${etb(view.penaltyBirr)} per missed day · ${view.missedDaysCount} missed days evaluated`),
    totals([['You owe', etb(view.totalOwedByMe)], ['Owed to you', etb(view.totalOwedToMe)]]),
  );
  if (!view.memberBalances.length) content.append(element('p', 'notice', 'No other approved members yet.'));
  for (const member of view.memberBalances) {
    const row = element('section', 'reading-summary');
    const heading = element('div', 'balance-direction');
    const title = member.net > 0 ? `You owe ${member.name}`
      : member.net < 0 ? `${member.name} owes you` : `Even with ${member.name}`;
    heading.append(button(title,()=>profile(member.readerId),'history-book-link'), element('strong', 'balance-value', etb(member.net)));
    row.append(heading);
    if (member.net !== 0) {
      row.append(element('p', 'detail-state', `Before offsetting: ${etb(member.owedToOther)} owed by you · ${etb(member.owedFromOther)} owed to you`));
    }
    content.append(row);
  }
  return content;
}
