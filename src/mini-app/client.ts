import type { MiniAppAccount, MiniAppSession, ReaderSettings } from './contracts';
import { showChallenges } from './challenges.js';

declare global {
  interface Window {
    Telegram?: { WebApp?: {
      initData: string;
      colorScheme?: 'light' | 'dark';
      onEvent?(event: 'themeChanged', handler: () => void): void;
      ready(): void;
    } };
  }
}

const status = document.querySelector<HTMLElement>('#status')!;
const profile = document.querySelector<HTMLElement>('#profile')!;
const initial = document.querySelector<HTMLElement>('#profile-initial')!;

const webApp = window.Telegram?.WebApp;
let preference: ReaderSettings['theme'] = 'auto';
function syncColorScheme() {
  const theme = preference === 'auto' ? webApp?.colorScheme : preference;
  if (theme) document.documentElement.dataset['theme'] = theme;
  else delete document.documentElement.dataset['theme'];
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
    function applySettings(settings?: ReaderSettings) {
      preference = settings?.theme ?? 'auto';
      const name = settings?.displayName || account.firstName;
      initial.textContent = Array.from(name)[0]?.toLocaleUpperCase() ?? 'L';
      syncColorScheme();
    }
    applySettings(account.settings);
    profile.hidden = false;
    document.querySelector<HTMLButtonElement>('#settings')!.hidden = false;
    status.hidden = true;
    showChallenges(token, account, applySettings);
  } catch {
    status.textContent = 'Lanbeb could not load your account. Close and reopen it to try again.';
  }
}

void showAccount();
