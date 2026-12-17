import type {
  ChallengeRole, MiniAppChallengeDetails, MiniAppChallengeList, MiniAppChallengeSummary,
  MiniAppError, MiniAppJoinRequest, MiniAppPublicPage,
  MiniAppLogEntry, MiniAppReadingChallenges, MiniAppReadingOptions, MiniAppSavedLog, MiniAppToday,
  MiniAppMemberDetails, MiniAppMemberProgress,
  MiniAppBalances, MiniAppChallengeBalance,
  MiniAppChallengeAction,
} from './contracts';
import { booksForm, challengeDetailsForm, challengeForm } from './challenge-forms.js';
import { button, element } from './dom.js';
import { readingForm } from './logging.js';
import { todayContent } from './today.js';
import { memberDetails, memberList } from './member-progress.js';
import { balanceSummary, challengeBalance } from './balances.js';

const roles: Record<ChallengeRole, string> = {
  owner: 'Owner',
  member: 'Member',
  pending: 'Pending approval',
  visitor: '',
};

const statuses = { active: 'Active', paused: 'Paused', ended: 'Ended' };
const activityLabels: Record<MiniAppChallengeAction, [string, string]> = {
  pause: ['Pause challenge', 'Pause reading expectations starting today in EAT.'],
  resume: ['Resume challenge', 'Resume reading expectations starting today in EAT.'],
  end: ['End challenge', 'End participation today in EAT and keep the challenge history.'],
  archive: ['Archive challenge', 'Move this challenge to Archived and keep its history.'],
  restore: ['Restore challenge', 'Return this challenge to the challenge list in its prior state.'],
  close_enrollment: ['Close enrollment', 'Stop new applications. Existing members can keep reading and pending requests can still be reviewed.'],
  open_enrollment: ['Open enrollment', 'Allow new applications again. Existing valid invitations can be used.'],
};

function statusLabel(item: MiniAppChallengeSummary) {
  return item.archivedOn ? 'Archived' : statuses[item.status];
}

function penaltyLabel(amount: number) {
  return amount === 0 ? 'No penalty' : `${amount} ETB per missed day`;
}

function visibility(item: MiniAppChallengeSummary): string {
  return item.visibility === 'public' ? 'Public' : 'Private';
}

function summaryCard(item: MiniAppChallengeSummary, open: () => void): HTMLButtonElement {
  const card = button('', open, 'challenge-card');
  const title = element('span', 'challenge-name', item.name);
  const meta = element('span', 'challenge-meta', `${visibility(item)} · ${penaltyLabel(item.penaltyBirr)}`);
  card.append(title, meta, element(
    'span', 'status-pill', item.role === 'visitor' || item.status !== 'active' || item.archivedOn ? statusLabel(item) : roles[item.role]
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
  constructor(readonly code: MiniAppError['error'], readonly details?: string[]) {
    super(code);
  }
}

function requestMessages(error: unknown): string[] {
  const messages: Partial<Record<MiniAppError['error'], string>> = {
    invalid_session: 'Close Lanbeb and reopen it from Telegram to sign in.',
    invalid_invite: 'This invite link is invalid or no longer exists.',
    expired_invite: 'This invite link has expired.',
    exhausted_invite: 'This invite link has reached its maximum number of uses.',
    not_found: 'This challenge or request is unavailable.',
    invalid_field: 'Check the form values and try again.',
    not_pending: 'This request was already reviewed.',
  };
  if (error instanceof RequestError) {
    if (error.details?.length) return error.details;
    return [messages[error.code] ?? 'Could not complete this action. Try again.'];
  }
  return ['Could not complete this action. Try again.'];
}

export function showChallenges(token: string, closeApp?: () => void): void {
  const area = document.querySelector<HTMLElement>('#challenges')!;
  const panel = document.querySelector<HTMLElement>('#challenge-panel')!;
  const mineTab = document.querySelector<HTMLButtonElement>('#my-challenges')!;
  const todayTab = document.querySelector<HTMLButtonElement>('#today-tab')!;
  let currentRequest = 0;
  area.hidden = false;

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${token}`);
    const response = await fetch(path, { ...init, headers });
    if (!response.ok) {
      const failure = await response.json() as MiniAppError;
      throw new RequestError(failure.error, failure.reasons);
    }
    return await response.json() as T;
  }

  function post<T>(path: string, data: unknown = {}): Promise<T> {
    return request<T>(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
  }

  function select(tab?: 'mine' | 'today') {
    mineTab.setAttribute('aria-pressed', String(tab === 'mine'));
    todayTab.setAttribute('aria-pressed', String(tab === 'today'));
  }

  function page(title: string, back?: () => void) {
    const id = ++currentRequest;
    const header = element('div', 'page-heading');
    if (back) header.append(button('← Back', back, 'back-button'));
    const heading = element('h2', undefined, title);
    header.append(heading);
    panel.replaceChildren(header);
    panel.setAttribute('aria-busy', 'false');
    return { id, header, heading };
  }

  async function show<T>(
    title: string, load: () => Promise<T>, render: (data: T, heading: HTMLElement) => void, back?: () => void,
  ) {
    const { id: requestId, header, heading } = page(title, back);
    panel.append(element('p', 'notice', 'Loading…'));
    panel.setAttribute('aria-busy', 'true');
    try {
      const data = await load();
      if (requestId !== currentRequest) return;
      panel.replaceChildren(header);
      render(data, heading);
    } catch (error) {
      if (requestId !== currentRequest) return;
      panel.replaceChildren(header, element('p', 'notice', requestMessages(error).join(' ')));
    } finally {
      if (requestId === currentRequest) panel.setAttribute('aria-busy', 'false');
    }
  }

  function showForm<T>(
    title: string, back: () => void, form: HTMLFormElement, submitLabel: string,
    save: () => Promise<T>, success: (data: T) => void, unconfirmed: () => void,
  ) {
    const { id } = page(title, back);
    const feedback = element('div', 'form-feedback');
    feedback.setAttribute('role', 'alert');
    const submit = element('button', 'primary-button', submitLabel);
    submit.type = 'submit';
    form.append(feedback, submit);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      feedback.replaceChildren();
      submit.textContent = 'Saving…';
      try {
        const result = await save();
        if (id === currentRequest) success(result);
      } catch (error) {
        if (id !== currentRequest) return;
        if (!(error instanceof RequestError) || error.code === 'app_unavailable') {
          unconfirmed();
          return;
        }
        feedback.replaceChildren(...requestMessages(error).map((message) => element('p', undefined, message)));
      } finally {
        submit.disabled = false;
        submit.textContent = submitLabel;
      }
    });
    panel.append(form);
  }

  function showCreate(back: () => void = showMine) {
    const { form, values } = challengeForm();
    showForm('Create Challenge', back, form, 'Create challenge',
      () => post<{ challengeId: number }>('/api/challenges', values()),
      ({ challengeId }) => openChallenge(challengeId, back, 'Challenge created.'),
      () => showMine('The save couldn’t be confirmed. Check your challenges before trying again.'));
  }

  function showBooks(item: MiniAppChallengeDetails, back: () => void, after: () => void, invite?: string) {
    const joining = item.role === 'visitor';
    const { form, values } = booksForm();
    showForm(joining ? 'Request to join' : 'Set up your books', back, form, joining ? 'Send join request' : 'Save books',
      () => post(`/api/challenges/${item.id}/${joining ? 'join-requests' : 'commitments'}`, {
        books: values(), inviteToken: invite,
      }),
      after,
      () => showMine('The save couldn’t be confirmed. Check your challenge before trying again.'));
  }

  function inviteAction(id: number) {
    const area = element('div', 'owner-action');
    const result = element('div', 'form-feedback');
    result.setAttribute('role', 'status');
    const generate = button('Generate invite link', async () => {
      generate.disabled = true;
      result.textContent = 'Generating link…';
      try {
        const { inviteUrl } = await post<{ inviteUrl: string }>(`/api/challenges/${id}/invites`);
        const url = element('input');
        url.readOnly = true;
        url.value = inviteUrl;
        url.setAttribute('aria-label', 'Telegram invite link');
        url.addEventListener('focus', () => url.select());
        result.replaceChildren(url, button('Select link', () => { url.focus(); url.select(); }, 'secondary-button'));
      } catch (error) {
        result.textContent = requestMessages(error).join(' ');
      } finally {
        generate.disabled = false;
      }
    }, 'secondary-button');
    area.append(generate, result);
    return area;
  }

  function showQueue(id: number, back: () => void, reviewing: boolean, notice?: string) {
    const path = `/api/challenges/${id}/join-requests`;
    void show('Pending requests', () => request<{ requests: MiniAppJoinRequest[] }>(path), ({ requests }) => {
      const viewId = currentRequest;
      if (notice) panel.append(element('p', 'notice', notice));
      if (!requests.length) panel.append(element('p', 'notice', 'There are no pending join requests.'));
      if (!reviewing && requests.length) panel.append(element('p', 'notice', 'Requests can be reviewed while the challenge is active.'));
      for (const item of requests) {
        const card = element('section', 'request-card');
        card.append(element('h3', undefined, item.name + (item.username ? ` (@${item.username})` : '')));
        const books = element('ul', 'rules');
        for (const book of item.books) {
          books.append(element('li', undefined,
            `${book.bookTitle}${book.bookAuthor ? ` by ${book.bookAuthor}` : ''} · ${book.totalPages} pages · ${book.pagesPerDay}/day`));
        }
        const controls = element('div', 'form-actions');
        async function decide(decision: 'approved' | 'rejected') {
          approve.disabled = reject.disabled = true;
          try {
            await post(`${path}/${item.id}/decision`, { decision });
            if (currentRequest === viewId) showQueue(id, back, reviewing, decision === 'approved' ? 'Request approved.' : 'Request rejected.');
          } catch (error) {
            if (currentRequest === viewId) showQueue(id, back, reviewing, requestMessages(error).join(' '));
          }
        }
        const approve = button('Approve', () => void decide('approved'), 'primary-button');
        const reject = button('Reject', () => void decide('rejected'), 'secondary-button');
        controls.append(approve, reject);
        card.append(books);
        if (reviewing) card.append(controls);
        panel.append(card);
      }
    }, back);
  }

  function showManage(id: number, back: () => void, notice?: string) {
    const detailsPath = `/api/challenges/${id}`;
    const path = detailsPath + '/management';
    const refresh = (message?: string) => showManage(id, back, message);
    void show('Manage challenge', () => request<MiniAppChallengeDetails>(detailsPath), (item) => {
      const settings = item.management;
      if (!settings) return;
      panel.append(
        element('p', 'detail-state', `${item.name} · ${statusLabel(item)}`),
        element('p', 'detail-state', item.acceptingApplications ? 'Accepting applications' : 'Applications closed'),
      );
      if (notice) panel.append(element('p', 'notice', notice));
      if (!item.archivedOn) {
        panel.append(button('Edit details', () => {
          const { form, values } = challengeDetailsForm(item);
          showForm('Edit challenge details', refresh, form, 'Save details',
            () => request(path, {
              method: 'PUT', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...values(), version: settings.version }),
            }),
            () => refresh('Details saved.'),
            () => refresh('The save couldn’t be confirmed. Check the current details.'));
        }, 'primary-button'));
      }
      const controls = element('div', 'form-actions');
      for (const action of settings.actions) {
        const [label, description] = activityLabels[action];
        controls.append(button(label, () => {
          const form = element('form', 'challenge-form');
          form.append(element('p', 'notice', item.name), element('p', 'detail-state', description));
          showForm(label, refresh, form, 'Confirm',
            () => post(path, { action, version: settings.version }),
            () => refresh('Challenge updated.'),
            () => refresh('The update couldn’t be confirmed. Check the current challenge status.'));
        }, 'secondary-button'));
      }
      panel.append(controls);
      if (item.penaltyBirr > 0 && item.status === 'active' && !item.archivedOn) {
        panel.append(element('p', 'detail-state', 'Pause and end controls are available for penalty-free challenges.'));
      }
    }, back);
  }

  function detail(item: MiniAppChallengeDetails, title: HTMLElement, reload: () => void, invite?: string) {
    title.textContent = item.name;
    panel.append(element('p', 'detail-state', [
      visibility(item), statusLabel(item), roles[item.role],
    ].filter(Boolean).join(' · ')));
    if (item.description) panel.append(element('p', 'description', item.description));

    const facts = element('dl', 'challenge-facts');
    for (const [label, value] of [
      ['Owner', item.ownerName ?? 'Unknown'],
      ['Penalty', penaltyLabel(item.penaltyBirr)],
      ['Start date', `${item.startDate} (EAT)`],
      ['End date', item.endDate ? `${item.endDate} (EAT)` : 'Open-ended'],
      ['Enrollment', item.acceptingApplications ? 'Open' : 'Closed'],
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
    }
    if ((item.needsInitialBooks && item.reviewingApplications) || (item.role === 'visitor' && item.acceptingApplications)) {
      const joining = item.role === 'visitor';
      panel.append(button(joining ? 'Request to join' : 'Set up your books',
        () => showBooks(item, reload, () => openChallenge(
          item.id, showMine, joining ? 'Join request sent.' : 'Books saved.',
        ), invite),
        'primary-button'));
    }
    if ((item.role === 'owner' || item.role === 'member') && item.reviewingApplications && !item.needsInitialBooks) {
      panel.append(button('Log reading', () => showReading(item, reload), 'primary-button'));
    }
    if (item.role === 'owner' || item.role === 'member') {
      panel.append(button('Members & Reading', () => showMembers(item.id, item.name, reload), 'secondary-button'));
      panel.append(button('Challenge balances', () => showChallengeBalance(item.id, reload), 'secondary-button'));
    }
    if (item.role === 'owner') {
      panel.append(button('Manage challenge', () => showManage(item.id, reload), 'secondary-button'));
      if (item.acceptingApplications) panel.append(inviteAction(item.id));
      panel.append(button(
        `Pending requests (${item.pendingCount})`, () => showQueue(item.id, reload, item.reviewingApplications), 'secondary-button',
      ));
    }
    if (closeApp) panel.append(button('Return to Telegram', closeApp, 'back-button'));
  }

  function openChallenge(id: number, back: () => void, notice?: string) {
    void show('Challenge details', () => request<MiniAppChallengeDetails>(`/api/challenges/${id}`), (item, heading) => {
      if (notice) panel.append(element('p', 'notice', notice));
      detail(item, heading, () => openChallenge(id, back));
    }, back);
  }

  function showToday() {
    select('today');
    void show('Today', () => request<MiniAppToday>('/api/me/today'), (view) => {
      panel.append(todayContent(view, {
        open: (item) => openChallenge(item.id, showToday),
        log: (item, bookId) => showReading(item, showToday, bookId),
        history: showLogSelection,
        browse: () => showBrowse(0, showToday),
        create: () => showCreate(showToday),
      }));
    });
  }

  function showMine(notice?: string) {
    select('mine');
    void show('My Challenges', () => request<MiniAppChallengeList>('/api/me/challenges'), ({ challenges }) => {
      if (notice) panel.append(element('p', 'notice', notice));
      const controls = element('div', 'form-actions');
      controls.append(
        button('Create Challenge', () => showCreate(), 'primary-button'),
        button('Browse challenges', () => showBrowse(0), 'secondary-button'),
        button('My Balances', showBalances, 'secondary-button'),
        button('Log reading', () => showLogSelection(showMine), 'secondary-button'),
      );
      panel.append(controls);
      if (!challenges.length) {
        panel.append(element('p', 'notice', 'You haven’t joined any challenges yet.'));
        return;
      }
      const cards = element('div', 'challenge-list');
      const archived = element('div', 'challenge-list');
      for (const item of challenges) {
        (item.archivedOn ? archived : cards).append(summaryCard(item, () => openChallenge(item.id, showMine)));
      }
      panel.append(cards);
      if (archived.childElementCount) panel.append(element('h3', undefined, 'Archived'), archived);
    });
  }

  function showBrowse(page: number, backToList: () => void = showMine) {
    select(backToList === showToday ? 'today' : 'mine');
    void show('Browse Challenges', () => request<MiniAppPublicPage>(`/api/challenges?page=${page}`), (result) => {
      if (!result.challenges.length) {
        panel.append(element('p', 'notice', 'There are no public challenges open right now.'));
        return;
      }
      const cards = element('div', 'challenge-list');
      const back = () => showBrowse(result.page, backToList);
      for (const item of result.challenges) cards.append(summaryCard(item, () => openChallenge(item.id, back)));
      panel.append(cards);
      if (result.totalPages > 1) {
        const pagination = element('nav', 'pagination');
        pagination.setAttribute('aria-label', 'Challenge pages');
        const previous = button('Previous', () => showBrowse(result.page - 1, backToList));
        const next = button('Next', () => showBrowse(result.page + 1, backToList));
        previous.disabled = result.page === 0;
        next.disabled = result.page + 1 === result.totalPages;
        pagination.append(previous, element('span', undefined, `Page ${result.page + 1} of ${result.totalPages}`), next);
        panel.append(pagination);
      }
    }, backToList);
  }

  function showLogSelection(back: () => void = showToday) {
    void show('Log Reading', () => request<MiniAppReadingChallenges>('/api/me/loggable-challenges'), ({ challenges }) => {
      if (!challenges.length) {
        panel.append(element('p', 'notice', 'Join or create an active challenge to log reading.'));
        return;
      }
      const list = element('div', 'challenge-list');
      for (const item of challenges) {
        list.append(button(item.name, () => showReading(item, () => showLogSelection(back)), 'challenge-card'));
      }
      panel.append(list);
    }, back);
  }

  function showMembers(id: number, name: string, back: () => void) {
    const path = `/api/challenges/${id}/members`;
    const returnToMembers = () => showMembers(id, name, back);
    void show('Members & Reading', () => request<MiniAppMemberProgress>(path), (result) => {
      panel.append(element('p', 'detail-state', name), memberList(result, (memberId, memberName) => {
        void show(memberName, () => request<MiniAppMemberDetails>(`${path}/${memberId}`), (details) => {
          panel.append(memberDetails(details));
        }, returnToMembers);
      }));
    }, back);
  }

  function showBalances() {
    select('mine');
    void show('My Balances', () => request<MiniAppBalances>('/api/me/balances'), (view) => {
      panel.append(balanceSummary(view, (id) => showChallengeBalance(id, showBalances)));
    }, showMine);
  }

  function showChallengeBalance(id: number, back: () => void) {
    void show('Challenge balances', () => request<MiniAppChallengeBalance>(`/api/challenges/${id}/balance`), (view, heading) => {
      heading.textContent = view.challengeName;
      panel.append(challengeBalance(view));
    }, back);
  }

  function showReading(item: { id: number; name: string }, back: () => void, bookId?: number, logDate?: string) {
    const root = `/api/challenges/${item.id}`;
    void show('Log reading', () => request<MiniAppReadingOptions>(`${root}/my-commitments`), (options) => {
      const viewId = currentRequest;
      panel.append(element('p', 'detail-state', `Counts toward ${options.name}`));
      if (options.firstDate > options.lastDate) {
        panel.append(element('p', 'notice', `Reading starts on ${options.firstDate} (EAT).`));
        return;
      }
      if (!options.books.length) {
        panel.append(element('p', 'notice', 'Set up your books to start logging.'));
        panel.append(button('Open challenge', () => openChallenge(item.id, back), 'primary-button'));
        return;
      }

      const logPath = (book: number, date: string) => `${root}/logs/${book}/${date}`;
      panel.append(readingForm(options, {
        load: (book, date) => request<{ entry: MiniAppLogEntry | null }>(logPath(book, date)),
        save: (book, date, entry) => request<MiniAppSavedLog>(logPath(book, date), {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry),
        }),
        errorText: (error) => requestMessages(error).join(' '),
        saved: (result, savedBook) => {
          if (viewId !== currentRequest) return;
          page(result.wasUpdate ? 'Log updated' : 'Log saved', back);
          panel.append(
            element('p', 'notice', `${result.entry.pagesRead} pages recorded for ${result.date} (EAT).`),
            element('p', 'notice', `${result.targetMet ? 'Daily target met.' : 'Daily progress.'} ${result.totalPagesOnDate}/${result.dailyTarget} pages.`),
          );
          const remaining = Math.max(0, result.dailyTarget - result.totalPagesOnDate);
          if (remaining > 0) panel.append(element('p', 'detail-state', `${remaining} pages remaining for this date.`));
          panel.append(button(back === showToday ? 'Back to Today' : 'Done', back, 'primary-button'));
          panel.append(button('Edit log', () => showReading(item, back, savedBook, result.date), 'secondary-button'));
        },
      }, bookId, logDate));
    }, back);
  }

  mineTab.addEventListener('click', () => showMine());
  todayTab.addEventListener('click', showToday);
  const invite = new URLSearchParams(window.location.hash.slice(1).replace('?', '&')).get('invite');
  function showInvite(token: string) {
    select();
    void show('Challenge invitation', () => post<MiniAppChallengeDetails>('/api/invites/preview', { token }),
      (item, heading) => detail(item, heading, () => showInvite(token), token), showToday);
  }
  if (invite !== null) showInvite(invite);
  else showToday();
}
