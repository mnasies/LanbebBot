// Domain types and interfaces.

export interface User {
  display_name?: string | null;
  id: number;
  telegram_id: number;
  first_name: string;
  last_name: string | null;
  username: string | null;
  created_at: string;
}

export type ChallengeVisibility = 'public' | 'private';
export type ChallengeStatus = 'active' | 'paused' | 'ended';

export interface Challenge {
  id: number;
  owner_id: number;
  name: string;
  description: string | null;
  penalty_birr: number;
  start_date: string; // YYYY-MM-DD in EAT
  end_date: string | null; // YYYY-MM-DD in EAT
  grace_period_days: number;
  visibility: ChallengeVisibility;
  status: ChallengeStatus;
  enrollment_open: 0 | 1;
  archived_on: string | null;
  manage_version: number;
  created_at: string; // ISO UTC
}

export type RuleType = 'min_books' | 'min_pages_per_day' | string;

export interface ChallengeRule {
  id: number;
  challenge_id: number;
  rule_type: RuleType;
  params: string; // JSON string
}

export interface MinBooksParams {
  count: number;
}

export interface MinPagesPerDayParams {
  pages: number;
}

export type MembershipStatus = 'pending' | 'approved' | 'rejected' | 'left';

export interface Membership {
  id: number;
  challenge_id: number;
  user_id: number;
  status: MembershipStatus;
  joined_at: string | null;
  created_at: string;
}

export interface Commitment {
  id: number;
  membership_id: number;
  book_title: string;
  book_author: string | null;
  total_pages: number;
  pages_per_day: number;
  target_end_date: string | null;
  library_book_id: number | null;
  starting_page: number;
  effective_on: string | null;
  retired_on: string | null;
  created_at: string;
}

export interface ReadingLog {
  id: number;
  membership_id: number;
  commitment_id: number;
  log_date: string; // YYYY-MM-DD in EAT
  pages_read: number;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface InviteLink {
  id: number;
  challenge_id: number;
  token: string;
  created_by: number;
  expires_at: string | null;
  max_uses: number | null;
  use_count: number;
  created_at: string;
}

export interface MemberBalance {
  otherMemberId: number;
  otherMemberName: string;
  owedToOther: number;  // what this user owes to the other
  owedFromOther: number; // what the other owes to this user
  net: number;           // positive = this user owes other; negative = other owes this user
}

export interface UserChallengeBalances {
  challengeId: number;
  challengeName: string;
  penaltyBirr: number;
  totalOwedByMe: number; // sum of positive net amounts
  totalOwedToMe: number; // sum of amounts others owe me net
  memberBalances: MemberBalance[];
  missedDaysCount: number;
}
