// HTTP layer: security headers on every response, and opaque flag addresses.
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { load } from '../src/data/library.ts';
import { RoomManager } from '../src/game/room-manager.ts';
import { AI_PROVIDERS, createRouter } from '../src/http/routes.ts';
import { missingBuild } from '../src/http/static.ts';

const data = load();
const handler = createRouter({ data, rooms: new RoomManager(data), publicDir: path.join(import.meta.dirname, '..', 'public') });

function request(url: string, router = handler): Promise<{ status: number; headers: Record<string, string> }> {
  return new Promise((resolve) => {
    const headers: Record<string, string> = {};
    let status = 200;
    const res = {
      headersSent: false,
      setHeader(name: string, value: string) { headers[name.toLowerCase()] = value; },
      writeHead(code: number, extra: Record<string, string> = {}) {
        status = code;
        for (const [k, v] of Object.entries(extra)) headers[k.toLowerCase()] = v;
      },
      end() { resolve({ status, headers }); },
    };
    router({ url, headers: {} } as IncomingMessage, res as unknown as ServerResponse);
  });
}

test('every response carries the security headers', async () => {
  for (const url of ['/healthz', '/does-not-exist']) {
    const { headers } = await request(url);
    const csp = headers['content-security-policy'] ?? '';
    assert.match(csp, /script-src 'self'(;|$)/, 'no inline or remote script');
    assert.match(csp, /frame-ancestors 'none'/);
    for (const provider of AI_PROVIDERS) assert.ok(csp.includes(provider), `${provider} may be called by the AI opponent`);
    assert.strictEqual(headers['x-content-type-options'], 'nosniff');
    assert.strictEqual(headers['x-frame-options'], 'DENY');
  }
});

test('flag files are only reachable through a running game', async () => {
  assert.strictEqual((await request('/g/unknowngame/0')).status, 404);
  assert.strictEqual((await request('/flags/../server.ts')).status, 404);
});

test('built files are cached for good, the page itself is always revalidated', async () => {
  // A built public folder, as scripts/build-client.ts writes it.
  const publicDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flag-atlas-public-'));
  fs.mkdirSync(path.join(publicDir, 'assets'));
  fs.writeFileSync(path.join(publicDir, 'index.html'), '<link rel="stylesheet" href="/assets/app-AB12CD34.css">');
  fs.writeFileSync(path.join(publicDir, 'assets', 'app-AB12CD34.css'), 'body{}');
  const router = createRouter({ data, rooms: new RoomManager(data), publicDir });
  try {
    const page = await request('/', router);
    assert.strictEqual(page.status, 200);
    assert.strictEqual(page.headers['cache-control'], 'no-cache');
    const css = await request('/assets/app-AB12CD34.css', router);
    assert.strictEqual(css.status, 200);
    assert.strictEqual(css.headers['cache-control'], 'public, max-age=31536000, immutable');
    assert.strictEqual((await request('/assets/../index.html', router)).headers['cache-control'], 'no-cache');
  } finally {
    fs.rmSync(publicDir, { recursive: true, force: true });
  }
});

test('the server refuses to start without the built app, and says what to run', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flag-atlas-unbuilt-'));
  try {
    assert.match(missingBuild(dir) ?? '', /index\.html is missing: run "npm run build" first/);
    fs.writeFileSync(path.join(dir, 'index.html'), '<link rel="stylesheet" href="/assets/app-AB12.css"><script type="module" src="/assets/app-CD34.js"></script>');
    assert.match(missingBuild(dir) ?? '', /assets\/app-AB12\.css, assets\/app-CD34\.js missing/);
    fs.mkdirSync(path.join(dir, 'assets'));
    fs.writeFileSync(path.join(dir, 'assets', 'app-AB12.css'), '');
    fs.writeFileSync(path.join(dir, 'assets', 'app-CD34.js'), '');
    assert.strictEqual(missingBuild(dir), null);
    fs.writeFileSync(path.join(dir, 'index.html'), '<p>no bundle</p>');
    assert.match(missingBuild(dir) ?? '', /names no built file/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
