// Games of more than two: the four bot levels at once, several AI models from two providers
// (their APIs faked by route interception), and a public game joined from another home page.
import { expect, test, type Page, type Route } from '@playwright/test';
import { choose, createGame, passUntilResults } from './helpers.ts';

test('one person against the four computer levels, up to the ranking', async ({ page }) => {
  await createGame(page);
  await page.locator('#tab-bot').click();
  for (const level of ['novice', 'casual', 'expert', 'atlas']) await page.locator(`[data-level="${level}"]`).click();
  await expect(page.locator('#players .player')).toHaveCount(5);
  await expect(page.locator('#seatCount')).toHaveText('5 of 16 seats');
  await choose(page, 'count', '10');
  await page.locator('#start').click();
  await expect(page.locator('#status .chip')).toHaveCount(5);
  await passUntilResults(page);
  await expect(page.locator('.podium__place')).toHaveCount(3);
  await expect(page.locator('.ranks__row')).toHaveCount(2);
  for (const name of ['Arthur', 'Pip', 'Marco', 'Magellan', 'Atlas']) await expect(page.locator('.results-card')).toContainText(name);
  await expect(page.locator('.round').first().locator('.answer')).toHaveCount(5);
});

// The providers' APIs, as the browser calls them (CORS included): each model gives its own
// country, one is rate limited.
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, x-api-key, anthropic-version, anthropic-dangerous-direct-browser-access',
};
const ANSWERS: Record<string, string> = { 'gpt-5': 'France', 'gpt-5-mini': 'Japan', 'claude-opus-5-5': 'Brazil' };
const KEYS = { openai: 'sk-test-openai-stays-here', anthropic: 'sk-ant-test-anthropic-stays-here' };

async function fakeProvider(route: Route, reply: (model: string) => unknown): Promise<void> {
  const request = route.request();
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  const model = String((request.postDataJSON() as { model?: string } | null)?.model ?? '');
  if (model === 'claude-haiku-5-5') return route.fulfill({ status: 429, headers: CORS, body: 'rate limited' });
  return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(reply(model)) });
}

async function addModel(page: Page, provider: string, key: string, model: string): Promise<void> {
  await page.locator('#aiProvider').click();
  await page.getByRole('option', { name: provider, exact: true }).click();
  await page.locator('#aiKey').fill(key);
  await page.locator('#aiModel').fill(model);
  await page.locator('#aiModel').press('Escape');
  await page.locator('#aiAdd').click();
  await expect(page.locator('#players')).toContainText(model);
}

test('several AI models from two providers each answer every flag, and no key reaches our server', async ({ page }) => {
  const frames: string[] = [];
  page.on('websocket', (ws) => ws.on('framesent', (frame) => frames.push(String(frame.payload))));
  await page.route('https://api.openai.com/**', (route) => fakeProvider(route, (model) => ({ choices: [{ message: { content: ANSWERS[model] ?? '?' } }] })));
  await page.route('https://api.anthropic.com/**', (route) => fakeProvider(route, (model) => ({ content: [{ type: 'text', text: ANSWERS[model] ?? '?' }] })));

  await createGame(page);
  await page.locator('#tab-ai').click();
  await addModel(page, 'OpenAI', KEYS.openai, 'gpt-5');
  await addModel(page, 'OpenAI', KEYS.openai, 'gpt-5-mini');
  await addModel(page, 'Anthropic', KEYS.anthropic, 'claude-opus-5-5');
  await addModel(page, 'Anthropic', KEYS.anthropic, 'claude-haiku-5-5');
  await expect(page.locator('#keyList')).toContainText('OpenAI');
  await expect(page.locator('#keyList .tag--key-set')).toHaveCount(2);
  // The same model twice is refused.
  await page.locator('#aiModel').fill('gpt-5');
  await expect(page.locator('#aiAdd')).toBeEnabled();
  await page.locator('#aiProvider').click();
  await page.getByRole('option', { name: 'OpenAI', exact: true }).click();
  await page.locator('#aiModel').fill('gpt-5');
  await expect(page.locator('#aiAdd')).toBeDisabled();
  await expect(page.locator('#players .player')).toHaveCount(5);

  await choose(page, 'count', '10');
  await page.locator('#start').click();
  // The rate limited model passes, and the host is told why.
  await expect(page.locator('#toast')).toContainText('claude-haiku-5-5');
  await passUntilResults(page);

  const rounds = page.locator('.round');
  await expect(rounds).toHaveCount(10);
  for (const round of await rounds.all()) {
    for (const answer of Object.values(ANSWERS)) await expect(round).toContainText(answer);
    await expect(round.locator('.answer', { hasText: 'claude-haiku-5-5' })).toContainText('skipped');
  }
  const sent = frames.join('\n');
  expect(sent).toContain('"addAi"');
  for (const key of Object.values(KEYS)) expect(sent).not.toContain(key);
});

test('a public game appears live on another home page, is joined with a nickname and starts', async ({ page, browser }) => {
  const visitorContext = await browser.newContext();
  const visitor = await visitorContext.newPage();
  await visitor.goto('/');
  await expect(visitor.locator('#publicTitle')).toBeVisible();

  const host = `Host${Date.now() % 100000}`;
  await createGame(page, host, { visibility: 'public' });
  const listed = visitor.locator('.public-game', { hasText: host });
  await expect(listed).toBeVisible(); // no reload: the list follows the server
  await expect(listed).toContainText('1 of 16 players');
  await listed.getByRole('button', { name: `Join ${host}'s game` }).click();
  const nickname = listed.getByLabel('Your name');
  await expect(nickname).toBeFocused();
  await nickname.fill('Lena');
  await nickname.press('Enter');
  await expect(visitor.getByRole('heading', { name: 'Lobby' })).toBeVisible();

  await expect(page.locator('#players')).toContainText('Lena');
  await choose(page, 'count', '10');
  await page.locator('#start').click();
  await expect(page.locator('#flag')).toHaveAttribute('data-round', '0');
  await expect(visitor.locator('#flag')).toHaveAttribute('data-round', '0');
  await visitorContext.close();
});
