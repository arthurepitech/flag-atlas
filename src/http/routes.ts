// HTTP routes: JSON API, flag images, the world map and the web app itself.
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Library } from '../data/library.ts';
import type { RoomManager } from '../game/room-manager.ts';
import { log } from '../infra/log.ts';
import { notFound, sendJSON, serveFile } from './static.ts';

// The AI providers the browser may call with the player's own key (see client/ai/providers.ts).
export const AI_PROVIDERS = [
  'https://api.openai.com', 'https://api.anthropic.com', 'https://generativelanguage.googleapis.com', 'https://openrouter.ai',
];

// Sent with every response. Scripts and styles come from this site only; style attributes are
// allowed (the flag wall and the stat bars use them), never inline scripts.
const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': [
    "default-src 'self'", "script-src 'self'", "style-src 'self'", "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:", "font-src 'self'", `connect-src 'self' ${AI_PROVIDERS.join(' ')}`,
    "manifest-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

interface RouterDeps {
  data: Library;
  rooms: RoomManager;
  publicDir: string;
}

export function createRouter({ data, rooms, publicDir }: RouterDeps) {
  function route(req: IncomingMessage, res: ServerResponse): void {
    let p: string;
    try { p = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname); } catch { return notFound(res); }
    if (p.includes('\0')) return notFound(res);

    if (p === '/api/languages') return sendJSON(req, res, 200, data.languageList());
    if (p.startsWith('/api/lang/')) {
      const bundle = data.clientBundle(p.slice('/api/lang/'.length));
      return bundle ? sendJSON(req, res, 200, bundle) : sendJSON(req, res, 404, { error: 'unknown language' });
    }
    if (p === '/healthz') return sendJSON(req, res, 200, { ok: true, countries: data.countries.length });
    if (p.startsWith('/flags/')) return serveFile(req, res, data.flagDir, p.slice('/flags/'.length), 'public, max-age=604800');
    if (p === '/map/world.json') return serveFile(req, res, path.dirname(data.mapFile), 'world.json', 'public, max-age=86400');
    // In-game flag images use an opaque URL (/g/<game id>/<round>) so the file name
    // (fr.svg…) never gives the answer away.
    const inGame = /^\/g\/([a-z0-9]+)\/(\d+)$/.exec(p);
    if (inGame) {
      const file = rooms.flagFileFor(inGame[1], Number(inGame[2]));
      return file ? serveFile(req, res, data.flagDir, file, 'private, max-age=3600') : notFound(res);
    }
    // Fonts and the built files (named after their content) never change; everything else,
    // index.html first, is revalidated so a deployment shows up at once.
    const cache = p.startsWith('/fonts/') || p.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
    return serveFile(req, res, publicDir, p === '/' ? 'index.html' : p.slice(1), cache);
  }

  // A bad request must never take the whole game down.
  return (req: IncomingMessage, res: ServerResponse): void => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    try {
      route(req, res);
    } catch (e) {
      log.error('http request failed', { url: req.url, error: (e as Error).message });
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Server error');
    }
  };
}
