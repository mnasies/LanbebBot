import type {
  ChallengeRole, MiniAppChallengeDetails, MiniAppChallengeList, MiniAppChallengeSummary,
  MiniAppError, MiniAppPublicPage,
} from './contracts';

const roles: Record<ChallengeRole, string> = {
  owner: 'Owner',
  member: 'Member',
  pending: 'Pending approval',
  visitor: '',
};

const statuses = { active: 'Active', paused: 'Paused', ended: 'Ended' };

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K, className?: string, content?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function button(label: string, click: () => void, className?: string): HTMLButtonElement {
  const node = element('button', className, label);
  node.type = 'button';
  node.addEventListener('click', click);
  return node;
}

function visibility(item: MiniAppChallengeSummary): string {
  return item.visibility === 'public' ? 'Public' : 'Private';
}

function summaryCard(item: MiniAppChallengeSummary, open: () => void): HTMLButtonElement {
  const card = button('', open, 'challenge-card');
  const title = element('span', 'challenge-name', item.name);
  const meta = element('span', 'challenge-meta', `${visibility(item)} · ${item.penaltyBirr} ETB per missed day`);
  card.append(title, meta, element(
    'span', 'status-pill', item.role === 'visitor' || item.status !== 'active' ? statuses[item.status] : roles[item.role]
  ));
  return card;
}

function ruleLabel(rule: MiniAppChallengeDetails['rules'][number]): string {
  try {
    const params = JSON.parse(rule.params) as { count?: unknown; pages?: unknown } | null;
    if (rule.type === 'min_books' && typeof params?.count === 'number') {
      return `Commit to at least ${params.count} ${params.count === 1 ? 'book' : 'books'}`;
    }
    if (rule.type === 'min_pages_per_day' && typeof params?.pages === 'number') {
      return `Commit to at least ${params.pages} pages a day`;
    }
  } catch {
    return rule.type;
  }
  return `${rule.type} · ${rule.params}`;
}

class RequestError extends Error {
  constructor(readonly code: MiniAppError['error']) {
    super(code);
  }
}

export function showChallenges(token: string, closeApp?: () => void): void {
  const area = document.querySelector<HTMLElement>('#challenges')!;
  const panel = document.querySelector<HTMLElement>('#challenge-panel')!;
  const mineTab = document.querySelector<HTMLButtonElement>('#my-challenges')!;
  const browseTab = document.querySelector<HTMLButtonElement>('#browse-challenges')!;
  let currentRequest = 0;
  area.hidden = false;

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${token}`);
    const response = await fetch(path, { ...init, headers });
    if (!response.ok) {
      const failure = await response.json() as MiniAppError;
      throw new RequestError(failure.error);
    }
    return await response.json() as T;
  }

  function select(tab?: 'mine' | 'browse') {
    mineTab.setAttribute('aria-pressed', String(tab === 'mine'));
    browseTab.setAttribute('aria-pressed', String(tab === 'browse'));
  }

  async function show<T>(
    title: string, load: () => Promise<T>, render: (data: T, heading: HTMLElement) => void, back?: () => void,
  ) {
    const requestId = ++currentRequest;
    const header = element('div', 'page-heading');
    if (back) header.append(button('← Back', back, 'back-button'));
    const heading = element('h2', undefined, title);
    header.append(heading);
    panel.replaceChildren(header, element('p', 'notice', 'Loading…'));
    panel.setAttribute('aria-busy', 'true');
    try {
      const data = await load();
      if (requestId !== currentRequest) return;
      panel.replaceChildren(header);
      render(data, heading);
    } catch (error) {
      if (requestId !== currentRequest) return;
      const messages: Partial<Record<MiniAppError['error'], string>> = {
        invalid_session: 'Close Lanbeb and reopen it from Telegram to sign in.',
        invalid_invite: 'This invite link is invalid or no longer exists.',
        expired_invite: 'This invite link has expired.',
        exhausted_invite: 'This invite link has reached its maximum number of uses.',
        not_found: 'This challenge is unavailable.',
      };
      const message = error instanceof RequestError ? messages[error.code] : undefined;
      panel.replaceChildren(header, element('p', 'notice', message ?? 'Could not load this page. Try again.'));
    } finally {
      if (requestId === currentRequest) panel.setAttribute('aria-busy', 'false');
    }
  }

  function detail(item: MiniAppChallengeDetails, title: HTMLElement) {
    title.textContent = item.name;
    panel.append(element('p', 'detail-state', [
      visibility(item), statuses[item.status], roles[item.role],
    ].filter(Boolean).join(' · ')));
    if (item.description) panel.append(element('p', 'description', item.description));

    const facts = element('dl', 'challenge-facts');
    for (const [label, value] of [
      ['Owner', item.ownerName ?? 'Unknown'],
      ['Penalty', `${item.penaltyBirr} ETB per missed day`],
      ['Start date', `${item.startDate} (EAT)`],
      ['Grace period', `${item.gracePeriodDays} ${item.gracePeriodDays === 1 ? 'day' : 'days'}`],
      ['Members', String(item.memberCount)],
    ]) {
      const row = element('div');
      row.append(element('dt', undefined, label), element('dd', undefined, value));
      facts.append(row);
    }
    panel.append(facts, element('h3', undefined, 'Rules'));
    if (item.rules.length > 0) {
      const rules = element('ul', 'rules');
      for (const rule of item.rules) rules.append(element('li', undefined, ruleLabel(rule)));
      panel.append(rules);
    } else {
      panel.append(element('p', 'notice', 'No additional rules.'));
    }

    if (item.role === 'pending') {
      panel.append(element('p', 'notice', 'Your join request is waiting for the owner’s approval.'));
    } else if (closeApp) {
      if (item.role === 'owner' && item.pendingCount > 0) {
        panel.append(element('p', 'notice', `Pending requests: ${item.pendingCount}`));
      }
      const label = item.role === 'owner' ? 'Manage in Telegram'
        : item.role === 'member' && item.needsInitialBooks ? 'Set up books in Telegram'
        : item.role === 'visitor' && item.status === 'active' ? 'Join in Telegram'
        : 'Return to Telegram';
      panel.append(button(label, closeApp, 'primary-button'));
    }
  }

  function openChallenge(id: number, back: () => void) {
    void show('Challenge details', () => request<MiniAppChallengeDetails>(`/api/challenges/${id}`), detail, back);
  }

  function showMine() {
    select('mine');
    void show('My Challenges', () => request<MiniAppChallengeList>('/api/me/challenges'), ({ challenges }) => {
      if (!challenges.length) {
        panel.append(element('p', 'notice', 'You haven’t joined any challenges yet.'));
        panel.append(button('Browse challenges', () => showBrowse(0), 'primary-button'));
        return;
      }
      const cards = element('div', 'challenge-list');
      for (const item of challenges) cards.append(summaryCard(item, () => openChallenge(item.id, showMine)));
      panel.append(cards);
    });
  }

  function showBrowse(page: number) {
    select('browse');
    void show('Browse Challenges', () => request<MiniAppPublicPage>(`/api/challenges?page=${page}`), (result) => {
      if (!result.challenges.length) {
        panel.append(element('p', 'notice', 'There are no public challenges open right now.'));
        return;
      }
      const cards = element('div', 'challenge-list');
      const back = () => showBrowse(result.page);
      for (const item of result.challenges) cards.append(summaryCard(item, () => openChallenge(item.id, back)));
      panel.append(cards);
      if (result.totalPages > 1) {
        const pagination = element('nav', 'pagination');
        pagination.setAttribute('aria-label', 'Challenge pages');
        const previous = button('Previous', () => showBrowse(result.page - 1));
        const next = button('Next', () => showBrowse(result.page + 1));
        previous.disabled = result.page === 0;
        next.disabled = result.page + 1 === result.totalPages;
        pagination.append(previous, element('span', undefined, `Page ${result.page + 1} of ${result.totalPages}`), next);
        panel.append(pagination);
      }
    });
  }

  mineTab.addEventListener('click', showMine);
  browseTab.addEventListener('click', () => showBrowse(0));
  const invite = new URLSearchParams(window.location.hash.slice(1).replace('?', '&')).get('invite');
  if (invite !== null) {
    select();
    void show('Challenge invitation', () => request<MiniAppChallengeDetails>('/api/invites/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: invite }),
    }), detail, showMine);
  } else {
    showMine();
  }
}
