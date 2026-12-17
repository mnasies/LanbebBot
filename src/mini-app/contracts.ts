export interface MiniAppAccount {
  id: number;
  firstName: string;
  lastName: string | null;
  username: string | null;
}

export interface MiniAppSession {
  token: string;
}

export interface MiniAppError {
  error: 'not_found' | 'method_not_allowed' | 'app_unavailable' | 'invalid_launch' | 'invalid_session'
    | 'invalid_page' | 'invalid_invite' | 'expired_invite' | 'exhausted_invite'
    | 'invalid_field' | 'invalid_commitment' | 'closed' | 'already_member'
    | 'already_pending' | 'already_set_up' | 'not_pending';
  reasons?: string[];
}
export type ChallengeRole = 'owner' | 'member' | 'pending' | 'visitor';

export interface MiniAppChallengeSummary {
  id: number;
  name: string;
  penaltyBirr: number;
  visibility: 'public' | 'private';
  status: 'active' | 'paused' | 'ended';
  role: ChallengeRole;
}

export interface MiniAppChallengeDetails extends MiniAppChallengeSummary {
  description: string | null;
  ownerName: string | null;
  startDate: string;
  gracePeriodDays: number;
  memberCount: number;
  rules: Array<{ type: string; params: string }>;
  pendingCount: number;
  needsInitialBooks: boolean;
}

export interface MiniAppChallengeList {
  challenges: MiniAppChallengeSummary[];
}

export interface MiniAppPublicPage extends MiniAppChallengeList {
  page: number;
  totalPages: number;
}

export interface MiniAppJoinRequest {
  id: number;
  name: string;
  username: string | null;
  books: Array<{ bookTitle: string; bookAuthor: string | null; totalPages: number; pagesPerDay: number }>;
}

export interface MiniAppReadingChallenges {
  challenges: Array<{ id: number; name: string }>;
}

export interface MiniAppTodayChallenge {
  id: number;
  name: string;
  pending: boolean;
  dailyTarget: number;
  pagesToday: number;
  books: Array<{ id: number; title: string; totalPages: number; pagesLogged: number; loggedToday: boolean }>;
}

export interface MiniAppToday {
  date: string;
  challenges: MiniAppTodayChallenge[];
}

export interface MiniAppReadingOptions {
  name: string;
  firstDate: string;
  lastDate: string;
  dates: [string, string, string];
  books: Array<{ id: number; title: string; pagesPerDay: number }>;
}

export interface MiniAppLogEntry {
  pagesRead: number;
  note: string | null;
}

export interface MiniAppLogWrite {
  pagesRead: number;
  note?: string | null;
}

export interface MiniAppSavedLog {
  entry: MiniAppLogEntry;
  date: string;
  wasUpdate: boolean;
  totalPagesOnDate: number;
  dailyTarget: number;
  targetMet: boolean;
}

export interface MiniAppMemberProgress {
  members: Array<{ id: number; name: string; dailyTarget: number; todayPagesLogged: number }>;
}

export interface MiniAppMemberDetails {
  name: string;
  dailyTarget: number;
  todayPagesLogged: number;
  books: Array<{
    title: string; totalPages: number; pagesPerDay: number; pagesLogged: number; percentComplete: number;
  }>;
  recentLogs: Array<MiniAppLogEntry & { bookTitle: string; date: string }>;
}

export interface MiniAppChallengeBalance {
  challengeId: number;
  challengeName: string;
  penaltyBirr: number;
  totalOwedByMe: number;
  totalOwedToMe: number;
  missedDaysCount: number;
  memberBalances: Array<{ name: string; owedToOther: number; owedFromOther: number; net: number }>;
}

export interface MiniAppBalances {
  challenges: MiniAppChallengeBalance[];
  totalOwedByMe: number;
  totalOwedToMe: number;
  netOverall: number;
}
