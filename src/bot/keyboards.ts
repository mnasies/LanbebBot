// Inline keyboard builders for bot menus.
import { InlineKeyboard } from 'grammy';
import type { ChallengeMembershipItem, MemberProgressSummary } from '../core/services/reading-log';
import type { Challenge, Commitment } from '../core/types';
import type { ChallengeRuleDraft } from './session';

export function readingButtons(appUrl: string, challenge: number, book: number, date: string) {
  const url = new URL(appUrl);
  url.searchParams.set('log', [challenge, book, date].join(':'));
  return new InlineKeyboard().text('Log in chat', `read:${challenge}:${book}:${date}`)
    .webApp('Log in app', url.href);
}

export function mainMenuKeyboard(miniAppUrl?: string): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  if (miniAppUrl) return keyboard.webApp('Open Lanbeb', miniAppUrl).row().text('Log reading', 'menu_log_reading');
  return keyboard
    .text('📚 My Challenges', 'menu_my_challenges')
    .text('➕ Create Challenge', 'menu_create_challenge')
    .row()
    .text('🔍 Browse Challenges', 'menu_browse_challenges')
    .text('📖 Log Reading', 'menu_log_reading')
    .row()
    .text('💰 My Balances', 'menu_my_balances');
}

export function cancelKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text('❌ Cancel', 'flow_cancel');
}

export function backToMenuKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text('🔙 Back to Menu', 'menu_main');
}

export function penaltyKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text('100 ETB', 'create_penalty:100')
    .text('200 ETB', 'create_penalty:200')
    .text('500 ETB', 'create_penalty:500')
    .row()
    .text('❌ Cancel', 'flow_cancel');
}

export function startDateKeyboard(today: string, tomorrow: string): InlineKeyboard {
  return new InlineKeyboard()
    .text(`📅 Today (${today})`, `create_date:${today}`)
    .row()
    .text(`📅 Tomorrow (${tomorrow})`, `create_date:${tomorrow}`)
    .row()
    .text('❌ Cancel', 'flow_cancel');
}

export function graceKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text('0 days', 'create_grace:0')
    .text('1 day', 'create_grace:1')
    .text('2 days', 'create_grace:2')
    .text('3 days', 'create_grace:3')
    .row()
    .text('❌ Cancel', 'flow_cancel');
}

export function visibilityKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text('🔒 Private (Invite Only)', 'create_vis:private')
    .row()
    .text('🌐 Public (Discoverable)', 'create_vis:public')
    .row()
    .text('❌ Cancel', 'flow_cancel');
}

export function rulesKeyboard(rules?: ChallengeRuleDraft): InlineKeyboard {
  const minBooksLabel =
    rules?.min_books !== undefined
      ? `📚 Min Books: ${rules.min_books}`
      : '📚 Set Min Books';
  const minPagesLabel =
    rules?.min_pages_per_day !== undefined
      ? `📄 Min Pages/Day: ${rules.min_pages_per_day}`
      : '📄 Set Min Pages/Day';

  const kb = new InlineKeyboard()
    .text(minBooksLabel, 'create_rule_books')
    .row()
    .text(minPagesLabel, 'create_rule_pages')
    .row();

  if (rules?.min_books !== undefined || rules?.min_pages_per_day !== undefined) {
    kb.text('🗑 Clear Rules', 'create_rules_clear').row();
  }

  return kb
    .text('✅ Continue', 'create_rules_done')
    .text('❌ Cancel', 'flow_cancel');
}

export function confirmCreateKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text('✅ Create Challenge', 'create_confirm')
    .text('❌ Cancel', 'flow_cancel');
}

export function challengeCreatedKeyboard(challengeId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text('🔗 Get Invite Link', `challenge_invite:${challengeId}`)
    .text('➕ Set Up My Books', `join_setup_books:${challengeId}`)
    .row()
    .text('📚 My Challenges', 'menu_my_challenges')
    .text('🔙 Back to Menu', 'menu_main');
}

export function myChallengesKeyboard(challenges: Challenge[]): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const ch of challenges) {
    kb.text(`📚 ${ch.name}`, `challenge_view:${ch.id}`).row();
  }
  return kb
    .text('➕ Create Challenge', 'menu_create_challenge')
    .text('🔙 Back to Menu', 'menu_main');
}

export function challengeDetailKeyboard(
  challengeId: number,
  isOwner: boolean,
  pendingCount = 0,
  needsInitialBooks = false
): InlineKeyboard {
  const kb = new InlineKeyboard();
  if (needsInitialBooks) {
    kb.text('➕ Set Up My Books', `join_setup_books:${challengeId}`).row();
  } else {
    kb.text('📖 Log Reading', `log_ch:${challengeId}`).row();
  }
  kb.text('👥 Members & Reading', `members_list:${challengeId}`)
    .text('💰 Balances', `balance_challenge:${challengeId}`)
    .row();
  if (isOwner) {
    kb.text('🔗 Generate Invite Link', `challenge_invite:${challengeId}`).row();
    if (pendingCount > 0) {
      kb.text(`🔔 Pending Requests (${pendingCount})`, `join_pending_list:${challengeId}`).row();
    }
  }
  return kb
    .text('📚 My Challenges', 'menu_my_challenges')
    .text('🔙 Main Menu', 'menu_main');
}

export function browseChallengesKeyboard(
  challenges: Challenge[],
  page: number,
  totalPages: number
): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const ch of challenges) {
    kb.text(`📚 ${ch.name} (${ch.penalty_birr} ETB)`, `join_view:${ch.id}`).row();
  }
  if (totalPages > 1) {
    if (page > 0) {
      kb.text('⬅️ Prev', `browse_page:${page - 1}`);
    }
    if (page + 1 < totalPages) {
      kb.text('Next ➡️', `browse_page:${page + 1}`);
    }
    kb.row();
  }
  return kb.text('🔙 Back to Menu', 'menu_main');
}

export function joinChallengeDetailKeyboard(
  challengeId: number,
  canRequestJoin: boolean,
  backToBrowse = true,
  miniAppUrl?: string
): InlineKeyboard {
  const kb = new InlineKeyboard();
  if (canRequestJoin) {
    kb.text('🙋 Request to Join', `join_start:${challengeId}`).row();
  }
  if (miniAppUrl) kb.webApp('Open in Lanbeb', miniAppUrl).row();
  if (backToBrowse) {
    kb.text('🔍 Back to Browse', 'menu_browse_challenges');
  }
  return kb.text('🔙 Main Menu', 'menu_main');
}

export function skipAuthorKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text('⏭ Skip Author', 'join_skip_author')
    .text('❌ Cancel', 'flow_cancel');
}

export function reviewCommitmentsKeyboard(count: number, isSetup = false): InlineKeyboard {
  const kb = new InlineKeyboard()
    .text('➕ Add Another Book', 'join_add_book')
    .row();
  if (count > 0) {
    kb.text('🗑 Remove Last Book', 'join_remove_last').row();
  }
  const submitLabel = isSetup ? '✅ Save Books' : '📨 Submit Join Request';
  return kb
    .text(submitLabel, 'join_submit')
    .text('❌ Cancel', 'flow_cancel');
}

export function ownerReviewKeyboard(membershipId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text('✅ Approve', `join_approve:${membershipId}`)
    .text('❌ Reject', `join_reject:${membershipId}`);
}

export function logSelectChallengeKeyboard(items: ChallengeMembershipItem[]): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const item of items) {
    kb.text(`📚 ${item.challenge.name}`, `log_ch:${item.challenge.id}`).row();
  }
  return kb.text('🔙 Back to Menu', 'menu_main');
}

export function logNoCommitmentsKeyboard(challengeId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text('➕ Set Up My Books', `join_setup_books:${challengeId}`)
    .row()
    .text('🔙 Back to Menu', 'menu_main');
}

export function logSelectBookKeyboard(commitments: Commitment[]): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const c of commitments) {
    kb.text(`📖 ${c.book_title} (${c.pages_per_day}/day)`, `log_book:${c.id}`).row();
  }
  return kb.text('❌ Cancel', 'flow_cancel');
}

export function logSelectDateKeyboard(
  today: string,
  yesterday: string,
  twoDaysAgo: string
): InlineKeyboard {
  return new InlineKeyboard()
    .text(`📅 Today (${today})`, `log_date:${today}`)
    .row()
    .text(`📅 Yesterday (${yesterday})`, `log_date:${yesterday}`)
    .row()
    .text(`📅 2 Days Ago (${twoDaysAgo})`, `log_date:${twoDaysAgo}`)
    .row()
    .text('❌ Cancel', 'flow_cancel');
}

export function logSkipNoteKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text('⏭ Skip Note', 'log_skip_note')
    .text('❌ Cancel', 'flow_cancel');
}

export function logConfirmKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text('✅ Save Log', 'log_confirm')
    .text('❌ Cancel', 'flow_cancel');
}

export function logDoneKeyboard(challengeId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text('📖 Log Again', `log_ch:${challengeId}`)
    .text('👥 View Members', `members_list:${challengeId}`)
    .row()
    .text('🔙 Back to Menu', 'menu_main');
}

export function challengeMembersKeyboard(
  challengeId: number,
  members: MemberProgressSummary[]
): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const m of members) {
    const label = m.user.username ? `${m.user.first_name} (@${m.user.username})` : m.user.first_name;
    kb.text(
      `👤 ${label} — Today ${m.todayPagesLogged}/${m.dailyTarget}p`,
      `member_reading:${challengeId}:${m.membership.id}`
    ).row();
  }
  return kb
    .text('🔙 Back to Challenge', `challenge_view:${challengeId}`)
    .text('🔙 Main Menu', 'menu_main');
}

export function memberReadingKeyboard(challengeId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text('👥 Back to Members', `members_list:${challengeId}`)
    .text('🔙 Main Menu', 'menu_main');
}

export function balancesKeyboard(challengeId?: number): InlineKeyboard {
  const kb = new InlineKeyboard();
  if (challengeId !== undefined) {
    kb.text('🔄 Refresh', `balance_challenge:${challengeId}`)
      .text('🔙 Back to Challenge', `challenge_view:${challengeId}`)
      .row();
  } else {
    kb.text('🔄 Refresh', 'menu_my_balances').row();
  }
  return kb.text('🔙 Back to Menu', 'menu_main');
}
