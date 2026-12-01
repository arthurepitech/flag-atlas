// HTTP layer: security headers on every response, and opaque flag addresses.
import { test } from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { load } from '../src/data/library.ts';
import { RoomManager } from '../src/game/room-manager.ts';
import { AI_PROVIDERS, createRouter } from '../src/http/routes.ts';

const data = load();
const handler = createRouter({ data, rooms: new RoomManager(data), publicDir: path.join(import.meta.dirname, '..', 'public') });

function request(url: string): Promise<{ status: number; headers: Record<string, string> }> {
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
    handler({ url, headers: {} } as IncomingMessage, res as unknown as ServerResponse);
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
