import { expect, test, type Page } from '@playwright/test';
import { addPip, choose, createGame, horizontalOverflow } from './helpers.ts';

test('a full game against the computer, up to the results', async ({ page }) => {
  await createGame(page);
  await expect(page.getByRole('heading', { name: 'Lobby' })).toBeVisible();
  await page.getByRole('tab', { name: 'The computer' }).click();
  await page.locator('[data-level="novice"]').click();
  await expect(page.locator('.players')).toContainText('Pip');
  await choose(page, 'count', '10');
  await page.getByRole('button', { name: 'Start game' }).click();
  for (let round = 0; round < 10; round++) {
    await expect(page.locator('#flag')).toHaveAttribute('data-round', String(round));
    await page.locator('#answer').fill('France');
    await page.locator('#answer').press('Enter');
  }
  await expect(page.locator('.results-hero')).toBeVisible();
  await expect(page.locator('.podium')).toContainText('Pip');
  await expect(page.locator('.round')).toHaveCount(10);
});

test('a map game: pick a country, confirm it, then pass the other rounds', async ({ page }) => {
  await createGame(page);
  await addPip(page);
  await choose(page, 'mode', 'map');
  await choose(page, 'count', '10');
  await page.getByRole('button', { name: 'Start game' }).click();

  const submit = page.locator('#submit');
  await expect(page.locator('#targetName')).not.toHaveText('?');
  // Clicks are ignored until the map is loaded and unlocked for the round.
  await expect(async () => {
    await page.locator('svg.map:not(.loupe-map) path[data-code="TD"]').click();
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
  await expect(page.locator('.round').first()).toContainText('Chad');
});

test('the AI tab shows only its form, and the API key never reaches our server', async ({ page }) => {
  const sent: string[] = [];
  page.on('websocket', (ws) => ws.on('framesent', (frame) => sent.push(String(frame.payload))));
  await createGame(page);
  await page.getByRole('tab', { name: 'Your AI models' }).click();
  await expect(page.locator('.levels')).toBeHidden();
  await expect(page.locator('.privacy')).toContainText('never to our server');
  await page.locator('#aiKey').fill('sk-test-must-stay-in-the-browser');
  await page.locator('#aiModel').fill('claude-opus-5-5');
  await page.getByRole('button', { name: 'Add claude-opus-5-5' }).click();
  await expect(page.locator('.players')).toContainText('claude-opus-5-5');
  expect(sent.some((frame) => frame.includes('"addAi"'))).toBe(true);
  expect(sent.join('')).not.toContain('sk-test-must-stay-in-the-browser');
});

test('a remembered key is erased from the device as soon as "remember" is unticked', async ({ page }) => {
  const saved = (): Promise<string | null> => page.evaluate(() => localStorage.getItem('flagatlas.aiKeys'));
  await createGame(page);
  await page.getByRole('tab', { name: 'Your AI models' }).click();
  await page.locator('#aiKey').fill('sk-test-remembered');
  await page.locator('#aiRemember').check();
  await page.locator('#aiModel').fill('claude-haiku-5-5');
  await page.getByRole('button', { name: 'Add claude-haiku-5-5' }).click();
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
  await page.getByRole('radio', { name: 'Français' }).click();
  await expect(page.getByRole('heading', { name: 'Jouer', exact: true })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

// Distinctive texts of each screen, in every language besides English.
const TRANSLATED = [
  {
    language: 'Français', nav: 'Site', aboutLink: "Comment c'est construit", github: "Code source sur GitHub (s'ouvre dans un nouvel onglet)",
    aboutTitle: /arbitré par le serveur/, aboutColumn: 'Pourquoi', back: 'Retour',
    create: 'Créer une partie', lobby: 'Salle d’attente', computer: "L'ordinateur", ai: "Tes modèles d'IA", aiKey: "Clé d'API",
  },
  {
    language: 'Deutsch', nav: 'Website', aboutLink: 'Wie es gebaut ist', github: 'Quellcode auf GitHub (öffnet sich in einem neuen Tab)',
    aboutTitle: /mit dem Server als Schiedsrichter/, aboutColumn: 'Warum', back: 'Zurück',
    create: 'Spiel erstellen', lobby: 'Warteraum', computer: 'Der Computer', ai: 'Deine KI-Modelle', aiKey: 'API-Schlüssel',
  },
];

// Words no French or German interface text contains: a sentence or label left in English shows
// up here. Words that exist in French or German ("a", "in", "on", "was", "will") are left out.
const ENGLISH = /\b(the|and|with|your|you|is|are|it|of|for|to|by|from|this|not|can|game|games|player|players|answer|answers|country|countries|map)\b/i;

// Lines of the page (visible text, labels, titles, placeholders, alt texts) that read as English.
async function englishLines(page: Page): Promise<string[]> {
  const text = await page.evaluate(() => [
    document.title,
    document.body.innerText,
    ...[...document.querySelectorAll('[aria-label], [title], [placeholder], [alt]')]
      .flatMap((el) => ['aria-label', 'title', 'placeholder', 'alt'].map((name) => el.getAttribute(name) ?? '')),
  ].join('\n'));
  return text.split('\n').filter((line) => ENGLISH.test(line));
}

for (const lang of TRANSLATED) {
  test(`the page shell, the architecture page and the lobby are in ${lang.language}`, async ({ page }) => {
    await page.goto('/');
    await page.getByRole('radio', { name: lang.language }).click();
    const nav = page.getByRole('navigation', { name: lang.nav });
    await expect(nav.getByRole('link', { name: lang.github })).toBeVisible();
    expect(await englishLines(page)).toEqual([]);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

    await nav.getByRole('link', { name: lang.aboutLink }).click();
    await expect(page.getByRole('heading', { level: 1, name: lang.aboutTitle })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: lang.aboutColumn })).toBeVisible();
    expect(await englishLines(page)).toEqual([]);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

    await page.getByRole('button', { name: lang.back }).click();
    await page.getByRole('button', { name: lang.create }).click();
    await expect(page.getByRole('heading', { name: lang.lobby })).toBeVisible();
    expect(await englishLines(page)).toEqual([]);
    await page.getByRole('tab', { name: lang.computer }).click();
    await expect(page.locator('[data-level="novice"]')).toBeVisible();
    expect(await englishLines(page)).toEqual([]);
    await page.getByRole('tab', { name: lang.ai }).click();
    await expect(page.getByLabel(lang.aiKey, { exact: true })).toBeVisible();
    expect(await englishLines(page)).toEqual([]);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });
}

test('the app bar links to the code on GitHub and to LinkedIn, in a new tab without referrer', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Site' });
  const github = nav.getByRole('link', { name: 'Source code on GitHub (opens in a new tab)' });
  const linkedin = nav.getByRole('link', { name: 'The author on LinkedIn (opens in a new tab)' });
  await expect(github).toHaveAttribute('href', 'https://github.com/arthurepitech/flag-atlas');
  await expect(linkedin).toHaveAttribute('href', 'https://www.linkedin.com/in/arthur-dossantos-tech/');
  for (const link of [github, linkedin]) {
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(link).toHaveAttribute('title', /.+/);
    const box = await link.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
  // GitHub first, then LinkedIn, at the end of the bar.
  const [g, l] = [await github.boundingBox(), await linkedin.boundingBox()];
  expect((g?.x ?? 0) < (l?.x ?? 0)).toBe(true);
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
