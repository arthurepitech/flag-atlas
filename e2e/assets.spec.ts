// The built page refers to files named after their content: a deployment can never pair a new
// page with an old style sheet from the browser's cache.
import { expect, test } from '@playwright/test';

test('the page points at built files that exist and are cached for good, and is itself revalidated', async ({ request }) => {
  const page = await request.get('/');
  expect(page.status()).toBe(200);
  expect(page.headers()['cache-control']).toBe('no-cache');
  const html = await page.text();
  const css = /<link rel="stylesheet" href="(\/assets\/app-[A-Z0-9]+\.css)">/.exec(html)?.[1];
  const js = /<script type="module" src="(\/assets\/app-[A-Z0-9]+\.js)"><\/script>/.exec(html)?.[1];
  expect(css, 'a hashed style sheet').toBeTruthy();
  expect(js, 'a hashed script').toBeTruthy();
  for (const [url, type] of [[css, 'text/css'], [js, 'text/javascript']] as const) {
    const file = await request.get(url ?? '');
    expect(file.status(), url).toBe(200);
    expect(file.headers()['content-type']).toContain(type);
    expect(file.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
  }
  // The former fixed names are gone.
  expect((await request.get('/app.css')).status()).toBe(404);
  expect((await request.get('/app.js')).status()).toBe(404);
});
