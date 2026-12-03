// Layout checks: every screen fits a small phone in every language, the map game keeps its
// buttons within reach, touch targets are large enough, and the back button never moves the
// heading.
import { expect, test, type Page } from '@playwright/test';
import { addPip, choose, createGame, horizontalOverflow, passUntilResults } from './helpers.ts';

const LANGUAGES = ['en', 'fr', 'de'];

async function fits(page: Page, screen: string): Promise<void> {
  expect(await horizontalOverflow(page), `${screen} is wider than the screen`).toBeLessThanOrEqual(0);
}

test.describe('on a 360 px phone', () => {
  test.use({ viewport: { width: 360, height: 780 } });
  test.skip(({ isMobile }) => !isMobile, 'phone layout');

  for (const lang of LANGUAGES) {
    test(`every screen fits, in ${lang}`, async ({ page }) => {
      test.setTimeout(150_000);
      await page.addInitScript((code) => {
        if (!localStorage.getItem('flagatlas.prefs')) localStorage.setItem('flagatlas.prefs', JSON.stringify({ lang: code }));
      }, lang);
      await createGame(page);
      await fits(page, 'lobby, a friend');
      for (const tab of ['bot', 'ai']) {
        await page.locator(`#tab-${tab}`).click();
        await fits(page, `lobby, ${tab}`);
      }
      await page.locator('#aiModel').fill('c');
      await fits(page, 'lobby, model suggestions');
      await page.locator('#continent').click();
      await fits(page, 'lobby, region list');
      await page.keyboard.press('Escape');

      await addPip(page);
      await choose(page, 'count', '10');
      await choose(page, 'timer', '30');
      await choose(page, 'feedback', 'live');
      await page.locator('#start').click();
      await expect(page.locator('#flag')).toHaveAttribute('data-round', '0');
      await fits(page, 'flags game');
      await page.locator('#answer').fill('Atlantis');
      await page.locator('#answer').press('Enter');
      await expect(page.locator('#feedback')).toBeVisible();
      await fits(page, 'flags game, correction');
      await passUntilResults(page);
      await fits(page, 'results, flags');

      await page.locator('#again').click();
      await choose(page, 'mode', 'map');
      await choose(page, 'count', '10');
      await page.locator('#start').click();
      await expect(page.locator('svg.map:not(.loupe-map)')).toBeVisible();
      await fits(page, 'map game');
      // The map is large enough to play and both buttons are on screen, under the thumb.
      const view = page.viewportSize() ?? { width: 0, height: 0 };
      const map = await page.locator('.map-wrap').boundingBox();
      expect(map?.height ?? 0).toBeGreaterThanOrEqual(240);
      for (const id of ['#pass', '#submit']) {
        const box = await page.locator(id).boundingBox();
        expect(box, id).toBeTruthy();
        expect((box?.y ?? 0) + (box?.height ?? 0), `${id} is below the screen`).toBeLessThanOrEqual(view.height);
        expect(box?.y ?? 0, `${id} is in the bottom half`).toBeGreaterThan(view.height / 2);
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      }
      await passUntilResults(page);
      await fits(page, 'results, map');

      await page.locator('#leave').click();
      await expect(page.locator('#openStats')).toBeVisible();
      await fits(page, 'home with history');
      await page.locator('#openStats').click();
      await expect(page.locator('.kpis')).toBeVisible();
      await fits(page, 'stats');
      await page.goto('/#about');
      await expect(page.locator('.about-metrics')).toBeVisible();
      await fits(page, 'how it is built');
    });
  }

  // The most missed countries are whatever a player missed: the longest names, missed often, must
  // still fit beside their count (a random game once pushed the German stats 10 px too wide).
  for (const lang of LANGUAGES) {
    test(`the stats fit with the longest country names, in ${lang}`, async ({ page }) => {
      const missed = ['CF', 'GQ', 'PG', 'DO', 'KN', 'VC', 'AG', 'GW', 'LI', 'TM'];
      const game = {
        id: 'long-names', at: Date.now(), mode: 'flags', replay: false, answered: 120,
        rounds: Array.from({ length: 12 }, () => missed.map((code) => [code, 0])).flat(),
        me: { name: 'Arthur', score: 0 }, others: [{ name: 'Bot', lang, score: 1, kind: 'bot' }],
      };
      await page.addInitScript(([code, history]) => {
        localStorage.setItem('flagatlas.prefs', JSON.stringify({ lang: code }));
        localStorage.setItem('flagatlas.history', history);
      }, [lang, JSON.stringify([game])] as const);
      await page.goto('/');
      await page.locator('#openStats').click();
      await expect(page.locator('.missed li')).toHaveCount(missed.length);
      await fits(page, 'stats, longest names');
    });
  }

  test('reconnecting to a game fits too, with the banner under the bar', async ({ page }) => {
    await page.routeWebSocket(/\/ws$/, (ws) => ws.close());
    await page.addInitScript(() => sessionStorage.setItem('flagatlas.session', JSON.stringify({ code: 'QWXZ', token: 't'.repeat(24), playerId: 'p1' })));
    await page.goto('/?room=QWXZ');
    await expect(page.locator('#conn')).toBeVisible();
    await fits(page, 'reconnecting');
    const banner = await page.locator('#conn').boundingBox();
    const icon = await page.locator('.results-hero__icon').boundingBox();
    expect((banner?.y ?? 0) + (banner?.height ?? 0)).toBeLessThanOrEqual(icon?.y ?? 0);
  });

  test('controls are at least 44 px for a finger', async ({ page }) => {
    const small = (): Promise<string[]> => page.evaluate(() => [...document.querySelectorAll<HTMLElement>(
      '.appbar a, .appbar button, #app button, #app a[href], #app input:not([type="checkbox"]), #app [role="combobox"], .ui-switch',
    )].filter((el) => {
      const box = el.getBoundingClientRect();
      return box.width > 0 && (box.height < 44 || box.width < 44);
    }).map((el) => `${el.tagName} ${el.id || el.className} ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`));
    await page.goto('/');
    expect(await small()).toEqual([]);
    await createGame(page);
    for (const tab of ['friend', 'bot', 'ai']) {
      await page.locator(`#tab-${tab}`).click();
      expect(await small(), tab).toEqual([]);
    }
  });
});

type Rect = { x: number; y: number; width: number; height: number };
const box = async (page: Page, selector: string): Promise<Rect> => {
  const found = await page.locator(selector).first().boundingBox();
  if (!found) throw new Error(`${selector} is not on screen`);
  return found;
};
const same = (a: Rect, b: Rect, what: string): void => {
  for (const k of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(a[k] - b[k]), `${what}: ${k}`).toBeLessThanOrEqual(0.5);
};

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test.describe(`secondary pages at ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test('the back button and the title are in the same place on every secondary page', async ({ page }) => {
      await createGame(page);
      const column = await box(page, '#app h1'); // a main screen's title: the column's left edge
      await page.locator('#leave').click();
      await expect(page.locator('#create')).toBeVisible();

      const seen: Record<string, { back: Rect; eyebrow: Rect; title: Rect }> = {};
      for (const address of ['/#about', '/#stats']) {
        await page.goto(address);
        await expect(page.locator('#back')).toBeVisible();
        seen[address] = { back: await box(page, '#back'), eyebrow: await box(page, '#app .eyebrow'), title: await box(page, '#app h1') };
      }
      const about = seen['/#about'];
      const stats = seen['/#stats'];
      if (!about || !stats) throw new Error('missing page');
      same(about.back, stats.back, 'back button');
      expect(Math.abs(about.title.x - stats.title.x), 'title x').toBeLessThanOrEqual(0.5);
      expect(Math.abs(about.title.y - stats.title.y), 'title y').toBeLessThanOrEqual(0.5);
      expect(Math.abs(about.eyebrow.y - stats.eyebrow.y), 'eyebrow y').toBeLessThanOrEqual(0.5);

      // On the left edge of the content column, right under the app bar, 44 px at least.
      const bar = await box(page, '.appbar');
      expect(Math.abs(about.back.x - column.x), 'aligned with the column').toBeLessThanOrEqual(0.5);
      expect(Math.abs(about.title.x - column.x), 'title in the column').toBeLessThanOrEqual(0.5);
      expect(about.back.y).toBeGreaterThanOrEqual(bar.y + bar.height);
      expect(about.back.y + about.back.height).toBeLessThanOrEqual(about.eyebrow.y);
      expect(about.back.height).toBeGreaterThanOrEqual(44);
      expect(about.back.width).toBeGreaterThanOrEqual(44);
      await expect(page.locator('#back')).toHaveAccessibleName('Back');
    });
  });
}

test('back goes through the history, and Escape goes back too', async ({ page }) => {
  await page.goto('/');
  await page.locator('#openAbout').click();
  await expect(page).toHaveURL(/#about$/);
  await page.locator('#back').click();
  await expect(page.locator('#create')).toBeVisible();
  await expect(page).not.toHaveURL(/#about/);
  // The browser's own back button returns to the same place.
  await page.locator('#openAbout').click();
  await page.goBack();
  await expect(page.locator('#create')).toBeVisible();
  // Escape, from the keyboard.
  await page.goto('/#about');
  await page.keyboard.press('Escape');
  await expect(page.locator('#create')).toBeVisible();
  await expect(page.locator('#back')).toBeHidden();
});
