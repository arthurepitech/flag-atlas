// Results mini-maps (map mode): the right country, each player's wrong click in their colour,
// and a dashed line between them. The base world map is defined once in the page; every
// mini-map <use>s it and only draws its own highlights (hundreds of full maps would be too heavy).
import type { CountryCode, MapCountry, WorldMapData } from '../../shared/protocol.ts';
import { WorldMap } from '../map/world-map.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

interface Pick { code: CountryCode; i: number }

function ensureBase(data: WorldMapData): void {
  if (document.getElementById('mini-base')) return;
  const nonScaling = 'vector-effect="non-scaling-stroke"';
  const land = data.land.map((d) => `<path d="${d}" ${nonScaling}/>`).join('');
  const countries = data.countries.map((c) => `<path d="${c.d}" ${nonScaling}/>`).join('');
  const holder = document.createElement('div');
  holder.innerHTML = `<svg class="mini-defs" aria-hidden="true" width="0" height="0"><defs>
    <g id="mini-base" style="stroke:var(--map-border);stroke-width:.6px">
      <g style="fill:var(--map-land)">${land}</g><g style="fill:var(--map-country)">${countries}</g>
    </g></defs></svg>`;
  if (holder.firstElementChild) document.body.append(holder.firstElementChild);
}

function svgEl(tag: string, attrs: Record<string, string | number>): SVGElement {
  const node = document.createElementNS(SVG_NS, tag) as SVGElement;
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

// Fills every `.mini[data-code][data-picks]` inside `root`.
export function drawMiniMaps(root: HTMLElement): void {
  WorldMap.load().then((data) => {
    ensureBase(data);
    const byCode = new Map(data.countries.map((c) => [c.code, c]));
    for (const el of root.querySelectorAll<HTMLElement>('.mini[data-code]')) drawMini(el, byCode, data.width);
  }).catch(() => { /* the results stay readable without the maps */ });
}

function drawMini(el: HTMLElement, byCode: Map<CountryCode, MapCountry>, worldWidth: number): void {
  const target = byCode.get(el.dataset.code ?? '');
  if (!target) return;
  let picks: Pick[] = [];
  try { picks = JSON.parse(el.dataset.picks ?? '[]') as Pick[]; } catch { /* ignore */ }

  const svg = svgEl('svg', { preserveAspectRatio: 'xMidYMid meet', role: 'img' }) as SVGSVGElement;
  svg.append(svgEl('use', { href: '#mini-base' }));
  const wrong = picks.filter((p) => p.code !== target.code && byCode.has(p.code));
  for (const p of wrong) svg.append(svgEl('path', { d: byCode.get(p.code)?.d ?? '', class: `mini-pick p${p.i % 8}` }));
  const targetPath = svgEl('path', { d: target.d, class: 'mini-target' }) as SVGPathElement;
  svg.append(targetPath);
  el.replaceChildren(svg);

  // Frame: the right country plus every wrong click, with some margin, 16:9.
  const b = targetPath.getBBox();
  const huge = Math.max(b.width, b.height) > worldWidth / 6; // e.g. France with overseas territories
  let [x0, y0, x1, y1] = huge
    ? [target.x - 40, target.y - 40, target.x + 40, target.y + 40]
    : [b.x, b.y, b.x + b.width, b.y + b.height];
  for (const p of wrong) {
    const c = byCode.get(p.code);
    if (!c) continue;
    x0 = Math.min(x0, c.x); y0 = Math.min(y0, c.y); x1 = Math.max(x1, c.x); y1 = Math.max(y1, c.y);
  }
  let w = Math.max(x1 - x0, 24);
  let h = Math.max(y1 - y0, 24 * 9 / 16);
  const pad = Math.max(w, h) * 0.35;
  w += pad * 2;
  h += pad * 2;
  if (w / h > 16 / 9) h = w * 9 / 16; else w = h * 16 / 9;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  svg.setAttribute('viewBox', `${cx - w / 2} ${cy - h / 2} ${w} ${h}`);

  // Dots keep tiny countries visible; dashed lines go from each wrong click to the answer.
  const r = w * 0.012;
  for (const p of wrong) {
    const c = byCode.get(p.code);
    if (!c) continue;
    svg.append(svgEl('line', { x1: c.x, y1: c.y, x2: target.x, y2: target.y, class: `mini-line p${p.i % 8}` }));
    svg.append(svgEl('circle', { cx: c.x, cy: c.y, r, class: `mini-dot p${p.i % 8}` }));
  }
  svg.append(svgEl('circle', { cx: target.x, cy: target.y, r, class: 'mini-dot right' }));
}
