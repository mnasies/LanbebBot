const encoder = new TextEncoder();
const decoder = new TextDecoder();
const launchLifetimeSeconds = 5 * 60;
const clockSkewSeconds = 30;
const sessionLifetimeSeconds = 60 * 60;

interface TelegramIdentity {
  telegram_id: number;
  first_name: string;
  avatar?: string;
  last_name: string | null;
  username: string | null;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function hmacKey(secret: BufferSource): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign', 'verify',
  ]);
}

export async function verifyTelegramLaunch(
  initData: string,
  botToken: string
): Promise<TelegramIdentity | null> {
  const fields = new URLSearchParams(initData);
  const hash = fields.get('hash');
  const rawTimestamp = fields.get('auth_date');
  const user = fields.get('user');
  if (!hash || !/^[a-f0-9]{64}$/i.test(hash) || !rawTimestamp || !/^\d+$/.test(rawTimestamp) || !user) {
    return null;
  }

  const timestamp = Number(rawTimestamp);
  const age = Math.floor(Date.now() / 1000) - timestamp;
  if (!isPositiveInteger(timestamp) || age < -clockSkewSeconds || age > launchLifetimeSeconds) {
    return null;
  }

  const seen = new Set<string>();
  const lines: string[] = [];
  fields.sort();
  for (const [key, value] of fields) {
    if (seen.has(key) || !/^[a-z0-9_]+$/i.test(key) || /[\r\n]/.test(value)) return null;
    seen.add(key);
    if (key !== 'hash') lines.push(`${key}=${value}`);
  }

  const labelKey = await hmacKey(encoder.encode('WebAppData'));
  const secret = await crypto.subtle.sign('HMAC', labelKey, encoder.encode(botToken));
  const key = await hmacKey(secret);
  const signature = Uint8Array.from(hash.match(/../g) ?? [], (byte) => Number.parseInt(byte, 16));
  const valid = await crypto.subtle.verify('HMAC', key, signature, encoder.encode(lines.join('\n')));
  if (!valid) return null;

  try {
    const identity = JSON.parse(user) as Record<string, unknown> | null;
    if (!identity || !isPositiveInteger(identity['id']) || typeof identity['first_name'] !== 'string') {
      return null;
    }
    return {
      ...(typeof identity['photo_url'] === 'string' && /^https:\/\/(?:[a-z0-9-]+\.)*t\.me\//i.test(identity['photo_url'])
        ? { avatar: identity['photo_url'] } : {}),
      telegram_id: identity['id'],
      first_name: identity['first_name'],
      last_name: typeof identity['last_name'] === 'string' ? identity['last_name'] : null,
      username: typeof identity['username'] === 'string' ? identity['username'] : null,
    };
  } catch {
    return null;
  }
}

function encodeBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));
}

export async function issueMiniAppSession(userId: number, secret: string): Promise<string> {
  const expiresAt = Math.floor(Date.now() / 1000) + sessionLifetimeSeconds;
  const payload = encodeBase64Url(encoder.encode(JSON.stringify({ userId, expiresAt })));
  const key = await hmacKey(encoder.encode(secret));
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return `${payload}.${encodeBase64Url(new Uint8Array(signature))}`;
}

export async function readMiniAppSession(
  authorization: string | null,
  secret: string
): Promise<number | null> {
  if (!authorization || authorization.length > 512) return null;
  const [, payload, signature] = /^Bearer ([\w-]+)\.([\w-]{43})$/i.exec(authorization) ?? [];
  if (!payload || !signature) return null;

  try {
    const key = await hmacKey(encoder.encode(secret));
    const valid = await crypto.subtle.verify(
      'HMAC', key, decodeBase64Url(signature), encoder.encode(payload)
    );
    if (!valid) return null;
    const session = JSON.parse(decoder.decode(decodeBase64Url(payload))) as Record<string, unknown> | null;
    if (
      !session || !isPositiveInteger(session['userId']) || !isPositiveInteger(session['expiresAt'])
      || session['expiresAt'] <= Math.floor(Date.now() / 1000)
    ) return null;
    return session['userId'];
  } catch {
    return null;
  }
}
