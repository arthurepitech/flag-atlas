// The map's start view: the land fills a phone's map, a region game starts on its region, the
// view fits again when the screen turns (until the player moves it), and every round starts
// from the same view.
import { expect, test, type Page } from '@playwright/test';
import { addPip, choose, chooseRegion, createGame } from './helpers.ts';

const MAP = 'svg.map:not(.loupe-map)';

async function startMapGame(page: Page, region?: RegExp, feedback: 'end' | 'live' = 'end'): Promise<void> {
  await createGame(page);
  await addPip(page);
  await choose(page, 'mode', 'map');
  if (region) await chooseRegion(page, region);
  await choose(page, 'count', '10');
  await choose(page, 'feedback', feedback);
  await page.locator('#start').click();
  await expect(page.locator(`${MAP} path[data-code]`).first()).toBeAttached();
  await expect(page.locator('#pass')).toBeEnabled();
}

// The share of the map's height the visible countries take (those in play), the room left
// above them, and how many lie outside sideways.
const landInView = (page: Page) => page.evaluate((selector) => {
  const wrap = document.querySelector('.map-wrap')?.getBoundingClientRect();
  if (!wrap) return { share: 0, above: 0, outside: 0 };
  let top = Infinity;
  let bottom = -Infinity;
  let outside = 0;
  for (const path of document.querySelectorAll(`${selector} .countries path:not(.out)`)) {
    const r = path.getBoundingClientRect();
    if (r.right < wrap.left || r.left > wrap.right) {
      outside++;
      continue;
    }
    top = Math.min(top, Math.max(r.top, wrap.top));
    bottom = Math.max(bottom, Math.min(r.bottom, wrap.bottom));
  }
  return { share: (bottom - top) / wrap.height, above: (top - wrap.top) / wrap.height, outside };
}, MAP);

// A point of the screen where the country itself is under the pointer (its box's centre may be
// in the sea).
async function pointIn(page: Page, code: string): Promise<{ x: number; y: number }> {
  const point = await page.evaluate(([selector, c]) => {
    const path = document.querySelector(`${selector} path[data-code="${c}"]`);
    if (!path) return null;
    const r = path.getBoundingClientRect();
    for (let gy = 1; gy < 12; gy++) {
      for (let gx = 1; gx < 12; gx++) {
        const x = r.left + (r.width * gx) / 12;
        const y = r.top + (r.height * gy) / 12;
        if (document.elementsFromPoint(x, y).find((n) => n.getAttribute('data-code'))?.getAttribute('data-code') === c) return { x, y };
      }
    }
    return null;
  }, [MAP, code] as const);
  if (!point) throw new Error(`${code} is not on screen`);
  return point;
}

const viewBox = async (page: Page): Promise<number[]> =>
  ((await page.locator(MAP).getAttribute('viewBox')) ?? '').split(' ').map(Number);

// Where a country is on screen relative to the map's box.
const placeOf = (page: Page, code: string) => page.evaluate(([selector, c]) => {
  const wrap = document.querySelector('.map-wrap')?.getBoundingClientRect();
  const r = document.querySelector(`${selector} path[data-code="${c}"]`)?.getBoundingClientRect();
  if (!wrap || !r) return { inside: false, outside: true, width: 0 };
  return {
    inside: r.left >= wrap.left && r.right <= wrap.right && r.top >= wrap.top && r.bottom <= wrap.bottom,
    outside: r.right < wrap.left || r.left > wrap.right || r.bottom < wrap.top || r.top > wrap.bottom,
    width: r.width,
  };
}, [MAP, code] as const);

test.describe('on a 390 × 844 phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test.skip(({ isMobile }) => !isMobile, 'phone layout');

  test('the land fills the height of the map at the start, and the whole world is a tap away', async ({ page }) => {
    await startMapGame(page);
    const start = await landInView(page);
    expect(start.share, 'land height in the map').toBeGreaterThan(0.8);
    expect(start.outside, 'the player pans sideways to the rest').toBeGreaterThan(0);

    await page.locator('.map-zoom [data-z="reset"]').click();
    const whole = await landInView(page);
    expect(whole.outside, 'every country in view').toBe(0);
    // Zooming out stops at the whole world.
    const [, , width] = await viewBox(page);
    await page.locator('.map-zoom [data-z="out"]').click();
    expect((await viewBox(page))[2]).toBeCloseTo(width ?? 0, 3);
  });

  test('the view fits again when the phone turns, until the player moves the map', async ({ page }) => {
    await startMapGame(page);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(async () => (await landInView(page)).outside, { message: 'landscape: the whole world' }).toBe(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(async () => (await landInView(page)).share).toBeGreaterThan(0.8);

    // A drag: from now on a new screen size keeps the player's zoom (a refit would change it).
    const box = await page.locator(MAP).boundingBox();
    if (!box) throw new Error('no map');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 120, box.y + box.height / 2, { steps: 6 });
    await page.mouse.up();
    const scale = async (): Promise<number> => ((await viewBox(page))[2] ?? 0) / ((await page.locator(MAP).boundingBox())?.width ?? 1);
    const zoom = await scale();
    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(async () => (await page.locator(MAP).boundingBox())?.width).toBeGreaterThan(600);
    expect(await scale()).toBeCloseTo(zoom, 3);
  });

  test('a Europe game fills the map with Europe; the rest is quieter but still a wrong answer', async ({ page }) => {
    await startMapGame(page, /^Europe/, 'live');
    const europe = await landInView(page);
    expect(europe.share, "Europe's height in the map").toBeGreaterThan(0.75);
    expect(europe.above, 'not pushed against the top').toBeGreaterThan(0.02);

    const algeria = page.locator(`${MAP} path[data-code="DZ"]`);
    const germany = page.locator(`${MAP} path[data-code="DE"]`);
    await expect(algeria).toHaveClass(/\bout\b/);
    await expect(germany).not.toHaveClass(/\bout\b/);
    const fill = (code: string) => page.locator(`${MAP} path[data-code="${code}"]`).evaluate((el) => getComputedStyle(el).fill);
    expect(await fill('DZ')).not.toBe(await fill('DE'));

    // No highlight outside the region; Germany lights up.
    let at = await pointIn(page, 'DZ');
    await page.mouse.move(at.x, at.y);
    await expect(algeria).not.toHaveClass(/\bhover\b/);
    at = await pointIn(page, 'DE');
    await page.mouse.move(at.x, at.y);
    await expect(germany).toHaveClass(/\bhover\b/);

    // Algeria can still be picked, and it is graded as any wrong country.
    const submit = page.locator('#submit');
    await expect(async () => {
      const point = await pointIn(page, 'DZ');
      await page.mouse.click(point.x, point.y);
      await expect(submit).toBeEnabled({ timeout: 500 });
    }).toPass();
    await expect(submit).toHaveText(/Algeria/);
    await submit.click();
    await expect(page.locator('#feedback')).toHaveClass(/feedback--ko/);
    await expect(page.locator('#feedback')).toContainText('Algeria');
  });

  test('every round starts from the same view', async ({ page }) => {
    // The same fit: its height in map units and its centre. The box itself may change a little
    // (a long country name takes two lines).
    const fit = async (): Promise<[number, number]> => {
      const [x = 0, , w = 0, h = 0] = await viewBox(page);
      return [Math.round(x + w / 2), Math.round(h)];
    };
    await startMapGame(page);
    const first = await fit();
    await page.locator('.map-zoom [data-z="in"]').click();
    expect(await fit()).not.toEqual(first);
    await page.locator('#pass').click();
    await expect(page.locator('#mapHost')).toHaveAttribute('data-round', '1');
    await expect.poll(fit).toEqual(first);
  });
});

test('a region game starts zoomed on its region', async ({ page, isMobile }) => {
  await startMapGame(page, /^Europe/);
  const germany = await placeOf(page, 'DE');
  expect(germany.inside, 'Germany in view').toBe(true);
  expect(germany.width, 'Germany large enough to tap').toBeGreaterThan(15);
  // A wide screen shows all of Europe; a phone fills its height and pans sideways to the rest.
  const all = isMobile ? ['PL', 'IT'] : ['PT', 'GR', 'FI'];
  for (const code of all) expect((await placeOf(page, code)).inside, `${code} in view`).toBe(true);
  expect((await placeOf(page, 'AR')).outside, 'Argentina out of view').toBe(true);
});
