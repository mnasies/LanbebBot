// Session type definition and storage configuration.
import type { Context, SessionFlavor } from 'grammy';

export interface SessionData {
  flow: string | null;
  step: string | null;
  draft: Record<string, any>;
}

export function initialSession(): SessionData {
  return {
    flow: null,
    step: null,
    draft: {},
  };
}

export type BotContext = Context & SessionFlavor<SessionData>;
