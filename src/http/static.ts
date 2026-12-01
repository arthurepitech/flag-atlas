// Static files (gzipped when the browser accepts it) and small JSON responses.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { IncomingMessage, ServerResponse } from 'node:http';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.json', '.map', '.svg', '.webmanifest', '.txt']);
const gzipCache = new Map<string, { mtimeMs: number; buf: Buffer }>();

const acceptsGzip = (req: IncomingMessage) => /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));

export function sendJSON(req: IncomingMessage, res: ServerResponse, status: number, body: unknown): void {
  const raw = Buffer.from(JSON.stringify(body));
  const headers = { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding' };
  if (raw.length > 1024 && acceptsGzip(req)) {
    res.writeHead(status, { ...headers, 'Content-Encoding': 'gzip' });
    res.end(zlib.gzipSync(raw));
    return;
  }
  res.writeHead(status, headers);
  res.end(raw);
}

export function notFound(res: ServerResponse): void {
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
}

// The browser app must be built before the server can serve it (public/index.html and the
// hashed files it names). Returns what is missing, in words a developer can act on, or null.
export function missingBuild(publicDir: string): string | null {
  const index = path.join(publicDir, 'index.html');
  if (!fs.existsSync(index)) return `${index} is missing: run "npm run build" first`;
  const html = fs.readFileSync(index, 'utf8');
  const assets = [...html.matchAll(/(?:href|src)="\/(assets\/[^"]+)"/g)].map((m) => m[1] ?? '');
  if (!assets.length) return `${index} names no built file: run "npm run build" again`;
  const gone = assets.filter((asset) => !fs.existsSync(path.join(publicDir, asset)));
  return gone.length ? `${gone.join(', ')} missing in ${publicDir}: run "npm run build" again` : null;
}

// Serves `relPath` from `root`, refusing any path that escapes it.
export function serveFile(req: IncomingMessage, res: ServerResponse, root: string, relPath: string, cache: string): void {
  const file = path.resolve(root, relPath);
  if (!file.startsWith(root + path.sep)) return notFound(res);
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) return notFound(res);
    const ext = path.extname(file);
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cache, Vary: 'Accept-Encoding' };
    const gzip = COMPRESSIBLE.has(ext) && acceptsGzip(req);
    const cached = gzipCache.get(file);
    if (gzip && cached && cached.mtimeMs === stat.mtimeMs) {
      res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip' });
      res.end(cached.buf);
      return;
    }
    fs.readFile(file, (readErr, buf) => {
      if (readErr) return notFound(res);
      if (!gzip) {
        res.writeHead(200, headers);
        res.end(buf);
        return;
      }
      const zipped = zlib.gzipSync(buf);
      gzipCache.set(file, { mtimeMs: stat.mtimeMs, buf: zipped });
      res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip' });
      res.end(zipped);
    });
  });
}
