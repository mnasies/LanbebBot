// Session type definition and storage configuration.
import type { Context, SessionFlavor } from 'grammy';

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

export type SessionFlow = 'create_challenge' | 'join_invite' | null;

export interface SessionData {
  flow: SessionFlow;
  step: string | null;
  draft: CreateChallengeDraft & Record<string, unknown>;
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
