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
