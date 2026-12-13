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
  error: 'not_found' | 'method_not_allowed' | 'app_unavailable' | 'invalid_launch' | 'invalid_session';
}
