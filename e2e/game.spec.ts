import { expect, test, type Page } from '@playwright/test';

async function createGame(page: Page, name = 'Arthur'): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Create a game' }).click();
  await expect(page.getByRole('heading', { name: 'Lobby' })).toBeVisible();
}

test('a full game against the computer, up to the results', async ({ page }) => {
  await createGame(page);
  await page.getByRole('tab', { name: 'The computer' }).click();
  await page.locator('[data-level="novice"]').click();
  await expect(page.locator('.players')).toContainText('Pip');
  await page.locator('#count').selectOption('10');
  await page.getByRole('button', { name: 'Start game' }).click();
  for (let round = 0; round < 10; round++) {
    await expect(page.locator('#flag')).toHaveAttribute('data-round', String(round));
    await page.locator('#answer').fill('France');
    await page.locator('#answer').press('Enter');
  }
  await expect(page.locator('.results-hero')).toBeVisible();
  await expect(page.locator('.scoreboard')).toContainText('Pip');
  await expect(page.locator('.round')).toHaveCount(10);
});

test('a map game: pick a country, confirm it, then pass the other rounds', async ({ page }) => {
  await createGame(page);
  await page.getByRole('tab', { name: 'The computer' }).click();
  await page.locator('[data-level="novice"]').click();
  await expect(page.locator('.players')).toContainText('Pip');
  await page.locator('#mode').selectOption('map');
  await page.locator('#count').selectOption('10');
  await page.getByRole('button', { name: 'Start game' }).click();

  const submit = page.locator('#submit');
  await expect(page.locator('#targetName')).not.toHaveText('?');
  // Clicks are ignored until the map is loaded and unlocked for the round.
  await expect(async () => {
    await page.locator('svg.map:not(.loupe-map) path[data-code="BR"]').click();
    await expect(submit).toBeEnabled({ timeout: 500 });
  }).toPass();
  // The computer has usually answered already: the next round may start right away.
  await submit.click();

  for (let round = 1; round < 10; round++) {
    await expect(page.locator('#mapHost')).toHaveAttribute('data-round', String(round));
    await expect(page.locator('#pass')).toBeEnabled();
    await page.locator('#pass').click();
  }
  await expect(page.locator('.results-hero')).toBeVisible();
  await expect(page.locator('.round')).toHaveCount(10);
  await expect(page.locator('.round').first()).toContainText('Brazil');
});

test('the AI tab shows only its form, and the API key never reaches our server', async ({ page }) => {
  const sent: string[] = [];
  page.on('websocket', (ws) => ws.on('framesent', (frame) => sent.push(String(frame.payload))));
  await createGame(page);
  await page.getByRole('tab', { name: 'Your AI model' }).click();
  await expect(page.locator('.levels')).toBeHidden();
  await expect(page.locator('.privacy')).toContainText('never to our server');
  await page.locator('#aiKey').fill('sk-test-must-stay-in-the-browser');
  await page.locator('#aiModel').fill('claude-opus-5-5');
  await page.getByRole('button', { name: 'Play against claude-opus-5-5' }).click();
  await expect(page.locator('.players')).toContainText('claude-opus-5-5');
  expect(sent.some((frame) => frame.includes('"addAi"'))).toBe(true);
  expect(sent.join('')).not.toContain('sk-test-must-stay-in-the-browser');
});

test('a remembered key is erased from the device as soon as "remember" is unticked', async ({ page }) => {
  const saved = (): Promise<string | null> => page.evaluate(() => localStorage.getItem('flagatlas.aiKeys'));
  await createGame(page);
  await page.getByRole('tab', { name: 'Your AI model' }).click();
  await page.locator('#aiKey').fill('sk-test-remembered');
  await page.locator('#aiRemember').check();
  await page.locator('#aiModel').fill('claude-haiku-5-5');
  await page.getByRole('button', { name: 'Play against claude-haiku-5-5' }).click();
  await expect(page.locator('.players')).toContainText('claude-haiku-5-5');
  expect(await saved()).toContain('sk-test-remembered');

  await page.locator('[data-remove]').click();
  await expect(page.locator('#aiRemember')).toBeChecked();
  await page.locator('#aiRemember').uncheck();
  expect(await saved()).toBeNull();
  await expect(page.locator('#aiKey')).toHaveValue('sk-test-remembered'); // still usable during this visit
});

test('the home page switches language and fits small screens', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Français' }).click();
  await expect(page.getByRole('heading', { name: 'Jouer' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('the architecture page has its own address', async ({ page }) => {
  await page.goto('/#about');
  await expect(page.getByRole('heading', { name: /refereed by the server/ })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { name: 'Flag Atlas', level: 1 })).toBeVisible();
});

test("a returning player keeps what was saved under the game's former name", async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('flagquiz.prefs', JSON.stringify({ name: 'Returning' }));
    }
  });
  await page.goto('/');
  await expect(page.getByLabel('Your name')).toHaveValue('Returning');
  const [old, current] = await page.evaluate(() => [localStorage.getItem('flagquiz.prefs'), localStorage.getItem('flagatlas.prefs')]);
  expect(old).toBeNull();
  expect(JSON.parse(current ?? '{}')).toMatchObject({ name: 'Returning' });
});
