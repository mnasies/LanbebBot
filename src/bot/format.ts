// Message text formatters for bot responses.
import type { CommitmentInput } from '../core/models/commitment';
import type { ChallengeDetails } from '../core/services/challenge';
import type { CommitmentValidationResult } from '../core/services/commitment';
import type {
  ChallengeRule,
  Commitment,
  MinBooksParams,
  MinPagesPerDayParams,
  User,
} from '../core/types';
import type { ChallengeRuleDraft, CreateChallengeDraft } from './session';

export function escapeMarkdown(text: string): string {
  return text.replace(/([_*`\[])/g, '\\$1');
}

export function formatBirr(amount: number): string {
  return `${amount} ETB`;
}

export function formatUserLabel(user: User | null): string {
  if (!user) return 'Unknown';
  const name = user.last_name ? `${user.first_name} ${user.last_name}` : user.first_name;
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
  commitments: Commitment[]
): string {
  const totalPagesPerDay = commitments.reduce((sum, c) => sum + c.pages_per_day, 0);
  return (
    `🔔 *New Join Request*\n\n` +
    `*Challenge:* ${escapeMarkdown(challengeName)}\n` +
    `*Applicant:* ${escapeMarkdown(formatUserLabel(applicant))}\n` +
    `*Commitment (${commitments.length} book(s), ${totalPagesPerDay} pages/day):*\n` +
    `${formatStoredCommitments(commitments)}`
  );
}
