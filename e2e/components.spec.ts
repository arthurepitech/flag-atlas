// The form components (client/ui/): keyboard behaviour, ARIA states, and the lobby settings
// they drive reaching the game.
import { expect, test, type Page } from '@playwright/test';
import { addPip, choose, chooseRegion, createGame } from './helpers.ts';

const activeOption = (page: Page) => page.locator('#continent').evaluate((el) => {
  const id = el.getAttribute('aria-activedescendant');
  return id ? document.getElementById(id)?.textContent?.trim() ?? '' : '';
});

test('the region list works like a select from the keyboard', async ({ page }) => {
  await createGame(page);
  const field = page.locator('#continent');
  const list = page.locator('#continent-list');
  await expect(field).toHaveAttribute('role', 'combobox');
  await expect(field).toHaveAttribute('aria-expanded', 'false');
  await field.focus();

  await page.keyboard.press('ArrowDown');
  await expect(field).toHaveAttribute('aria-expanded', 'true');
  await expect(list).toBeVisible();
  expect(await activeOption(page)).toMatch(/^Whole world/);
  await page.keyboard.press('End');
  expect(await activeOption(page)).toMatch(/^Oceania/);
  await page.keyboard.press('Home');
  expect(await activeOption(page)).toMatch(/^Whole world/);
  await page.keyboard.press('e');
  expect(await activeOption(page)).toMatch(/^Europe/);
  await page.keyboard.press('Enter');
  await expect(list).toBeHidden();
  await expect(field).toBeFocused();
  await expect(field).toContainText('Europe');
  // The server took it: the number of flags now counts Europe's.
  const europe = /\((\d+)\)/.exec(await field.innerText())?.[1];
  await expect(page.locator('#count [data-value="all"]')).toContainText(`(${europe})`);

  // Escape closes without a change; so does a click elsewhere.
  await page.keyboard.press(' ');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await expect(field).toContainText('Europe');
  await field.click();
  await expect(list).toBeVisible();
  // A tap on the heading: on a phone it lands on the sheet's backdrop, which closes it too.
  await page.locator('h1').click({ force: true });
  await expect(list).toBeHidden();
  await expect(field).toContainText('Europe');
});

test('the open list stays on screen', async ({ page }) => {
  await createGame(page);
  await page.locator('#continent').click();
  // A phone's sheet slides up: measure once it has arrived.
  const list = page.locator('#continent-list');
  await page.waitForFunction(() => !document.getAnimations().some((a) => a.playState === 'running'));
  const box = await list.boundingBox();
  const view = page.viewportSize();
  expect(box && view).toBeTruthy();
  if (!box || !view) return;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height);
});

test('radio groups have one tab stop; arrows, Home and End move and choose', async ({ page }) => {
  await createGame(page);
  const group = page.locator('#count');
  await expect(group).toHaveAttribute('role', 'radiogroup');
  await expect(group.locator('[tabindex="0"]')).toHaveCount(1);
  await group.locator('[aria-checked="true"]').focus();
  await expect(group.locator('[aria-checked="true"]')).toHaveAttribute('data-value', 'all');

  await page.keyboard.press('ArrowRight'); // wraps from the last to the first
  await expect(group.locator('[aria-checked="true"]')).toHaveAttribute('data-value', '10');
  await expect(group.locator('[data-value="10"]')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(group.locator('[aria-checked="true"]')).toHaveAttribute('data-value', '20');
  await page.keyboard.press('End');
  await expect(group.locator('[aria-checked="true"]')).toHaveAttribute('data-value', 'all');
  await page.keyboard.press('Home');
  await expect(group.locator('[aria-checked="true"]')).toHaveAttribute('data-value', '10');
  await expect(group.locator('[tabindex="0"]')).toHaveAttribute('data-value', '10');
  await expect(group.locator('[tabindex="-1"]')).toHaveCount(4);
  // Tab leaves the group in one step.
  await page.keyboard.press('Tab');
  await expect(page.locator('#timer [aria-checked="true"]')).toBeFocused();
});

test('the opponent tabs switch with the arrow keys', async ({ page }) => {
  await createGame(page);
  await page.locator('#tab-friend').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#tab-bot')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#tab-bot')).toBeFocused();
  await expect(page.locator('#panel-bot')).toBeVisible();
  await expect(page.locator('#panel-friend')).toBeHidden();
  await page.keyboard.press('End');
  await expect(page.locator('#panel-ai')).toBeVisible();
});

test('the model field suggests models and still takes any name', async ({ page }) => {
  await createGame(page);
  await page.locator('#tab-ai').click();
  const input = page.locator('#aiModel');
  const list = page.locator('#aiModel-list');
  await expect(input).toHaveAttribute('role', 'combobox');
  await expect(page.locator('datalist')).toHaveCount(0);

  await input.fill('haiku');
  await expect(list).toBeVisible();
  await expect(input).toHaveAttribute('aria-expanded', 'true');
  const options = list.getByRole('option');
  await expect(options.first()).toContainText('haiku');
  for (const text of await options.allInnerTexts()) expect(text).toContain('haiku');
  await page.keyboard.press('ArrowDown');
  const picked = (await options.first().innerText()).trim();
  await expect(input).toHaveAttribute('aria-activedescendant', /aiModel-list-0/);
  await page.keyboard.press('Enter');
  await expect(list).toBeHidden();
  await expect(input).toHaveValue(picked);
  await expect(page.locator('#aiAdd')).toContainText(`Add ${picked}`);

  await input.fill('my-own-model');
  await expect(list).toBeHidden();
  await expect(page.locator('#aiAdd')).toContainText('Add my-own-model');
  await page.keyboard.press('ArrowDown'); // nothing matches: no list
  await expect(list).toBeHidden();
});

test('the provider list changes the key help and the suggested models', async ({ page }) => {
  await createGame(page);
  await page.locator('#tab-ai').click();
  await page.locator('#aiProvider').click();
  await page.getByRole('option', { name: 'OpenAI' }).click();
  await expect(page.locator('#aiProvider')).toContainText('OpenAI');
  await expect(page.locator('#aiKeyHelp')).toContainText('OpenAI');
  await expect(page.locator('#aiKeyLink')).toHaveAttribute('href', /openai/);
});

test('switches are real checkboxes, with a visible focus ring', async ({ page }) => {
  await createGame(page);
  await page.locator('#tab-ai').click();
  const remember = page.locator('#aiRemember');
  await expect(remember).toHaveAttribute('role', 'switch');
  await expect(remember).not.toBeChecked();
  await page.locator('#aiKey').focus();
  await page.keyboard.press('Tab');
  await expect(remember).toBeFocused();
  const ring = await page.locator('#aiRemember + .ui-switch__track').evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(ring).toBe('solid');
  await page.keyboard.press(' ');
  await expect(remember).toBeChecked();
  await page.getByText('Remember it on this device').click();
  await expect(remember).not.toBeChecked();
});

test('the settings chosen in the lobby are the ones the game uses', async ({ page }) => {
  await createGame(page);
  await addPip(page);
  await choose(page, 'mode', 'map');
  await expect(page.locator('#mapHints')).toBeChecked();
  await page.locator('#mapHints').uncheck();
  await chooseRegion(page, /^Europe/);
  await choose(page, 'count', '10');
  await choose(page, 'timer', '15');
  await page.locator('#start').click();

  await expect(page.locator('#progressText')).toHaveText('Country 1 / 10');
  await expect(page.locator('#timer')).toBeVisible();
  const seconds = Number((await page.locator('#timerText').innerText()).replace(/\D/g, ''));
  expect(seconds).toBeGreaterThan(0);
  expect(seconds).toBeLessThanOrEqual(15);
  await expect(page.locator('#targetName')).not.toHaveText('?');
  const target = await page.locator('#targetName').innerText();
  const bundle = await page.evaluate(async () => (await fetch('/api/lang/en')).json() as Promise<{
    countryNames: Record<string, string>; continentOf: Record<string, string>;
  }>);
  const code = Object.entries(bundle.countryNames).find(([, name]) => name === target)?.[0] ?? '';
  expect(bundle.continentOf[code]).toBe('europe');
  // Without the names on hover, the confirm button never says which country was picked.
  const submit = page.locator('#submit');
  await expect(async () => {
    await page.locator('svg.map:not(.loupe-map) path[data-code="DE"]').click();
    await expect(submit).toBeEnabled({ timeout: 500 });
  }).toPass();
  await expect(submit).toHaveText('Confirm');
});

test('a guest sees the host settings, locked, and follows their changes', async ({ page, browser }) => {
  await createGame(page);
  const code = (await page.locator('.room-code').innerText()).trim();
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await guest.goto(`/?room=${code}`);
  await guest.locator('#name').fill('Lena');
  await guest.locator('#join').click();
  await expect(guest.locator('#waitHost')).toContainText('Arthur');
  await expect(guest.locator('.lobby-settings .tag')).toContainText('Chosen by Arthur');

  for (const radio of await guest.locator('#mode [role="radio"], #count [role="radio"], #timer [role="radio"]').all()) {
    await expect(radio).toBeDisabled();
  }
  await expect(guest.locator('#continent')).toHaveAttribute('aria-disabled', 'true');
  await guest.locator('#continent').click({ force: true });
  await expect(guest.locator('#continent-list')).toBeHidden();

  await choose(page, 'timer', '20');
  await expect(guest.locator('#timer [aria-checked="true"]')).toHaveAttribute('data-value', '20');
  await guestContext.close();
});
