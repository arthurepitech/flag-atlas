// Builds data/map/world.json (the blank map of the "map" game mode) from Natural Earth.
//
//   npm run build-map [-- path/to/ne_50m_admin_0_countries.geojson]
//
// Without a path, the 1:50m Natural Earth countries are downloaded. Output: projected
// SVG paths for every country of data/countries.json (plus grey land for other territories),
// a label point per country, and a `tiny` flag for countries too small to click without
// a marker. Re-run after `npm run add-country`.
import fs from 'node:fs';
import path from 'node:path';
import { geoNaturalEarth1, geoPath } from 'd3-geo';
import { topology } from 'topojson-server';
import { presimplify, simplify, quantile } from 'topojson-simplify';
import { feature } from 'topojson-client';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import type { GeometryCollection, Topology } from 'topojson-specification';
import * as lib from './lib.ts';

const SOURCE_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson';
const OUT = path.join(lib.DATA_DIR, 'map', 'world.json');
const WIDTH = 2000;
const TINY_AREA = 60; // px² at WIDTH: below this a country gets a clickable marker
const SIMPLIFY_QUANTILE = 0.3;

interface SourceProps { ISO_A2_EH?: string; ISO_A2?: string; POSTAL?: string; LABEL_X: number; LABEL_Y: number; HOMEPART: number }
interface Props { code: string | null; lon: number; lat: number; home: number }
interface Entry { code: string; parts: string[]; area: number; label: [number, number] | null }

const round1 = (n: number): number => Math.round(n * 10) / 10;
const round2 = (n: number): number => Math.round(n * 100) / 100;

async function loadSource(): Promise<FeatureCollection<Geometry, SourceProps>> {
  const file = process.argv[2];
  if (file) return lib.readJSON(file);
  console.log('downloading Natural Earth 1:50m countries…');
  const res = await fetch(SOURCE_URL);
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
  return (await res.json()) as FeatureCollection<Geometry, SourceProps>;
}

// Natural Earth uses -99 for a few ISO codes (France, Norway, Kosovo…): the *_EH fields fix that.
function isoCode(props: SourceProps): string | null {
  for (const c of [props.ISO_A2_EH, props.ISO_A2, props.POSTAL]) {
    if (c && c !== '-99' && /^[A-Z]{2}$/.test(c)) return c;
  }
  return null;
}

async function main(): Promise<void> {
  const source = await loadSource();
  const ours = new Set(lib.readJSON<{ countries: lib.CountryEntry[] }>(lib.COUNTRIES_FILE).countries.map((c) => c.code));

  // Antarctica is not a country, and it would waste a lot of map height.
  const features: Feature<Geometry, Props>[] = source.features
    .filter((f) => isoCode(f.properties) !== 'AQ')
    .map((f) => ({ ...f, properties: { code: isoCode(f.properties), lon: f.properties.LABEL_X, lat: f.properties.LABEL_Y, home: f.properties.HOMEPART } }));

  // Shared borders are simplified consistently through a topology. topology() is not generic in
  // its typings: the cast names the one object it was given.
  const collection: FeatureCollection<Geometry, Props> = { type: 'FeatureCollection', features };
  let topo = topology({ world: collection }, 1e5) as Topology<{ world: GeometryCollection<Props> }>;
  topo = presimplify(topo);
  topo = simplify(topo, quantile(topo, SIMPLIFY_QUANTILE));
  const world = feature(topo, topo.objects.world);

  const projection = geoNaturalEarth1().fitWidth(WIDTH, world);
  const pathGen = geoPath(projection).digits(1);
  const [[, y0], [, y1]] = pathGen.bounds(world);
  const height = Math.ceil(y1 - y0) + 2;
  const [tx, ty] = projection.translate();
  projection.translate([tx, ty - y0 + 1]);

  const byCode = new Map<string, Entry>();
  const land: string[] = [];
  for (const f of world.features) {
    const { code, lon, lat, home } = f.properties;
    const d = pathGen(f);
    if (!d) continue;
    if (!code || !ours.has(code)) { land.push(d); continue; }
    const entry = byCode.get(code) ?? { code, parts: [], area: 0, label: null };
    entry.parts.push(d);
    entry.area += pathGen.area(f);
    // Label point of the home part (mainland Australia, not its island territories).
    if (!entry.label || home === 1) entry.label = [lon, lat];
    byCode.set(code, entry);
  }

  const countries = [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code)).map((c) => {
    const label = c.label ?? [0, 0];
    const [x, y] = projection(label) ?? [0, 0];
    return { code: c.code, d: c.parts.join(''), x: round1(x), y: round1(y), lon: round2(label[0]), lat: round2(label[1]), tiny: c.area < TINY_AREA };
  });

  const missing = [...ours].filter((c) => !byCode.has(c));
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ width: WIDTH, height, countries, land }));

  const kb = Math.round(fs.statSync(OUT).size / 1024);
  console.log(`✓ ${path.relative(process.cwd(), OUT)}: ${countries.length} countries (${countries.filter((c) => c.tiny).length} tiny), ${land.length} other territories, ${kb} KB`);
  if (missing.length) console.log(`⚠ not on the map (map mode will skip them): ${missing.join(', ')}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
