import { reportControls, type ReportSettings } from './group-reports.js';
import { socialProfile } from './social.js';
import { settingsForm } from './settings.js';
import type {
  ReaderProfile, ReaderSettings, MiniAppAccount, ChallengeRole, MiniAppChallengeDetails, MiniAppChallengeList, MiniAppChallengeSummary,
  MiniAppError, MiniAppJoinRequest, MiniAppPublicPage,
  MiniAppLogEntry, MiniAppReadingOptions, MiniAppSavedLog, MiniAppToday,
  MiniAppMemberDetails, MiniAppMemberProgress,
  MiniAppBalances, MiniAppChallengeBalance,
  MiniAppChallengeAction, MiniAppLibraryBook, MiniAppLibraryDetail, MiniAppPersonalEntry,
  MiniAppLibraryHistory, MiniAppReadingDays, MiniAppInvite,
} from './contracts';
import { booksForm, challengeDetailsForm, challengeForm, personalBookForm } from './challenge-forms.js';
import { button, element } from './dom.js';
import { readingForm } from './logging.js';
import { todayContent } from './today.js';
import { memberDetails, memberList } from './member-progress.js';
import { balanceSummary, challengeBalance } from './balances.js';
import { bookProgress, historyEntries, historyFilters, type HistorySelection } from './library.js';
import { readingDayCards, adjustmentForm } from './reading-days.js';
import { noticeCards, reminderCards, type Inbox } from './notices.js';
import { inviteCards, inviteForm } from './invites.js';
import { editionCover } from './book-art.js';
import { statsContent, type ReadingStats, type StatsSelection } from './reading-stats.js';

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
  const badge = element(
    'span', 'status-pill', item.role === 'visitor' || item.status !== 'active' || item.archivedOn ? statusLabel(item) : roles[item.role]
  );
  badge.dataset['state'] = item.archivedOn ? 'closed' : item.status === 'ended' ? 'closed'
    : item.status === 'paused' || item.role === 'pending' ? 'waiting' : 'active';
  card.append(title, meta, badge);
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

export function showChallenges(token: string, account: MiniAppAccount, applySettings: (settings: ReaderSettings) => void): void {
  const area = document.querySelector<HTMLElement>('#challenges')!;
  const panel = document.querySelector<HTMLElement>('#challenge-panel')!;
  const mineTab = document.querySelector<HTMLButtonElement>('#my-challenges')!;
  const todayTab = document.querySelector<HTMLButtonElement>('#today-tab')!;
  const libraryTab = document.querySelector<HTMLButtonElement>('#library-tab')!;
  const profileTab = document.querySelector<HTMLButtonElement>('#profile')!;
  const settingsTab = document.querySelector<HTMLButtonElement>('#settings')!;
  const savedNotice = document.querySelector<HTMLElement>('#saved-notice')!;
  let profileSelection: StatsSelection = { weeks: '12', source: 'all' };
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

  function select(tab?: 'mine' | 'today' | 'library' | 'profile' | 'settings') {
    settingsTab.setAttribute('aria-pressed', String(tab === 'settings'));
    profileTab.setAttribute('aria-pressed', String(tab === 'profile'));
    mineTab.setAttribute('aria-pressed', String(tab === 'mine'));
    todayTab.setAttribute('aria-pressed', String(tab === 'today'));
    libraryTab.setAttribute('aria-pressed', String(tab === 'library'));
  }

  function page(title: string, back?: () => void) {
    const id = ++currentRequest;
    savedNotice.hidden = true;
    window.scrollTo(0, 0);
    const header = element('div', 'page-heading');
    if (back) header.append(button('← Back', back, 'back-button'));
    const heading = element('h2', undefined, title);
    header.append(heading);
    panel.replaceChildren(header);
    panel.setAttribute('aria-busy', 'false');
    return { id, header, heading };
  }

  function returnAfterSave(back: () => void, message: string) {
    back();
    savedNotice.textContent = message;
    savedNotice.hidden = false;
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
    title: string, back: (() => void) | undefined, form: HTMLFormElement, submitLabel: string,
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
    void show('Choose books', () => request<{ books: MiniAppLibraryBook[] }>('/api/me/library'), ({ books }) => {
      const { form, values } = booksForm(books);
      if (joining && item.finalizedDaysFrom) {
        form.prepend(element('p', 'detail-state', 'If a reading day closes with zero pages, approved members will see a notice with your name and the date.'));
      }
      showForm(joining ? 'Request to join' : 'Set up your books', back, form, joining ? 'Send join request' : 'Save books',
        () => post(`/api/challenges/${item.id}/${joining ? 'join-requests' : 'commitments'}`, {
          books: values(), inviteToken: invite,
        }),
        after,
        () => showMine('The save couldn’t be confirmed. Check your challenge before trying again.'));
    }, back);
  }

  function showInvites(item: MiniAppChallengeDetails, back: () => void, newUrl?: string) {
    const path = `/api/challenges/${item.id}/invites`;
    const reload = () => showInvites(item, back);
    void show('Invite links', () => request<{ invites: MiniAppInvite[] }>(path), ({ invites }) => {
      if (newUrl) {
        const url = element('input');
        url.readOnly = true;
        url.value = newUrl;
        url.setAttribute('aria-label', 'Telegram invite link');
        url.addEventListener('focus', () => url.select());
        const label = element('label', 'form-field', 'New invite link');
        label.append(url);
        panel.append(label);
      }
      if (item.acceptingApplications) panel.append(button('Generate invite link', () => {
        const { form, values } = inviteForm();
        showForm('Create invite link', reload, form, 'Create link', () => post<{ inviteUrl: string }>(path, values()),
          ({ inviteUrl }) => showInvites(item, back, inviteUrl), reload);
      }, 'primary-button'));
      panel.append(inviteCards(invites, (id) => {
        const form = element('form', 'challenge-form');
        form.append(element('p', 'notice', 'Revoke this link for future applications. Existing requests will stay in the queue.'));
        showForm('Revoke invite link', reload, form, 'Revoke link', () => post(`${path}/${id}/revoke`), reload, reload);
      }));
    }, back);
  }

  function confirmParticipation(
    id: number, reason: 'withdraw' | 'leave' | 'remove', back: () => void, membershipId?: number,
  ) {
    const label = { withdraw: 'Withdraw application', leave: 'Leave challenge', remove: 'Remove member' }[reason];
    const form = element('form', 'challenge-form');
    form.append(element('p', 'notice', reason === 'withdraw'
      ? 'The owner can no longer approve this application. You can apply again when enrollment is open.'
      : 'Access ends immediately. Reading history and earlier balances are kept. Reading expectations end tomorrow in EAT.'));
    showForm(label, back, form, label, () => post(`/api/challenges/${id}/participation`, { reason, membershipId }),
      reason === 'remove' ? back : () => showMine(reason === 'leave' ? 'You left the challenge.' : 'Application withdrawn.'), back);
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
        card.append(button(item.name + (item.username ? ` (@${item.username})` : ''),()=>showReader(item.readerId,()=>showQueue(id,back,reviewing)),'history-book-link'));
        const books = element('ul', 'rules');
        for (const book of item.books) {
          books.append(element('li', undefined,
            `${book.bookTitle}${book.bookAuthor ? ` by ${book.bookAuthor}` : ''} · ${book.totalPages} pages · ${book.pagesPerDay}/day${book.startingPage ? ` · Starts at page ${book.startingPage + 1}` : ''}`));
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

  function showReports(id:number,back:()=>void) {
    const path = `/api/challenges/${id}/reports`;
    void show('Telegram group reports',()=>request<ReportSettings>(path),state=>{
      panel.append(reportControls(state,data=>post<ReportSettings>(path,data),()=>showReports(id,back)));
    },back);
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
      const members = element('div', 'action-list');
      members.append(
        button(`Pending requests (${item.pendingCount})`, () => showQueue(id, refresh, item.reviewingApplications), 'secondary-button'),
        button('Invite links', () => showInvites(item, refresh), 'secondary-button'),
      );
      panel.append(members);
      if (!item.archivedOn) {
        if (item.status!=='ended') members.append(button('Telegram group reports',()=>showReports(id,refresh),'secondary-button'));
        members.append(button('Edit details', () => {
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
      const controls = element('div', 'action-list');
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
      controls.append(button('Delete challenge', () => {
        const form = element('form', 'challenge-form');
        form.append(element('p', 'notice', `Permanently delete “${item.name}”, including its reading logs, balances, and invite links? Personal books and private logs will stay in each reader’s library.`));
        showForm('Delete challenge', refresh, form, 'Permanently delete challenge',
          () => request(detailsPath, { method: 'DELETE' }),
          () => showMine('Challenge deleted.'),
          () => showMine('Check your challenges to see whether the deletion succeeded.'));
      }, 'secondary-button'));
      panel.append(controls);
      if (item.penaltyBirr > 0 && !item.finalizedDaysFrom && item.status === 'active' && !item.archivedOn) {
        panel.append(element('p', 'detail-state', 'Pause and end controls are available for penalty-free challenges.'));
      }
    }, back);
  }

  function detail(item: MiniAppChallengeDetails, title: HTMLElement, reload: () => void, invite?: string) {
    title.textContent = item.name;
    const subtitle = element('p', 'challenge-subtitle');
    subtitle.append(element('span', 'status-pill', statusLabel(item)),
      element('span', undefined, [visibility(item), roles[item.role]].filter(Boolean).join(' · ')));
    panel.append(subtitle);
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
      if (label==='Owner' && item.ownerName) row.lastElementChild!.replaceChildren(button(item.ownerName,()=>showReader(item.ownerReaderId,reload),'history-book-link'));
      facts.append(row);
    }
    const info = element('details', 'challenge-rules');
    info.open = item.role === 'visitor';
    info.append(element('summary', undefined, 'Challenge rules and details'), facts);
    if (item.rules.length > 0) {
      info.append(element('h3', undefined, 'Rules'));
      const rules = element('ul', 'rules');
      for (const rule of item.rules) rules.append(element('li', undefined, ruleLabel(rule)));
      info.append(rules);
    }
    panel.append(info);

    const actions = element('div', 'action-list');
    panel.append(actions);
    if (item.role === 'pending') {
      panel.append(element('p', 'notice', 'Your join request is waiting for the owner’s approval.'));
      actions.append(button('Withdraw application', () => confirmParticipation(item.id, 'withdraw', reload), 'secondary-button'));
    }
    if (item.applicationStatus === 'declined') {
      panel.append(element('p', 'notice', 'Your last application was declined.'));
    }
    if ((item.needsInitialBooks && item.reviewingApplications) || (item.role === 'visitor' && item.acceptingApplications)) {
      const joining = item.role === 'visitor';
      actions.append(button(joining ? 'Request to join' : 'Set up your books',
        () => showBooks(item, reload, () => {
          if (invite) openChallenge(item.id, showMine, joining ? 'Join request sent.' : 'Books saved.');
          else returnAfterSave(reload, joining ? 'Join request sent.' : 'Books saved.');
        }, invite),
        'primary-button'));
    }
    if ((item.role === 'owner' || item.role === 'member') && item.reviewingApplications && !item.needsInitialBooks) {
      actions.append(button('Log reading', () => showReading(item, reload), 'primary-button'));
      if (item.penaltyBirr === 0 || item.finalizedDaysFrom) actions.append(button('Switch a book', () => showSwitchBooks(item, reload), 'secondary-button'));
    } else if ((item.role === 'owner' || item.role === 'member') && (item.finalizedDaysFrom || (item.status === 'active' && !item.archivedOn)) && !item.needsInitialBooks) {
      actions.append(button('Edit open reading dates', () => showReading(item, reload), 'secondary-button'));
    }
    if (item.role === 'owner' || item.role === 'member') {
      actions.append(button('Challenge dashboard', () => showChallengeStats(item.id, reload), 'secondary-button'));
      actions.append(button('Members & Reading', () => showMembers(item, reload), 'secondary-button'));
      actions.append(button('Challenge balances', () => showChallengeBalance(item.id, reload), 'secondary-button'));
      if (item.finalizedDaysFrom) {
        actions.append(button('Reading days', () => showReadingDays(item.id, reload), 'secondary-button'));
      }
    }
    if (item.role === 'owner') {
      actions.append(button('Manage challenge', () => showManage(item.id, reload), 'secondary-button'));

    }
    if (item.role === 'member' && item.canChangeParticipation) {
      actions.append(button('Leave challenge', () => confirmParticipation(item.id, 'leave', reload), 'back-button'));
    }
  }

  function openChallenge(id: number, back: () => void, notice?: string) {
    void show('Challenge details', () => request<MiniAppChallengeDetails>(`/api/challenges/${id}`), (item, heading) => {
      if (notice) panel.append(element('p', 'notice', notice));
      detail(item, heading, () => openChallenge(id, back));
    }, back);
  }

  function showSwitchBooks(item: MiniAppChallengeDetails, back: () => void, notice?: string) {
    const root = `/api/challenges/${item.id}`;
    const refresh = (message?: string) => showSwitchBooks(item, back, message);
    void show('Switch a challenge book', () => request<MiniAppReadingOptions>(root + '/my-commitments'), ({ books }) => {
      if (notice) panel.append(element('p', 'notice', notice));
      const eligible = books.filter((book) => book.canReplace);
      if (!eligible.length) {
        panel.append(element('p', 'notice', 'There are no books available to switch today.'));
        return;
      }
      panel.append(element('p', 'detail-state', 'The replacement starts tomorrow in East Africa Time. Your earlier entries stay in history.'));
      for (const book of eligible) {
        panel.append(button(book.title, () => {
          void show('Choose a replacement', () => request<{ books: MiniAppLibraryBook[] }>('/api/me/library'), (library) => {
            const { form, values } = booksForm(library.books.filter((item) => item.id !== book.libraryBookId), true);
            showForm('Replace ' + book.title, refresh, form, 'Schedule replacement',
              () => post<{ effectiveOn: string }>(root + '/replace-book', { commitmentId: book.id, book: values()[0] }),
              ({ effectiveOn }) => refresh(`Replacement starts ${effectiveOn} (EAT).`),
              () => refresh('Check the current challenge books before retrying.'));
          }, refresh);
        }, 'challenge-card'));
      }
    }, back);
  }

  function librarySections(active: 'Reading' | 'Completed' | 'Archived' | 'History') {
    const sections = element('nav', 'library-sections');
    sections.setAttribute('aria-label', 'Library views');
    for (const name of ['Reading', 'Completed', 'Archived', 'History'] as const) {
      const tab = button(name, () => name === 'History' ? showHistory() : showLibrary(name));
      tab.setAttribute('aria-pressed', String(name === active));
      sections.append(tab);
    }
    panel.append(sections);
  }

  function showSettings() {
    select('settings');
    void show('Settings', () => request<ReaderSettings>('/api/me/settings'), (settings) => {
      const { form, values } = settingsForm(settings, [account.firstName, account.lastName].filter(Boolean).join(' '));
      showForm('Settings', undefined, form, 'Save settings', () => request<ReaderSettings>('/api/me/settings', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values()),
      }), (saved) => {
        account.settings = saved;
        applySettings(saved);
        returnAfterSave(()=>showReader(account.id,showToday), 'Settings saved.');
      }, showSettings);
    });
  }

  function showReader(id: number, back: () => void) {
    select(id===account.id ? 'profile' : undefined);
    void show('', async () => {
      try { return await request<ReaderProfile>(`/api/readers/${id}`); }
      catch (error) {
        if (error instanceof RequestError && error.code==='not_found') return null;
        throw error;
      }
    }, (reader, heading) => {
      if (!reader) {
        panel.append(element('p','notice','This profile is private or unavailable.'));
        return;
      }
      heading.remove();
      const tools = id===account.id ? { edit:showSettings, stats:showProfile, balances:showBalances } : undefined;
      panel.append(socialProfile(reader,id,group=>openChallenge(group,()=>showReader(id,back)),tools));
    }, back);
  }

  function showProfile() {
    select('profile');
    const params = new URLSearchParams({ ...profileSelection });
    void show('Reading profile', () => request<ReadingStats>(`/api/me/stats?${params}`), (view) => {
      panel.append(element('h3', 'profile-stats-heading', 'Reading stats'), statsContent(view, profileSelection, false, (next) => {
        profileSelection = next;
        showProfile();
      }));
    });
    const identity = element('div', 'profile-identity');
    const name = account.settings?.displayName || [account.firstName, account.lastName].filter(Boolean).join(' ');
    identity.append(button(name,()=>showReader(account.id,showProfile),'history-book-link'));
    if (account.username) identity.append(button(`@${account.username}`,()=>showReader(account.id,showProfile),'history-book-link'));
    const overview = element('div', 'profile-overview');
    overview.append(identity, button('My balances', showBalances, 'secondary-button'));
    panel.querySelector('.page-heading')!.append(overview);
  }

  function showChallengeStats(id: number, back: () => void, selection: StatsSelection = { weeks: '12', source: 'all' }) {
    void show('Challenge dashboard', () => request<ReadingStats>(`/api/challenges/${id}/stats?weeks=${selection.weeks}`),
      (view) => panel.append(statsContent(view, selection, true, (next) => showChallengeStats(id, back, next),reader=>showReader(reader,()=>showChallengeStats(id,back,selection)))), back);
  }

  function showLibrary(section: 'Reading' | 'Completed' | 'Archived' = 'Reading', pageIndex = 0) {
    select('library');
    void show('Library', () => request<{ books: MiniAppLibraryBook[] }>('/api/me/library' + (section === 'Archived' ? '?archived=1' : '')), ({ books }) => {
      const back = () => showLibrary(section, pageIndex);
      librarySections(section);
      const items = section === 'Archived' ? books : books.filter((book) => (book.position >= book.totalPages) === (section === 'Completed'));
      const pageSize = 15;
      if (section === 'Reading') panel.append(button('Add a personal book', () => showAddBook(back), 'primary-button'));
      if (!items.length) {
        panel.append(element('p', 'notice', section === 'Reading' ? 'Add a book to track your reading.' : section === 'Archived' ? 'Archived books appear here.' : 'Books you finish appear here.'));
        return;
      }
      const list = element('div', 'challenge-list');
      for (const book of items.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize)) {
        const card = button('', () => showLibraryBook(book.id, back), 'challenge-card library-book');
        card.append(editionCover(book.title), element('span', 'challenge-name book-title', book.title),
          element('span', 'challenge-meta', [book.author, `Page ${book.position} of ${book.totalPages}`].filter(Boolean).join(' · ')),
          bookProgress(book));
        list.append(card);
      }
      panel.append(list);
      const pages = Math.ceil(items.length / pageSize);
      if (pages > 1) pagination(pageIndex, pageIndex + 1 < pages, (next) => showLibrary(section, next));
    });
  }

  function pagination(index: number, hasNext: boolean, go: (page: number) => void) {
    const nav = element('nav', 'pagination');
    nav.setAttribute('aria-label', 'Pages');
    const previous = button('Previous', () => go(index - 1));
    const next = button('Next', () => go(index + 1));
    previous.disabled = index === 0;
    next.disabled = !hasNext;
    nav.append(previous, element('span', undefined, `Page ${index + 1}`), next);
    panel.append(nav);
  }

  function showHistory(filters: HistorySelection = {}, cursors: string[] = []) {
    select('library');
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
    const before = cursors.at(-1);
    if (before) params.set('before', before);
    void show('Library', () => Promise.all([
      request<{ books: MiniAppLibraryBook[] }>('/api/me/library'),
      request<MiniAppLibraryHistory>(`/api/me/library/history?${params}`),
    ]), ([{ books }, history]) => {
      librarySections('History');
      panel.append(historyFilters(books, history, filters, (selection) => showHistory(selection)));
      if (!history.entries.length) {
        panel.append(element('p', 'notice', 'No reading entries match these filters.'));
        if (!books.length) panel.append(button('Add a personal book', () => showAddBook(() => showHistory()), 'primary-button'));
      } else {
        panel.append(historyEntries(history.entries, (id) => showLibraryBook(id, () => showHistory(filters, cursors))));
      }
      if (history.next || cursors.length) pagination(cursors.length, history.next !== null, (next) => {
        if (next < cursors.length) showHistory(filters, cursors.slice(0, -1));
        else if (history.next) showHistory(filters, [...cursors, history.next]);
      });
    });
  }

  function showAddBook(back: () => void) {
    const { form, values } = personalBookForm();
    showForm('Add a personal book', back, form, 'Add book',
      () => post<{ book: MiniAppLibraryBook }>('/api/me/library', values()),
      ({ book }) => showLibraryBook(book.id, back),
      showLibrary);
  }

  function showLibraryBook(id: number, back: () => void) {
    const self = () => showLibraryBook(id, back);
    void show('Book', () => request<MiniAppLibraryDetail>(`/api/me/library/${id}`), ({ book, history, links, revision }, heading) => {
      heading.textContent = book.title;
      if (book.author) panel.append(element('p', 'detail-state', book.author));
      const summary = element('div', 'reading-summary edition-summary');
      const position = element('div', 'book-card-text');
      position.append(element('p', 'book-position', `Page ${book.position} of ${book.totalPages}`), bookProgress(book));
      summary.append(editionCover(book.title), position);
      panel.append(summary);
      if (!book.archived) panel.append(button('Log privately', () => showPersonalReading(book.id, self), 'primary-button'));
      function confirm(action: 'archive' | 'restore' | 'delete') {
        const form = element('form','challenge-form');
        if (action === 'delete') form.classList.add('delete-book');
        const label = { archive: 'Archive book', restore: 'Restore book', delete: 'Delete permanently' }[action];
        form.append(element('h3',undefined,book.title), element('p','notice',{
          archive: 'Hide this book from your shelf, profile and personal reminders. Your history stays and you can restore it anytime. Challenge targets still apply.',
          restore: 'Return this book to your library with all its progress.',
          delete: 'This permanently erases this book and its private logs and notes. Shared logs, balances and approved memberships stay. Any targets for today still apply until midnight EAT.'
        }[action]));
        if (action !== 'restore') for (const link of links) {
          const consequence = action === 'archive' ? 'This link will stay active.'
            : link.pending ? 'Your entire pending application will be withdrawn.'
            : link.last ? 'From tomorrow, set up a new book in the challenge to continue reading.'
            : 'Your other books will stay active tomorrow.';
          const impact = element('section','book-impact');
          impact.append(element('strong',undefined,link.name),
            element('p',undefined,(link.last ? 'This is your only book here. ' : '') + consequence));
          form.append(impact);
        }
        showForm(label,self,form,label,()=>post('/api/me/library/'+id,{action,revision}),
          ()=>returnAfterSave(()=>showLibrary(action==='archive'?'Archived':action==='restore' && book.position>=book.totalPages?'Completed':'Reading'),
            {archive:'Book archived.',restore:'Book restored.',delete:'Book deleted.'}[action]),back);
      }
      const controls = element('div','reader-actions');
      controls.append(button(book.archived?'Restore book':'Archive book',()=>confirm(book.archived?'restore':'archive'),'secondary-button'),
        button('Delete book',()=>confirm('delete'),'back-button danger'));
      panel.append(controls,element('h3',undefined,'Reading history'));
      if (!history.length) panel.append(element('p', 'detail-state', 'No entries yet.'));
      for (const entry of history) {
        const row = element('article', 'reading-summary');
        row.append(element('h4', undefined, `${entry.pagesRead} pages · ${entry.date} (EAT)`),
          element('p', 'detail-state', entry.challengeName ?? 'Personal reading'));
        if (entry.note) row.append(element('p', 'notice', entry.note));
        panel.append(row);
      }
      if (history.length) panel.append(button('View all entries', () => showHistory({ book: String(book.id) }), 'secondary-button'));
      panel.append(element('p', 'detail-state', 'If the edition page count is wrong, add the correct edition to keep its progress separate.'));
    }, back);
  }

  function showPersonalReading(id: number, back: () => void, date?: string) {
    const root = `/api/me/library/${id}`;
    void show('Personal reading', () => request<MiniAppLibraryDetail>(root), ({ book, dates }) => {
      const viewId = currentRequest;
      const path = (logDate: string) => `${root}/logs/${logDate}`;
      panel.append(readingForm({
        name: book.title, firstDate: '0100-01-01', lastDate: dates[0], dates,
        books: [{ id, title: book.title, pagesPerDay: 0 }],
      }, {
        load: (_, logDate) => request<MiniAppPersonalEntry>(path(logDate)),
        save: (_, logDate, entry) => request<{ book: MiniAppLibraryBook }>(path(logDate), {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry),
        }),
        errorText: (error) => requestMessages(error).join(' '),
        saved: ({ book: saved }) => {
          if (viewId !== currentRequest) return;
          returnAfterSave(back, `Personal log saved. Page ${saved.position} of ${saved.totalPages}.`);
        },
      }, id, date, true));
    }, back);
  }

  function showToday() {
    select('today');
    void show('Today', () => request<MiniAppToday>('/api/me/today'), (view, heading) => {
      const header = heading.parentElement!;
      header.classList.add('today-heading');
      const date = element('time', 'today-date', new Intl.DateTimeFormat(undefined, {
        weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC',
      }).format(new Date(view.date + 'T00:00:00Z')) + ' · EAT');
      date.dateTime = view.date;
      const zone = account.settings?.timezone;
      if (zone && zone !== 'Africa/Addis_Ababa') {
        const local = new Intl.DateTimeFormat(undefined, { timeZone: zone, weekday: 'short',
          month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date());
        date.textContent += ` · Your local time: ${local}`;
      }
      header.append(date);
      const notices = button('Notifications', () => showInbox(), 'secondary-button notice-link');
      if (view.pendingReminders) {
        notices.append(element('span', 'notice-count', String(view.pendingReminders)));
        notices.setAttribute('aria-label', `Notifications, ${view.pendingReminders} reading reminders`);
      }
      header.append(notices);
      panel.append(todayContent(view, {
        open: (item) => openChallenge(item.id, showToday),
        log: (item, bookId) => showReading(item, showToday, bookId),
        browse: () => showBrowse(0, showToday),
        addBook: () => showAddBook(showToday),
        personal: (id) => showPersonalReading(id, showToday),
      }));
    });
  }

  function showInbox(cursors: number[] = []) {
    const before = cursors.at(-1);
    const path = '/api/me/notices';
    const back = () => showInbox(cursors);
    void show('Notifications', () => request<Inbox>(before ? `${path}?before=${before}` : path), (inbox) => {
      if (inbox.reminders.length) panel.append(reminderCards(inbox.reminders, (item) => {
        if (item.challengeId === null) showPersonalReading(item.bookId, back, item.date);
        else showReading({ id: item.challengeId, name: item.challengeName ?? 'Challenge' }, back, item.bookId, item.date);
      }));
      panel.append(noticeCards(inbox,reader=>showReader(reader,back), (notice) => {
        void request(`${path}/${notice.id}`, { method: 'PUT' }).catch(() => {});
        if (notice.kind === 'missed') {
          const reload = () => showInbox(cursors);
          void show('Challenge progress', () => request<MiniAppChallengeDetails>(`/api/challenges/${notice.challengeId}`),
            (item) => showMembers(item, reload), reload);
        }
        else if (notice.kind === 'request') showQueue(notice.challengeId, back, true);
        else if (notice.kind === 'rejected') {
          page('Application declined', back);
          panel.append(element('p', 'notice', `Your application to join ${notice.challengeName} was declined.`));
        } else openChallenge(notice.challengeId, back);
      }));
      if (inbox.next || cursors.length) pagination(cursors.length, inbox.next !== null, (next) => {
        if (next < cursors.length) showInbox(cursors.slice(0, -1));
        else if (inbox.next) showInbox([...cursors, inbox.next]);
      });
    }, showToday);
  }

  function showMine(notice?: string) {
    select('mine');
    void show('My Challenges', () => request<MiniAppChallengeList>('/api/me/challenges'), ({ challenges, declined }) => {
      if (notice) panel.append(element('p', 'notice', notice));
      const controls = element('div', 'form-actions');
      controls.append(
        button('Create Challenge', () => showCreate(), 'primary-button'),
        button('Browse challenges', () => showBrowse(0), 'secondary-button'),
      );
      panel.append(controls);
      if (!challenges.length && !declined?.length) {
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
      if (declined?.length) {
        const applications = element('div', 'challenge-list');
        for (const item of declined) {
          const row = element('article', 'reading-summary');
          row.append(element('h4', undefined, item.name), element('p', 'detail-state', 'Application declined'));
          applications.append(row);
        }
        panel.append(element('h3', undefined, 'Applications'), applications);
      }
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

  function showMembers(item: MiniAppChallengeDetails, back: () => void, pageIndex = 0) {
    const path = `/api/challenges/${item.id}/members`;
    const returnToMembers = () => showMembers(item, back, pageIndex);
    const active = item.status === 'active' && !item.archivedOn;
    void show('Members & Reading', () => request<MiniAppMemberProgress>(`${path}?page=${pageIndex}`), (result) => {
      panel.append(element('p', 'detail-state', item.name), memberList(result, active, (memberId, memberName) => {
        void show("Member reading", () => request<MiniAppMemberDetails>(`${path}/${memberId}`), (details) => {
          panel.append(button(memberName,()=>showReader(result.members.find(m=>m.id===memberId)!.readerId,returnToMembers),'history-book-link'));
          panel.append(memberDetails(details, active));
          if (item.role === 'owner' && item.canChangeParticipation && details.canRemove) {
            panel.append(button('Remove member', () => confirmParticipation(item.id, 'remove', returnToMembers, memberId), 'back-button'));
          }
        }, returnToMembers);
      }, (id) => showReader(id, returnToMembers)));
      if (pageIndex || result.hasNext) pagination(pageIndex, result.hasNext, (next) => showMembers(item, back, next));
    }, back);
  }

  function showBalances() {
    select('profile');
    void show('My Balances', () => request<MiniAppBalances>('/api/me/balances'), (view) => {
      panel.append(balanceSummary(view, (id) => showChallengeBalance(id, showBalances)));
    }, ()=>showReader(account.id,showToday));
  }

  function showChallengeBalance(id: number, back: () => void) {
    void show('Challenge balances', () => request<MiniAppChallengeBalance>(`/api/challenges/${id}/balance`), (view, heading) => {
      heading.textContent = view.challengeName;
      panel.append(challengeBalance(view,reader=>showReader(reader,()=>showChallengeBalance(id,back))));
    }, back);
  }

  function showReadingDays(id: number, back: () => void, pageIndex = 0) {
    const path = `/api/challenges/${id}/reading-days`;
    const reload = () => showReadingDays(id, back, pageIndex);
    void show('Reading days', () => request<MiniAppReadingDays>(`${path}?page=${pageIndex}`), (days) => {
      panel.append(readingDayCards(days,reader=>showReader(reader,reload), (row) => {
        const { form, values } = adjustmentForm(row.pages);
        showForm('Adjust finalized day', reload, form, 'Save adjustment',
          () => post(path, { membershipId: row.membershipId, date: row.date, ...values() }),
          reload, reload);
      }));
      if (days.next || pageIndex) pagination(pageIndex, days.next, (next) => showReadingDays(id, back, next));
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
      if (logDate && (logDate < options.firstDate || logDate > options.lastDate || (bookId !== undefined
        && !options.books.some((book) => book.id === bookId && (!book.firstDate || book.firstDate <= logDate)
          && (!book.lastDate || book.lastDate >= logDate))))) {
        panel.append(element('p', 'notice', 'This book or reading date is no longer available. Open the reading form to choose an available date.'),
          button('Open reading form', () => showReading(item, back), 'secondary-button'));
        return;
      }

      const selected = options.books.find((book) => book.id === bookId) ?? (options.books.length === 1 ? options.books[0] : undefined);
      if (selected?.libraryBookId != null) {
        const libraryBookId = selected.libraryBookId;
        panel.append(button('Log privately instead', () => showPersonalReading(libraryBookId, () => showReading(item, back, bookId, logDate), logDate), 'secondary-button'));
      }
      const logPath = (book: number, date: string) => `${root}/logs/${book}/${date}`;
      panel.append(readingForm(options, {
        load: (book, date) => request<{ entry: MiniAppLogEntry | null }>(logPath(book, date)),
        save: (book, date, entry) => request<MiniAppSavedLog>(logPath(book, date), {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry),
        }),
        errorText: (error) => requestMessages(error).join(' '),
        saved: (result) => {
          if (viewId !== currentRequest) return;
          const goal = result.dailyTarget > 0
            ? ` ${result.totalPagesOnDate}/${result.dailyTarget} challenge pages.${result.targetMet ? ' Goal met.' : ''}` : '';
          returnAfterSave(back, `Log ${result.wasUpdate ? 'updated' : 'saved'}. ${result.entry.pagesRead} pages for ${result.date} (EAT).${goal}`);
        },
      }, bookId, logDate));
    }, back);
  }

  settingsTab.addEventListener('click', showSettings);
  profileTab.addEventListener('click', () => showReader(account.id,showToday));
  mineTab.addEventListener('click', () => showMine());
  todayTab.addEventListener('click', showToday);
  libraryTab.addEventListener('click', () => showLibrary());
  const invite = new URLSearchParams(window.location.hash.slice(1).replace('?', '&')).get('invite');
  function showInvite(token: string) {
    select();
    void show('Challenge invitation', () => post<MiniAppChallengeDetails>('/api/invites/preview', { token }),
      (item, heading) => detail(item, heading, () => showInvite(token), token), showToday);
  }
  const launch = new URLSearchParams(window.Telegram?.WebApp?.initData).get('start_param') ?? new URLSearchParams(location.search).get('tgWebAppStartParam');
  const reader = /^profile_([1-9]\d*)$/.exec(launch ?? '')?.[1] ?? new URLSearchParams(window.location.hash.slice(1).replace('?', '&')).get('reader');
  const log = /^(\d+):(\d+):(\d{4}-\d{2}-\d{2})$/.exec(new URLSearchParams(window.location.search).get('log') ?? '');
  const direct = /^(challenge|log)_([1-9]\d*)$/.exec(launch ?? '');
  if (direct) {
    const id = Number(direct[2]);
    if (direct[1]==='log') showReading({id,name:''},()=>openChallenge(id,showToday));
    else openChallenge(id,showToday);
  } else if (log) {
    select('today');
    const group = Number(log[1]), book = Number(log[2]);
    if (group) showReading({ id: group, name: '' }, showToday, book, log[3]);
    else showPersonalReading(book, showToday, log[3]);
  } else if (reader && /^[1-9]\d*$/.test(reader)) showReader(Number(reader), showToday);
  else if (invite !== null) showInvite(invite);
  else showToday();
}
