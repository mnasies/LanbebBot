// Message text formatters for bot responses.
import type { CommitmentInput } from '../core/models/commitment';
import type { ChallengeDetails } from '../core/services/challenge';
import { summarizeBalances } from '../core/services/balance';
import type { CommitmentValidationResult } from '../core/services/commitment';
import type {
  LogReadingResult,
  MemberReadingDetails,
} from '../core/services/reading-log';
import type {
  ChallengeRule,
  Commitment,
  MinBooksParams,
  MinPagesPerDayParams,
  User,
  UserChallengeBalances,
} from '../core/types';
import type {
  ChallengeRuleDraft,
  CreateChallengeDraft,
  LogReadingDraft,
} from './session';

export function escapeMarkdown(text: string): string {
  return text.replace(/([_*`\[])/g, '\\$1');
}

export function formatBirr(amount: number): string {
  return `${amount} ETB`;
}

export function formatUserLabel(user: User | null): string {
  if (!user) return 'Unknown';
  const name = user.display_name || (user.last_name ? `${user.first_name} ${user.last_name}` : user.first_name);
  return user.username ? `${name} (@${user.username})` : name;
}

export function welcomeText(name: string): string {
  return (
    `👋 Hello ${escapeMarkdown(name)}!\n\n` +
    `Welcome to *Lanbeb Bot* — track reading challenges, commit to daily reading goals, and hold each other accountable with penalty tracking.\n\n` +
    `Choose an option below to get started:`
  );
}

export function mainMenuText(): string {
  return `📖 *Lanbeb Main Menu*\n\nSelect an action:`;
}

export function formatRulesList(rules: ChallengeRule[]): string {
  if (rules.length === 0) {
    return '• None';
  }

  return rules
    .map((rule) => {
      try {
        const parsed = JSON.parse(rule.params) as Record<string, unknown>;
        if (rule.rule_type === 'min_books') {
          const { count } = parsed as unknown as MinBooksParams;
          return `• Minimum books: *${count}*`;
        }
        if (rule.rule_type === 'min_pages_per_day') {
          const { pages } = parsed as unknown as MinPagesPerDayParams;
          return `• Minimum pages/day: *${pages}*`;
        }
        return `• ${escapeMarkdown(rule.rule_type)}: ${escapeMarkdown(rule.params)}`;
      } catch {
        return `• ${escapeMarkdown(rule.rule_type)}`;
      }
    })
    .join('\n');
}

export function formatDraftRules(rules?: ChallengeRuleDraft): string {
  const lines: string[] = [];
  if (rules?.min_books !== undefined) {
    lines.push(`• Minimum books: *${rules.min_books}*`);
  }
  if (rules?.min_pages_per_day !== undefined) {
    lines.push(`• Minimum pages/day: *${rules.min_pages_per_day}*`);
  }
  return lines.length > 0 ? lines.join('\n') : '• None';
}

export function formatChallengeDraftSummary(draft: CreateChallengeDraft): string {
  const visibilityLabel = draft.visibility === 'public' ? '🌐 Public' : '🔒 Private';
  const grace = draft.grace_period_days ?? 0;

  return (
    `📋 *Confirm New Challenge*\n\n` +
    `*Name:* ${escapeMarkdown(draft.name ?? '')}\n` +
    `*Penalty:* ${formatBirr(draft.penalty_birr ?? 0)} / missed day\n` +
    `*Start Date:* ${draft.start_date ?? ''} (EAT)\n` +
    `*Grace Period:* ${grace} day${grace === 1 ? '' : 's'}\n` +
    `*Visibility:* ${visibilityLabel}\n` +
    `*Rules:*\n${formatDraftRules(draft.rules)}`
  );
}

export function formatChallengeSummary(details: ChallengeDetails): string {
  const { challenge, rules, owner, memberCount } = details;
  const visibilityLabel = challenge.visibility === 'public' ? '🌐 Public' : '🔒 Private';
  const ownerName = owner
    ? escapeMarkdown(owner.username ? `@${owner.username}` : owner.first_name)
    : 'Unknown';

  const lines = [
    `📚 *${escapeMarkdown(challenge.name)}*`,
    ``,
    `• *Owner:* ${ownerName}`,
    `• *Penalty:* ${formatBirr(challenge.penalty_birr)} / missed day`,
    `• *Start Date:* ${challenge.start_date} (EAT)`,
    `• *Grace Period:* ${challenge.grace_period_days} day${challenge.grace_period_days === 1 ? '' : 's'}`,
    `• *Visibility:* ${visibilityLabel}`,
    `• *Status:* ${challenge.status}`,
    `• *Members:* ${memberCount}`,
    ``,
    `*Rules:*`,
    formatRulesList(rules),
  ];

  if (challenge.description) {
    lines.splice(2, 0, `_${escapeMarkdown(challenge.description)}_`, ``);
  }

  return lines.join('\n');
}

export function formatInviteMessage(challengeName: string, inviteUrl: string): string {
  return (
    `🔗 *Invite Link for ${escapeMarkdown(challengeName)}*\n\n` +
    `Share this link with friends so they can inspect and join the challenge:\n` +
    `\`${inviteUrl}\``
  );
}

export function formatCommitmentInputs(items: CommitmentInput[]): string {
  if (items.length === 0) return '• No books added yet.';

  return items
    .map((item, idx) => {
      const authorPart = item.bookAuthor ? ` by ${escapeMarkdown(item.bookAuthor)}` : '';
      return `${idx + 1}. *${escapeMarkdown(item.bookTitle)}*${authorPart} — ${item.totalPages} pages (${item.pagesPerDay} pages/day)`;
    })
    .join('\n');
}

export function formatStoredCommitments(items: Commitment[]): string {
  return formatCommitmentInputs(
    items.map((c) => ({
      bookTitle: c.book_title,
      bookAuthor: c.book_author,
      totalPages: c.total_pages,
      pagesPerDay: c.pages_per_day,
      targetEndDate: c.target_end_date,
    }))
  );
}

export function formatCommitmentsReview(
  challengeName: string,
  items: CommitmentInput[],
  validation: CommitmentValidationResult
): string {
  const statusLine = validation.valid
    ? '✅ *Meets all challenge rules!*'
    : `⚠️ *Does not yet meet rules:*\n${validation.reasons.map((r) => `• ${escapeMarkdown(r)}`).join('\n')}`;

  return (
    `📋 *Your Commitment for ${escapeMarkdown(challengeName)}*\n\n` +
    `${formatCommitmentInputs(items)}\n\n` +
    `*Total:* ${validation.totalBooks} book(s), *${validation.totalPagesPerDay} pages/day*\n\n` +
    `${statusLine}`
  );
}

export function formatOwnerJoinNotification(
  challengeName: string,
  applicant: User | null,
  commitments: Commitment[],
  profileUrl?: string
): string {
  const label = escapeMarkdown(formatUserLabel(applicant));
  const reader = profileUrl && !label.includes(']') ? `[${label}](${profileUrl})` : label;
  const totalPagesPerDay = commitments.reduce((sum, c) => sum + c.pages_per_day, 0);
  return (
    `🔔 *New Join Request*\n\n` +
    `*Challenge:* ${escapeMarkdown(challengeName)}\n` +
    `*Applicant:* ${reader}\n` +
    `*Commitment (${commitments.length} book(s), ${totalPagesPerDay} pages/day):*\n` +
    `${formatStoredCommitments(commitments)}`
  );
}

export function formatLogDraftSummary(challengeName: string, draft: LogReadingDraft): string {
  const actionLabel =
    draft.existingPages !== null && draft.existingPages !== undefined
      ? `Update Reading Log (was ${draft.existingPages} pages)`
      : `Confirm Reading Log`;
  const noteText = draft.note ? escapeMarkdown(draft.note) : '_None_';

  return (
    `📖 *${actionLabel}*\n\n` +
    `*Challenge:* ${escapeMarkdown(challengeName)}\n` +
    `*Book:* ${escapeMarkdown(draft.bookTitle ?? '')}\n` +
    `*Date:* ${draft.logDate ?? ''} (EAT)\n` +
    `*Pages Read:* ${draft.pagesRead ?? 0}\n` +
    `*Note:* ${noteText}`
  );
}

export function formatLogSavedSummary(
  challengeName: string,
  bookTitle: string,
  logDate: string,
  pagesRead: number,
  note: string | null,
  result: LogReadingResult
): string {
  const statusVerb = result.wasUpdate ? 'Updated' : 'Saved';
  const targetLine = result.targetMet
    ? `🎯 Daily target met! (${result.totalPagesOnDate}/${result.dailyTarget} pages)`
    : `📊 Daily progress: ${result.totalPagesOnDate}/${result.dailyTarget} pages (${result.dailyTarget - result.totalPagesOnDate} remaining)`;
  const noteLine = note ? `\n*Note:* ${escapeMarkdown(note)}` : '';

  return (
    `✅ *Reading Log ${statusVerb}!*\n\n` +
    `*Challenge:* ${escapeMarkdown(challengeName)}\n` +
    `*Book:* ${escapeMarkdown(bookTitle)}\n` +
    `*Date:* ${logDate} (EAT)\n` +
    `*Pages Logged:* ${pagesRead}` +
    `${noteLine}\n\n` +
    `${targetLine}`
  );
}

export function formatMemberReadingDetails(details: MemberReadingDetails): string {
  const booksSection =
    details.bookProgress.length > 0
      ? details.bookProgress
          .map(
            (bp, idx) =>
              `${idx + 1}. *${escapeMarkdown(bp.commitment.book_title)}* — ` +
              `${bp.totalPagesLogged}/${bp.commitment.total_pages} pages (${bp.percentComplete}%) · ` +
              `Pace: ${bp.commitment.pages_per_day}/day`
          )
          .join('\n')
      : '• No book commitments yet.';

  const logsSection =
    details.recentLogs.length > 0
      ? details.recentLogs
          .map((item) => {
            const notePart = item.log.note ? ` — _"${escapeMarkdown(item.log.note)}"_` : '';
            return `• \`${item.log.log_date}\`: *${item.log.pages_read}p* in ${escapeMarkdown(item.bookTitle)}${notePart}`;
          })
          .join('\n')
      : '• No reading logs yet.';

  return (
    `👤 *${escapeMarkdown(formatUserLabel(details.user))}*\n` +
    `📚 *Challenge:* ${escapeMarkdown(details.challenge.name)}\n` +
    `🎯 *Daily Target:* ${details.dailyTarget} pages/day (Today: ${details.todayPagesLogged} pages)\n\n` +
    `*Committed Books:*\n${booksSection}\n\n` +
    `*Recent Reading Logs:*\n${logsSection}`
  );
}

export function formatSingleChallengeBalance(b: UserChallengeBalances): string {
  const header =
    `📚 *${escapeMarkdown(b.challengeName)}* (${formatBirr(b.penaltyBirr)}/missed day)\n` +
    `Missed days evaluated: *${b.missedDaysCount}*`;

  if (b.memberBalances.length === 0) {
    return `${header}\n• _No other approved members yet._`;
  }

  const lines = b.memberBalances.map((mb) => {
    const name = escapeMarkdown(mb.otherMemberName);
    if (mb.net > 0) {
      return `• 🔴 You owe *${name}*: *${formatBirr(mb.net)}* (${mb.owedToOther} − ${mb.owedFromOther})`;
    }
    if (mb.net < 0) {
      return `• 🟢 *${name}* owes you: *${formatBirr(-mb.net)}* (${mb.owedFromOther} − ${mb.owedToOther})`;
    }
    return `• ⚪️ Even with *${name}*: *${formatBirr(0)}*`;
  });

  return `${header}\n${lines.join('\n')}`;
}

export function formatBalancesSummary(balances: UserChallengeBalances[]): string {
  if (balances.length === 0) {
    return (
      `💰 *My Balances*\n\n` +
      `You are not an approved member of any active or ended challenge yet.`
    );
  }

  const { totalOwedByMe, totalOwedToMe, netOverall } = summarizeBalances(balances);
  const netLabel =
    netOverall > 0
      ? `+${formatBirr(netOverall)} in your favor`
      : netOverall < 0
      ? `-${formatBirr(-netOverall)} net owed`
      : `${formatBirr(0)} (all even)`;

  const sections = balances.map(formatSingleChallengeBalance).join('\n\n');

  return (
    `💰 *My Balances*\n\n` +
    `• *Total I Owe:* ${formatBirr(totalOwedByMe)}\n` +
    `• *Total Owed to Me:* ${formatBirr(totalOwedToMe)}\n` +
    `• *Net Overall:* ${netLabel}\n\n` +
    `${sections}`
  );
}
