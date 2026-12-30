export interface ReaderSettings {
  displayName: string;
  bio: string;
  timezone: string;
  theme: 'auto' | 'light' | 'dark';
  privateProfile: boolean;
  cover: string;
  publicBooks: boolean;
  reminderHour: number | null;
}

export interface ReaderProfile {
  avatar: string | null;
  cover: string;
  joined: string;
  pages: number;
  finished: number;
  streak: number;
  badges: string[];
  days: Array<{date:string; pages:number}>;
  today: string;
  challenges: Array<{
    id: number; name: string; done: number; status: string;
    startDate: string; endDate: string | null; pages: number; readingDays: number;
  }>;
  botUsername?: string;
  name: string;
  bio: string;
  username: string | null;
  books: Array<{ title: string; author: string | null; totalPages: number; position:number }>;
}

export interface MiniAppAccount {
  settings?: ReaderSettings;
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
    | 'already_pending' | 'already_set_up' | 'not_pending' | 'conflict';
  reasons?: string[];
}
export type ChallengeRole = 'owner' | 'member' | 'pending' | 'visitor';

export interface MiniAppChallengeSummary {
  id: number;
  name: string;
  penaltyBirr: number;
  visibility: 'public' | 'private';
  status: 'active' | 'paused' | 'ended';
  archivedOn: string | null;
  role: ChallengeRole;
}

export type MiniAppChallengeAction = 'pause' | 'resume' | 'end' | 'archive' | 'restore' | 'close_enrollment' | 'open_enrollment';

export interface MiniAppChallengeDetails extends MiniAppChallengeSummary {
  applicationStatus?: 'declined';
  finalizedDaysFrom?: string;
  canChangeParticipation?: boolean;
  description: string | null;
  ownerReaderId:number;
  ownerName: string | null;
  startDate: string;
  endDate: string | null;
  acceptingApplications: boolean;
  reviewingApplications: boolean;
  management: { version: number; scheduleEditable: boolean; actions: MiniAppChallengeAction[] } | null;
  gracePeriodDays: number;
  memberCount: number;
  rules: Array<{ type: string; params: string }>;
  pendingCount: number;
  needsInitialBooks: boolean;
}

export interface MiniAppChallengeList {
  challenges: MiniAppChallengeSummary[];
  declined?: Array<{ id: number; name: string }>;
}

export interface MiniAppPublicPage extends MiniAppChallengeList {
  page: number;
  totalPages: number;
}

export interface MiniAppJoinRequest {
  readerId:number;
  id: number;
  name: string;
  username: string | null;
  books: Array<{ bookTitle: string; bookAuthor: string | null; totalPages: number; pagesPerDay: number; startingPage?: number }>;
}

export interface MiniAppInvite {
  id: number;
  expiresAt: string | null;
  maxUses: number | null;
  useCount: number;
  revokedAt: string | null;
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
  books: Array<{ id: number; libraryBookId: number | null; title: string; totalPages: number; pagesLogged: number; loggedToday: boolean }>;
}

export interface MiniAppLibraryBook {
  archived?: boolean;
  id: number;
  title: string;
  author: string | null;
  totalPages: number;
  position: number;
}

export interface MiniAppLibraryDetail {
  links: Array<{ name: string; pending: number; last: number }>;
  revision: string;
  book: MiniAppLibraryBook;
  dates: [string, string, string];
  history: Array<MiniAppLogEntry & { date: string; challengeName: string | null }>;
}

export interface MiniAppLibraryHistory {
  entries: Array<MiniAppLogEntry & {
    date: string;
    bookId: number;
    title: string;
    challengeId: number | null;
    challengeName: string | null;
    archivedOn: string | null;
  }>;
  challenges: Array<{ id: number; name: string; archivedOn: string | null }>;
  next: string | null;
  today: string;
}

export interface MiniAppPersonalEntry {
  book: MiniAppLibraryBook;
  maxPages: number;
  entry: MiniAppLogEntry | null;
}

export interface MiniAppToday {
  date: string;
  challenges: MiniAppTodayChallenge[];
  personalBooks: MiniAppLibraryBook[];
  pendingReminders?: number;
}

export interface MiniAppReadingReminder {
  date: string;
  relative: 'today' | 'yesterday';
  challengeId: number | null;
  challengeName: string | null;
  bookId: number;
  bookTitle: string;
}

export interface MiniAppReadingOptions {
  name: string;
  firstDate: string;
  lastDate: string;
  dates: [string, string, string];
  books: Array<{ id: number; title: string; pagesPerDay: number; libraryBookId?: number | null; firstDate?: string; lastDate?: string; canReplace?: boolean }>;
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
  members: Array<{ id: number; readerId: number; name: string; dailyTarget: number; todayPagesLogged: number; books: MiniAppMemberDetails['books'] }>;
  hasNext: boolean;
}

export interface MiniAppMemberDetails {
  name: string;
  canRemove?: boolean;
  dailyTarget: number;
  todayPagesLogged: number;
  books: Array<{
    title: string; totalPages: number; pagesPerDay: number; pagesLogged: number; percentComplete: number; startingPage?: number;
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
  memberBalances: Array<{ readerId:number; name: string; owedToOther: number; owedFromOther: number; net: number }>;
}

export interface MiniAppBalances {
  challenges: MiniAppChallengeBalance[];
  totalOwedByMe: number;
  totalOwedToMe: number;
  netOverall: number;
}

export interface MiniAppReadingDays {
  results: Array<{
    membershipId: number;
    date: string;
    goal: number;
    pages: number;
    originalPages: number;
    outcome: 'met' | 'below' | 'none';
    penaltyBirr: number;
    adjustmentReason: string | null;
    name: string;
    readerId:number;
    recipientIds:number[];
    recipients: string[];
  }>;
  next: boolean;
  owner: boolean;
  policyFrom: string;
  deadline: string;
}
