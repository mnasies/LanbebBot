import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { Api } from 'grammy';
import { createSqliteDb } from '../src/core/db-sqlite';
import { handleMiniAppRequest, isMiniAppPath } from '../src/http/mini-app';

const botToken = process.env['MINI_APP_TEST_BOT_TOKEN']?.trim();
const sessionSecret = process.env['MINI_APP_SESSION_SECRET']?.trim();
if (!botToken || !sessionSecret) {
  throw new Error('Set MINI_APP_TEST_BOT_TOKEN and MINI_APP_SESSION_SECRET in the local test environment.');
}

const port = Number(process.env['MINI_APP_PORT'] ?? '8788');
const assetsDir = new URL('../dist/mini-app/app/', import.meta.url);
const index = await readFile(new URL('index.html', assetsDir));
const assets = new Map([
  ['/app/', { content: index, type: 'text/html; charset=utf-8' }],
  ['/app/client.js', { content: await readFile(new URL('client.js', assetsDir)), type: 'text/javascript' }],
  ['/app/challenges.js', { content: await readFile(new URL('challenges.js', assetsDir)), type: 'text/javascript' }],
  ['/app/challenge-forms.js', { content: await readFile(new URL('challenge-forms.js', assetsDir)), type: 'text/javascript' }],
  ['/app/dom.js', { content: await readFile(new URL('dom.js', assetsDir)), type: 'text/javascript' }],
  ['/app/logging.js', { content: await readFile(new URL('logging.js', assetsDir)), type: 'text/javascript' }],
  ['/app/today.js', { content: await readFile(new URL('today.js', assetsDir)), type: 'text/javascript' }],
  ['/app/member-progress.js', { content: await readFile(new URL('member-progress.js', assetsDir)), type: 'text/javascript' }],
  ['/app/balances.js', { content: await readFile(new URL('balances.js', assetsDir)), type: 'text/javascript' }],
  ['/app/styles.css', { content: await readFile(new URL('styles.css', assetsDir)), type: 'text/css' }],
]);
const db = createSqliteDb(process.env['MINI_APP_TEST_DB_PATH']?.trim() || 'lanbeb-mini-app-test.db');
const telegram = new Api(botToken);

const server = createServer(async (incoming, outgoing) => {
  try {
    const url = new URL(incoming.url ?? '/', 'http://127.0.0.1');
    if (!isMiniAppPath(url.pathname)) {
      outgoing.writeHead(404).end();
      return;
    }

    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) {
      if (typeof value === 'string') headers.set(name, value);
      else for (const item of value ?? []) headers.append(name, item);
    }
    const method = incoming.method ?? 'GET';
    const init: RequestInit & { duplex?: 'half' } = { method, headers };
    if (method !== 'GET' && method !== 'HEAD') {
      init.body = Readable.toWeb(incoming) as ReadableStream<Uint8Array>;
      init.duplex = 'half';
    }
    const response = await handleMiniAppRequest(new Request(url, init), {
      finalizedDays: process.env['MINI_APP_FINALIZED_DAYS'] === 'true',
      db: db.client,
      botToken,
      sessionSecret,
      telegram,
      assets: {
        async fetch(request) {
          const asset = assets.get(new URL(request.url).pathname);
          if (!asset) return new Response('Not found', { status: 404 });
          return new Response(request.method === 'HEAD' ? null : asset.content, {
            headers: { 'Content-Type': asset.type },
          });
        },
      },
    });
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    if (!outgoing.headersSent) outgoing.writeHead(500);
    outgoing.end();
  }
});

server.on('close', () => db.close());
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => server.close());
}
server.listen(port, '127.0.0.1', () => {
  console.log(`[Lanbeb Mini App] Local test server at http://127.0.0.1:${port}/app/`);
});
