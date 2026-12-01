// What part of the world map to show: the boxes of countries and regions, and the view that
// fits them in the map's box on screen. Pure, so it is unit tested (test/map-view.test.ts).
//
// Map units are those of data/map/world.json (the projected world is width × height). A view
// always has the shape of the box on screen, so it can crop the world ("cover") as well as
// show all of it ("contain").

export interface Box { x: number; y: number; width: number; height: number }
export interface View { x: number; y: number; w: number; h: number }
export interface Size { width: number; height: number }

// A country as world.json describes it: its shapes and its label point.
export interface CountryShape { d: string; x: number; y: number }

// How far from its label point a country's shapes count for its box, in map units. Without
// it, Siberia would stretch Europe to the Pacific and French Guiana would bring South America
// into Europe.
const HOME_REACH = 150;

// Every polygon of an SVG path made of absolute M, L and Z commands (as build-map writes them).
export function pathBoxes(d: string): Box[] {
  const boxes: Box[] = [];
  for (const polygon of d.split('M').slice(1)) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const [, xs, ys] of polygon.matchAll(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g)) {
      const x = Number(xs);
      const y = Number(ys);
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    if (x1 >= x0) boxes.push({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
  }
  return boxes;
}

export function unionBox(boxes: readonly Box[]): Box | null {
  if (!boxes.length) return null;
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.width));
  const y1 = Math.max(...boxes.map((b) => b.y + b.height));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

function clipBox(box: Box, to: Box): Box | null {
  const x0 = Math.max(box.x, to.x);
  const y0 = Math.max(box.y, to.y);
  const x1 = Math.min(box.x + box.width, to.x + to.width);
  const y1 = Math.min(box.y + box.height, to.y + to.height);
  return x1 >= x0 && y1 >= y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}

// A country's box near home: a shape centred within `reach` of the label point counts whole
// (the mainland), a farther one only for its part within reach. A tiny island state is at
// least its label point.
export function homeBox(country: CountryShape, reach = HOME_REACH): Box {
  const around = { x: country.x - reach, y: country.y - reach, width: reach * 2, height: reach * 2 };
  const parts = pathBoxes(country.d).map((b) => {
    const away = Math.max(Math.abs(b.x + b.width / 2 - country.x), Math.abs(b.y + b.height / 2 - country.y));
    return away <= reach ? b : clipBox(b, around);
  });
  return unionBox([...parts.filter((b): b is Box => !!b), { x: country.x, y: country.y, width: 0, height: 0 }]) ?? around;
}

// A region spread over more than half the map crosses its edge (Oceania on both sides of the
// date line): keep the side of the widest gap that holds the most countries.
export function mainCluster<T extends { x: number }>(items: readonly T[], mapWidth: number): T[] {
  const sorted = [...items].sort((a, b) => a.x - b.x);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (!first || !last || last.x - first.x <= mapWidth / 2) return sorted;
  let cut = 1;
  for (let i = 1; i < sorted.length; i++) {
    const gap = (sorted[i]?.x ?? 0) - (sorted[i - 1]?.x ?? 0);
    if (gap > (sorted[cut]?.x ?? 0) - (sorted[cut - 1]?.x ?? 0)) cut = i;
  }
  const left = sorted.slice(0, cut);
  const right = sorted.slice(cut);
  return left.length > right.length ? left : right;
}

// What a view starts on: the box of a group of countries, and where they are on average from
// west to east. A view narrower than the box centres there rather than on the box: Russia's
// east would otherwise push Western Europe off a phone.
export interface Frame { box: Box; focusX: number }

// A region (its main cluster) or the whole world.
export function regionFrame(countries: readonly CountryShape[], mapWidth: number, cluster = true): Frame | null {
  const kept = cluster ? mainCluster(countries, mapWidth) : countries;
  const box = unionBox(kept.map((c) => homeBox(c)));
  return box ? { box, focusX: kept.reduce((sum, c) => sum + c.x, 0) / kept.length } : null;
}

// A box grown by `margin` (a share of its height) on every side: fitted by its height, the
// box itself then takes 1 / (1 + 2 × margin) of the view (85 % for a margin of 0.09).
export function expandBox(box: Box, margin: number): Box {
  const pad = margin * box.height;
  return { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 };
}

// The view of the screen box's shape around `target`: "contain" shows all of it, "cover" fills
// the box with it and crops what overflows.
export function fitView(target: Box, size: Size, mode: 'contain' | 'cover'): View {
  const sx = target.width / size.width;
  const sy = target.height / size.height;
  const scale = mode === 'contain' ? Math.max(sx, sy) : Math.min(sx, sy);
  const w = scale * size.width;
  const h = scale * size.height;
  return { x: target.x + target.width / 2 - w / 2, y: target.y + target.height / 2 - h / 2, w, h };
}

export interface StartOptions {
  margin: number;
  // When "contain" would leave the target less than this share of the box height, the view
  // covers the box with it instead and the player pans sideways. A region always fills the
  // height (1); the whole world only when a tall phone would show mostly sea (0.75).
  minFill: number;
}

export function startView({ box, focusX }: Frame, size: Size, { margin, minFill }: StartOptions): View {
  const padded = expandBox(box, margin);
  const contain = fitView(padded, size, 'contain');
  if (padded.height / contain.h >= minFill - 1e-9) return contain;
  const cover = fitView(padded, size, 'cover');
  const x = Math.min(padded.x + padded.width - cover.w, Math.max(padded.x, focusX - cover.w / 2));
  return { ...cover, x };
}

// Keeps a view possible: from the whole map in the box down to `maxZoom` times closer, and
// within `bounds` (the map, and the margin around where the game starts, so a region at the
// top of the map is not pushed against the top of the screen). A view larger than that is
// centred on the map.
export function clampView(view: View, map: Size, size: Size, maxZoom: number, bounds?: Box): View {
  const area = bounds ?? { x: 0, y: 0, width: map.width, height: map.height };
  const whole = fitView({ x: 0, y: 0, width: map.width, height: map.height }, size, 'contain');
  const most = whole.w / size.width;
  const scale = Math.min(most, Math.max(most / maxZoom, view.w / size.width));
  const w = scale * size.width;
  const h = scale * size.height;
  const place = (centre: number, length: number, start: number, extent: number, mapExtent: number): number =>
    (length >= extent ? (mapExtent - length) / 2 : Math.min(start + extent - length, Math.max(start, centre - length / 2)));
  return {
    x: place(view.x + view.w / 2, w, area.x, area.width, map.width),
    y: place(view.y + view.h / 2, h, area.y, area.height, map.height),
    w,
    h,
  };
}
