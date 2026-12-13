import type { MiniAppAccount, MiniAppSession } from './contracts';
import { showChallenges } from './challenges.js';

declare global {
  interface Window {
    Telegram?: { WebApp?: {
      initData: string;
      colorScheme?: 'light' | 'dark';
      onEvent?(event: 'themeChanged', handler: () => void): void;
      ready(): void;
      close?(): void;
    } };
  }
}

const status = document.querySelector<HTMLElement>('#status')!;
const profile = document.querySelector<HTMLElement>('#profile')!;
const profileName = document.querySelector<HTMLElement>('#profile-name')!;
const username = document.querySelector<HTMLElement>('#username')!;
const initial = document.querySelector<HTMLElement>('#profile-initial')!;

const webApp = window.Telegram?.WebApp;
function syncColorScheme() {
  if (webApp?.colorScheme) document.documentElement.dataset['theme'] = webApp.colorScheme;
}
syncColorScheme();
webApp?.onEvent?.('themeChanged', syncColorScheme);

async function showAccount(): Promise<void> {
  webApp?.ready();
  if (!webApp?.initData) {
    status.textContent = 'Open Lanbeb from your Telegram bot to sign in.';
    return;
  }

  try {
    const exchange = await fetch('/api/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initData: webApp.initData }),
    });
    if (exchange.status === 401) {
      status.textContent = 'Close Lanbeb and reopen it from Telegram to sign in.';
      return;
    }
    if (!exchange.ok) throw new Error('Session unavailable');
    const { token } = await exchange.json() as MiniAppSession;
    const response = await fetch('/api/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (response.status === 401) {
      status.textContent = 'Close Lanbeb and reopen it from Telegram to sign in.';
      return;
    }
    if (!response.ok) throw new Error('Account unavailable');
    const account = await response.json() as MiniAppAccount;
    const name = [account.firstName, account.lastName].filter(Boolean).join(' ');
    profileName.textContent = name;
    initial.textContent = Array.from(name)[0]?.toLocaleUpperCase() ?? 'L';
    if (account.username) {
      username.textContent = `@${account.username}`;
      username.hidden = false;
    }
    profile.hidden = false;
    status.hidden = true;
    showChallenges(token, webApp.close?.bind(webApp));
  } catch {
    status.textContent = 'Lanbeb could not load your account. Close and reopen it to try again.';
  }
}

void showAccount();
