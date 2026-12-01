// Shared steps of the browser tests.
import { expect, type Page } from '@playwright/test';

// Pixels the page is wider than the screen. Against the layout viewport (clientWidth): a phone
// zooms out to fit a page that is too wide, which makes innerWidth grow with it.
export const horizontalOverflow = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

export async function createGame(page: Page, name = 'Arthur', { visibility = 'private' }: { visibility?: 'private' | 'public' } = {}): Promise<void> {
  await page.goto('/');
  await page.locator('#name').fill(name);
  if (visibility === 'public') await page.locator('#createVisibility [data-value="public"]').click();
  await page.locator('#create').click();
  await expect(page.locator('#start')).toBeVisible();
}

// Skips every round left, up to the results (bots and faked AI models answer at once).
export async function passUntilResults(page: Page): Promise<void> {
  const results = page.locator('.results-hero');
  while (!(await results.isVisible())) {
    // After the last round the results replace the button: that click may find nothing.
    await page.locator('#pass:enabled').click({ timeout: 1000 }).catch(() => undefined);
  }
}

export async function addPip(page: Page): Promise<void> {
  await page.locator('#tab-bot').click();
  await page.locator('[data-level="novice"]').click();
  await expect(page.locator('.players')).toContainText('Pip');
}

// A setting of the lobby, by the value of its option (the radio groups of client/ui/choice.ts).
export async function choose(page: Page, setting: 'mode' | 'count' | 'timer' | 'feedback', value: string): Promise<void> {
  const option = page.locator(`#${setting} [role="radio"][data-value="${value}"]`);
  await option.click();
  await expect(option).toHaveAttribute('aria-checked', 'true');
}

// The region, through the select-only combobox (client/ui/select.ts).
export async function chooseRegion(page: Page, label: RegExp): Promise<void> {
  await page.locator('#continent').click();
  await page.getByRole('option', { name: label }).click();
  await expect(page.locator('#continent')).toContainText(label);
}
