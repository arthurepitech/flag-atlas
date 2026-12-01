// The built files' names in the page shell (scripts/assets.ts).
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { renderIndex } from '../scripts/assets.ts';

const ASSETS = { css: '/assets/app-AB12CD34.css', js: '/assets/app-EF56GH78.js' };

test('the page shell gets the built files in place of /app.css and /app.js', () => {
  const html = renderIndex('<link rel="stylesheet" href="/app.css"><script type="module" src="/app.js"></script>', ASSETS);
  assert.strictEqual(html, `<link rel="stylesheet" href="${ASSETS.css}"><script type="module" src="${ASSETS.js}"></script>`);
});

test('a shell without its two references, or with one twice, is refused', () => {
  assert.throws(() => renderIndex('<script type="module" src="/app.js"></script>', ASSETS), /\/app\.css/);
  assert.throws(() => renderIndex('<link href="/app.css"><link href="/app.css"><script src="/app.js"></script>', ASSETS), /exactly once/);
});

test('client/index.html is a shell the build can fill', () => {
  const template = fs.readFileSync(path.join(import.meta.dirname, '..', 'client', 'index.html'), 'utf8');
  const html = renderIndex(template, ASSETS);
  assert.ok(html.includes(ASSETS.css) && html.includes(ASSETS.js));
  assert.doesNotMatch(html, /\/app\.(css|js)"/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/, 'no inline script (Content Security Policy)');
});
