// Session type definition and storage configuration.
import type { Context, SessionFlavor } from 'grammy';
import type { CommitmentInput } from '../core/models/commitment';

export interface ChallengeRuleDraft {
  min_books?: number;
  min_pages_per_day?: number;
}

export interface CreateChallengeDraft {
  name?: string;
  penalty_birr?: number;
  start_date?: string;
  grace_period_days?: number;
  visibility?: 'public' | 'private';
  rules?: ChallengeRuleDraft;
}

export interface CurrentBookDraft {
  bookTitle?: string;
  bookAuthor?: string | null;
  totalPages?: number;
  pagesPerDay?: number;
}

export interface JoinChallengeDraft {
  challengeId?: number;
  inviteToken?: string;
  mode?: 'join_request' | 'initial_setup';
  commitments?: CommitmentInput[];
  currentBook?: CurrentBookDraft;
}

export interface LogReadingDraft {
  challengeId?: number;
  membershipId?: number;
  commitmentId?: number;
  bookTitle?: string;
  logDate?: string;
  pagesRead?: number;
  note?: string | null;
  existingPages?: number | null;
}

export type SessionFlow =
  | 'create_challenge'
  | 'join_invite'
  | 'join_challenge'
  | 'log_reading'
  | null;

export interface SessionData {
  flow: SessionFlow;
  step: string | null;
  draft: CreateChallengeDraft & JoinChallengeDraft & LogReadingDraft & Record<string, unknown>;
}

export function initialSession(): SessionData {
  return {
    flow: null,
    step: null,
    draft: {},
  };
}

export function resetSession(session: SessionData): void {
  session.flow = null;
  session.step = null;
  session.draft = {};
}

export type BotContext = Context & SessionFlavor<SessionData>;
