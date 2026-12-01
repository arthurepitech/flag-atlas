// The map's views (client/map/view.ts): country and region boxes, contain and cover, margins,
// the start view, and the limits of panning and zooming.
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import type { WorldMapData } from '../shared/protocol.ts';
import {
  clampView, expandBox, fitView, homeBox, mainCluster, pathBoxes, regionFrame, startView, unionBox, type Box, type View,
} from '../client/map/view.ts';

const square = (x: number, y: number, size: number): string => `M${x},${y}L${x + size},${y}L${x + size},${y + size}L${x},${y + size}Z`;
const near = (actual: number, expected: number, what: string): void =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${what}: ${actual} instead of ${expected}`);
const sameView = (actual: View, expected: View): void => {
  for (const k of ['x', 'y', 'w', 'h'] as const) near(actual[k], expected[k], k);
};
const right = (b: Box): number => b.x + b.width;

test('each polygon of a path has its own box', () => {
  assert.deepStrictEqual(pathBoxes(`${square(10, 20, 5)}${square(100, 0, 2.5)}`), [
    { x: 10, y: 20, width: 5, height: 5 },
    { x: 100, y: 0, width: 2.5, height: 2.5 },
  ]);
  assert.deepStrictEqual(pathBoxes('M-3.5,4L1,-2Z'), [{ x: -3.5, y: -2, width: 4.5, height: 6 }]);
  assert.deepStrictEqual(pathBoxes(''), []);
});

test('boxes join and grow by a share of their height', () => {
  assert.strictEqual(unionBox([]), null);
  assert.deepStrictEqual(unionBox([{ x: 0, y: 0, width: 10, height: 10 }, { x: 20, y: -5, width: 5, height: 5 }]), { x: 0, y: -5, width: 25, height: 15 });
  assert.deepStrictEqual(expandBox({ x: 0, y: 0, width: 200, height: 100 }, 0.1), { x: -10, y: -10, width: 220, height: 120 });
});

test("a country's box keeps its mainland and leaves far territories out", () => {
  // A mainland around the label point, an island close by, an overseas territory far away.
  const country = { d: `${square(100, 100, 40)}${square(150, 110, 5)}${square(900, 500, 20)}`, x: 120, y: 120 };
  assert.deepStrictEqual(homeBox(country, 150), { x: 100, y: 100, width: 55, height: 40 });
});

test('a huge country counts only for its part within reach', () => {
  // One shape from x 0 to 1000, label at its western end (Russia's Siberia for Europe).
  const country = { d: 'M0,0L1000,0L1000,100L0,100Z', x: 100, y: 50 };
  const box = homeBox(country, 150);
  assert.strictEqual(box.x, 0);
  assert.strictEqual(right(box), 250);
});

test('a tiny island state is at least its label point', () => {
  assert.deepStrictEqual(homeBox({ d: '', x: 40, y: 60 }), { x: 40, y: 60, width: 0, height: 0 });
});

test('a region across the edge of the map keeps its larger side', () => {
  const items = [{ x: 20 }, { x: 40 }, { x: 1700 }, { x: 1800 }, { x: 1950 }];
  assert.deepStrictEqual(mainCluster(items, 2000).map((i) => i.x), [1700, 1800, 1950]);
  // Within half the map's width, nothing is left out.
  assert.deepStrictEqual(mainCluster([{ x: 900 }, { x: 100 }, { x: 1000 }], 2000).map((i) => i.x), [100, 900, 1000]);
  assert.deepStrictEqual(mainCluster([], 2000), []);
});

test('contain shows all of the target, cover fills the box with it', () => {
  const target = { x: 0, y: 0, width: 200, height: 100 };
  // A tall box: contain fits the width, cover the height.
  sameView(fitView(target, { width: 100, height: 200 }, 'contain'), { x: 0, y: -150, w: 200, h: 400 });
  sameView(fitView(target, { width: 100, height: 200 }, 'cover'), { x: 75, y: 0, w: 50, h: 100 });
  // A box of the same shape: both are the target.
  sameView(fitView(target, { width: 400, height: 200 }, 'contain'), { x: 0, y: 0, w: 200, h: 100 });
  sameView(fitView(target, { width: 400, height: 200 }, 'cover'), { x: 0, y: 0, w: 200, h: 100 });
});

test('the whole world covers a tall box and is contained in a wide one', () => {
  const land = { box: { x: 0, y: 0, width: 2000, height: 860 }, focusX: 1000 };
  const world = { margin: 0, minFill: 0.75 };
  // A phone: the land fills the height, the player pans sideways.
  const phone = startView(land, { width: 360, height: 450 }, world);
  near(phone.h, 860, 'phone height');
  assert.ok(phone.w < 2000);
  // A desktop box a little taller than the land: the land still fills most of it, all shown.
  const desktop = startView(land, { width: 1136, height: 568 }, world);
  near(desktop.w, 2000, 'desktop width');
  assert.ok(860 / desktop.h >= 0.75);
});

const REGION = { margin: 0.09, minFill: 1 };
const EUROPE = { box: { x: 830, y: 10, width: 530, height: 320 }, focusX: 1040 };

test('a region fills about 85 % of the height on a tall box, centred where its countries are', () => {
  const view = startView(EUROPE, { width: 360, height: 450 }, REGION);
  const share = EUROPE.box.height / view.h;
  assert.ok(share > 0.8 && share < 0.9, `share of the height: ${share}`);
  near(view.y + view.h / 2, EUROPE.box.y + EUROPE.box.height / 2, 'centred vertically');
  near(view.x + view.w / 2, EUROPE.focusX, 'centred on the countries, not on the box');
  assert.ok(view.w < EUROPE.box.width, 'a wide region is panned sideways');
});

test('a region cropped sideways never shows beyond its margin', () => {
  const west = startView({ ...EUROPE, focusX: 0 }, { width: 360, height: 450 }, REGION);
  const padded = expandBox(EUROPE.box, REGION.margin);
  near(west.x, padded.x, 'stops at the west of the region');
  const east = startView({ ...EUROPE, focusX: 5000 }, { width: 360, height: 450 }, REGION);
  near(east.x + east.w, padded.x + padded.width, 'stops at the east of the region');
});

test('a region fills the height of a wide box too, all of it shown', () => {
  const view = startView(EUROPE, { width: 1136, height: 420 }, REGION);
  near(EUROPE.box.height / view.h, 1 / 1.18, 'share of the height');
  assert.ok(view.x <= EUROPE.box.x && view.x + view.w >= EUROPE.box.x + EUROPE.box.width, 'all of the width');
});

test('a region at the top of the map stays centred instead of being pushed up', () => {
  const map = { width: 2000, height: 888 };
  const size = { width: 360, height: 450 };
  const top = { box: { x: 900, y: 5, width: 300, height: 200 }, focusX: 1050 };
  const start = startView(top, size, REGION);
  const bounds = unionBox([{ x: 0, y: 0, ...map }, expandBox(top.box, REGION.margin)]) ?? assert.fail('bounds');
  const kept = clampView(start, map, size, 40, bounds);
  near(kept.y, start.y, 'the margin above the region is kept');
  assert.ok(kept.y < 0);
  // Without that margin in the bounds, the map's edge would push the region up.
  assert.strictEqual(clampView(start, map, size, 40).y, 0);
});

test('zooming out stops at the whole map, zooming in at the closest zoom', () => {
  const map = { width: 2000, height: 1000 };
  const box = { width: 400, height: 400 };
  const out = clampView({ x: 0, y: 0, w: 99_999, h: 99_999 }, map, box, 40);
  sameView(out, { x: 0, y: -500, w: 2000, h: 2000 });
  const close = clampView({ x: 500, y: 500, w: 1, h: 1 }, map, box, 40);
  near(close.w, 50, 'closest');
});

test('the view never leaves the map', () => {
  const map = { width: 2000, height: 1000 };
  const box = { width: 400, height: 400 };
  sameView(clampView({ x: -300, y: -50, w: 400, h: 400 }, map, box, 40), { x: 0, y: 0, w: 400, h: 400 });
  sameView(clampView({ x: 1900, y: 900, w: 400, h: 400 }, map, box, 40), { x: 1600, y: 600, w: 400, h: 400 });
});

test('on the real map, the regions are framed on their own countries', () => {
  const root = path.join(import.meta.dirname, '..', 'data');
  const map = JSON.parse(fs.readFileSync(path.join(root, 'map', 'world.json'), 'utf8')) as WorldMapData;
  const library = JSON.parse(fs.readFileSync(path.join(root, 'countries.json'), 'utf8')) as { countries: { code: string; continent: string }[] };
  const of = (continent: string) => map.countries.filter((c) => library.countries.find((x) => x.code === c.code)?.continent === continent);
  const at = (code: string) => map.countries.find((c) => c.code === code) ?? assert.fail(code);
  const inside = (b: Box, code: string): boolean => {
    const c = at(code);
    return c.x >= b.x && c.x <= right(b) && c.y >= b.y && c.y <= b.y + b.height;
  };

  const box = (countries: WorldMapData['countries'], cluster = true): Box => (regionFrame(countries, map.width, cluster) ?? assert.fail('no countries')).box;
  const europe = box(of('europe'));
  for (const code of ['PT', 'IS', 'NO', 'CY', 'RU']) assert.ok(inside(europe, code), `${code} in Europe`);
  assert.ok(right(europe) < map.width * 0.7, 'Siberia does not stretch Europe to the Pacific');
  assert.ok(europe.y + europe.height < map.height * 0.45, 'French Guiana and Réunion stay out');

  const oceania = box(of('oceania'));
  for (const code of ['AU', 'NZ', 'PG', 'FJ']) assert.ok(inside(oceania, code), `${code} in Oceania`);
  assert.ok(oceania.width < map.width / 2, 'one side of the date line');

  const americas = box(of('americas'));
  const us = homeBox(at('US'));
  assert.ok(americas.x <= us.x, 'the whole mainland of the United States');
  for (const code of ['CA', 'BR', 'CL', 'JM']) assert.ok(inside(americas, code), `${code} in the Americas`);

  const world = box(map.countries, false);
  // A phone's view of Europe centres on its countries, west of the box's middle (Russia).
  const frame = regionFrame(of('europe'), map.width) ?? assert.fail('europe');
  assert.ok(frame.focusX < europe.x + europe.width / 2);
  assert.ok(world.width > map.width * 0.95 && world.height > map.height * 0.9, 'the whole world');
});
