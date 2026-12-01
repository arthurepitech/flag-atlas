// Interactive blank world map for the "map" game mode.
//
//   const map = new WorldMap(container, { names, hints, onSelect })
//   map.reset()                 new round: clear marks, back to the whole world
//   map.reveal(target, pick)    show the right country (green) and the wrong pick (red)
//   map.setLocked(bool)         ignore clicks (answer sent / time is up)
//
// Mouse: wheel = zoom, drag = pan, hover = highlight + magnifier (+ name if hints), click = select.
// Touch: drag = pan, pinch = zoom, tap = select, long-press = magnifier above the finger,
// release = select the country under the finger.
import type { CountryCode, WorldMapData } from '../../shared/protocol.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';
const LOUPE_SIZE = 150;       // px
const LOUPE_ZOOM = 4;         // magnification relative to the current view
const MARKER_PX = 3.5;        // on-screen radius of tiny-country markers
const LONG_PRESS_MS = 320;
const DRAG_THRESHOLD = 6;     // px before a press becomes a pan
const MAX_ZOOM = 40;
const LOUPE_MIN_SPAN = 9;     // map units: micro-states keep their neighbours in view

interface Box { x: number; y: number; width: number; height: number }
interface View { x: number; y: number; w: number; h: number }
interface PointerState { x: number; y: number; sx: number; sy: number }
interface Pinch { dist: number; cx: number; cy: number }

export interface WorldMapOptions {
  names?: Record<CountryCode, string>;
  hints?: boolean;
  labels?: { zoomIn?: string; zoomOut?: string; reset?: string };
  onSelect?: (code: CountryCode) => void;
}

let dataPromise: Promise<WorldMapData> | null = null;
const loadData = (): Promise<WorldMapData> => (dataPromise ??= fetch('/map/world.json').then((r) => {
  if (!r.ok) throw new Error(`map ${r.status}`);
  return r.json() as Promise<WorldMapData>;
}));

function svgNode<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

const attrEscape = (s: string): string => s.replace(/"/g, '&quot;');

export class WorldMap {
  static load = loadData;

  readonly ready: Promise<void>;
  revealedAt = 0;
  private readonly container: HTMLElement;
  private readonly names: Record<CountryCode, string>;
  private readonly hints: boolean;
  private readonly labels: NonNullable<WorldMapOptions['labels']>;
  private readonly onSelect: (code: CountryCode) => void;
  private locked = false;
  private selected: CountryCode | null = null;
  private hovered: CountryCode | null = null;
  private readonly pointers = new Map<number, PointerState>();
  private data: WorldMapData | null = null;
  private full: View = { x: 0, y: 0, w: 1, h: 1 };
  private view: View = { x: 0, y: 0, w: 1, h: 1 };
  private readonly byCode = new Map<CountryCode, Element[]>();
  private readonly pathByCode = new Map<CountryCode, SVGGraphicsElement>();
  private readonly bboxCache = new Map<CountryCode, Box | null>();
  private wrap: HTMLDivElement | null = null;
  private svg: SVGSVGElement | null = null;
  private loupe: HTMLDivElement | null = null;
  private loupeSvg: SVGSVGElement | null = null;
  private loupeMarkers: Element | null = null;
  private loupeCursor: SVGCircleElement | null = null;
  private tip: HTMLDivElement | null = null;
  private markers: SVGGElement | null = null;
  private pressTimer: number | undefined;
  private dragging = false;
  private magnify = false;
  private pinch: Pinch | null = null;

  constructor(container: HTMLElement, { names = {}, hints = true, labels = {}, onSelect = () => {} }: WorldMapOptions = {}) {
    this.container = container;
    this.labels = labels;
    this.names = names;
    this.hints = hints;
    this.onSelect = onSelect;
    this.ready = loadData().then((data) => this.build(data));
  }

  // ---- building --------------------------------------------------------------------

  private build(data: WorldMapData): void {
    this.data = data;
    this.full = { x: 0, y: 0, w: data.width, h: data.height };
    this.view = { ...this.full };

    const wrap = document.createElement('div');
    wrap.className = 'map-wrap';
    const svg = svgNode('svg', { class: 'map', viewBox: '0 0 1 1', preserveAspectRatio: 'xMidYMid meet', role: 'img' });
    const layer = svgNode('g', { id: 'map-layer' });
    layer.append(svgNode('rect', { class: 'ocean', x: -5000, y: -5000, width: 12000, height: 12000 }));
    const land = svgNode('g', { class: 'land' });
    for (const d of data.land) land.append(svgNode('path', { d }));
    const countries = svgNode('g', { class: 'countries' });
    const markers = svgNode('g', { class: 'markers' });
    for (const c of data.countries) {
      const path = svgNode('path', { d: c.d, 'data-code': c.code });
      countries.append(path);
      this.pathByCode.set(c.code, path);
      const nodes: Element[] = [path];
      if (c.tiny) {
        // A visible dot plus a larger invisible hit area, kept at constant screen size.
        const hit = svgNode('circle', { cx: c.x, cy: c.y, class: 'hit', 'data-code': c.code });
        const dot = svgNode('circle', { cx: c.x, cy: c.y, class: 'dot', 'data-code': c.code });
        markers.append(hit, dot);
        nodes.push(dot);
      }
      this.byCode.set(c.code, nodes);
    }
    layer.append(land, countries, markers);
    svg.append(layer);

    // The magnifier has its own copy of the map; highlight classes go to both through byCode.
    const loupe = document.createElement('div');
    loupe.className = 'loupe';
    loupe.hidden = true;
    const loupeSvg = svgNode('svg', { class: 'map loupe-map', preserveAspectRatio: 'xMidYMid meet' });
    const loupeLayer = layer.cloneNode(true) as SVGGElement;
    loupeLayer.removeAttribute('id');
    const cursor = svgNode('circle', { class: 'loupe-cursor' });
    loupeSvg.append(loupeLayer, cursor);
    loupe.append(loupeSvg);
    for (const n of loupeLayer.querySelectorAll('[data-code]')) {
      const code = n.getAttribute('data-code');
      if (code && !n.classList.contains('hit')) this.byCode.get(code)?.push(n);
    }

    const tip = document.createElement('div');
    tip.className = 'map-tip';
    tip.hidden = true;

    const zoom = document.createElement('div');
    zoom.className = 'map-zoom';
    const label = (key: 'zoomIn' | 'zoomOut' | 'reset', fallback: string): string => attrEscape(this.labels[key] ?? fallback);
    zoom.innerHTML = `<button type="button" data-z="in" aria-label="${label('zoomIn', 'Zoom in')}" title="${label('zoomIn', 'Zoom in')} (+)">+</button>`
      + `<button type="button" data-z="out" aria-label="${label('zoomOut', 'Zoom out')}" title="${label('zoomOut', 'Zoom out')} (-)">−</button>`
      + `<button type="button" data-z="reset" aria-label="${label('reset', 'Whole world')}" title="${label('reset', 'Whole world')} (0)">⟲</button>`;

    wrap.append(svg, loupe, tip, zoom);
    this.container.replaceChildren(wrap);
    Object.assign(this, { wrap, svg, loupe, loupeSvg, tip, markers, loupeCursor: cursor, loupeMarkers: loupeLayer.querySelector('.markers') });
    this.bindEvents(svg, wrap, zoom);
    this.applyView();
  }

  // ---- view (pan and zoom through the viewBox) ---------------------------------------

  private applyView(): void {
    if (!this.svg || !this.markers) return;
    const v = this.view;
    v.w = Math.min(this.full.w, Math.max(this.full.w / MAX_ZOOM, v.w));
    v.h = v.w * (this.full.h / this.full.w);
    v.x = Math.min(this.full.w - v.w / 2, Math.max(-v.w / 2, v.x));
    v.y = Math.min(this.full.h - v.h / 2, Math.max(-v.h / 2, v.y));
    this.svg.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`);
    // Markers keep the same size on screen whatever the zoom.
    const r = MARKER_PX * this.unitsPerPx();
    for (const c of this.markers.querySelectorAll('.dot')) c.setAttribute('r', String(r));
    for (const c of this.markers.querySelectorAll('.hit')) c.setAttribute('r', String(r * 2.6));
  }

  private unitsPerPx(): number {
    const rect = this.svg?.getBoundingClientRect();
    return rect?.width ? Math.max(this.view.w / rect.width, this.view.h / rect.height) : 1;
  }

  private toMap(clientX: number, clientY: number): { x: number; y: number } {
    const matrix = this.svg?.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const pt = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return { x: pt.x, y: pt.y };
  }

  private zoomAt(factor: number, clientX: number, clientY: number): void {
    const before = this.toMap(clientX, clientY);
    this.view.w /= factor;
    this.applyView();
    const after = this.toMap(clientX, clientY);
    this.view.x += before.x - after.x;
    this.view.y += before.y - after.y;
    this.applyView();
  }

  // Zoom buttons and keyboard shortcuts: around the centre of the map.
  private zoomCentered(factor: number): void {
    if (!this.svg) return;
    const r = this.svg.getBoundingClientRect();
    this.zoomAt(factor, r.left + r.width / 2, r.top + r.height / 2);
  }

  zoomIn(): void { this.zoomCentered(1.8); }

  zoomOut(): void { this.zoomCentered(1 / 1.8); }

  resetView(): void {
    if (!this.svg) return;
    this.view = { ...this.full };
    this.applyView();
  }

  private panBy(dxPx: number, dyPx: number): void {
    const u = this.unitsPerPx();
    this.view.x -= dxPx * u;
    this.view.y -= dyPx * u;
    this.applyView();
  }

  // ---- hit testing, hover, magnifier ---------------------------------------------------

  // What is under the pointer, by priority: a tiny country's visible dot, then a real country
  // shape, then the enlarged hit area around a dot (islands in open sea). Without this order,
  // a dot's hit area would steal clicks from its bigger neighbours.
  private codeAt(clientX: number, clientY: number): CountryCode | null {
    let path: CountryCode | null = null;
    let hit: CountryCode | null = null;
    for (const node of document.elementsFromPoint(clientX, clientY)) {
      const code = node.getAttribute('data-code');
      if (!code) continue;
      if (node.classList.contains('dot')) return code;
      if (node.classList.contains('hit')) hit ??= code;
      else path ??= code;
    }
    return path ?? hit;
  }

  // Bounding box of a country's main shape. Countries with far away territories (France,
  // the Netherlands...) use the area around their label point instead.
  private countryBox(code: CountryCode): Box | null {
    const cached = this.bboxCache.get(code);
    if (cached !== undefined) return cached;
    const b = this.pathByCode.get(code)?.getBBox();
    const c = this.data?.countries.find((x) => x.code === code);
    let box: Box | null = b ? { x: b.x, y: b.y, width: b.width, height: b.height } : null;
    if (box && c && Math.max(box.width, box.height) > this.full.w / 6) {
      const half = Math.min(60, Math.max(box.width, box.height) / 4);
      box = { x: c.x - half, y: c.y - half, width: half * 2, height: half * 2 };
    }
    this.bboxCache.set(code, box);
    return box;
  }

  private setHover(code: CountryCode | null): void {
    if (code === this.hovered) return;
    if (this.hovered) this.mark(this.hovered, 'hover', false);
    this.hovered = code;
    if (code) this.mark(code, 'hover', true);
  }

  private mark(code: CountryCode, cls: string, on: boolean): void {
    for (const n of this.byCode.get(code) ?? []) n.classList.toggle(cls, on);
  }

  // Shows the magnifier (and the name when hints are on) for the point under the pointer.
  // Touch puts them above the finger so it doesn't hide them.
  private inspect(clientX: number, clientY: number, touch: boolean): void {
    const { wrap, loupe, loupeSvg, loupeCursor, loupeMarkers, tip } = this;
    if (!wrap || !loupe || !loupeSvg || !loupeCursor || !loupeMarkers || !tip) return;
    const code = this.codeAt(clientX, clientY);
    this.setHover(code);
    const rect = wrap.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;

    // Over a country: frame the whole country. Over the sea: plain magnification to find islands.
    const m = this.toMap(clientX, clientY);
    let cx = m.x;
    let cy = m.y;
    let span = (LOUPE_SIZE * this.unitsPerPx()) / LOUPE_ZOOM;
    const box = code ? this.countryBox(code) : null;
    if (box) {
      span = Math.max(LOUPE_MIN_SPAN, Math.max(box.width, box.height) * 2.2);
      cx = box.x + box.width / 2;
      cy = box.y + box.height / 2;
      // Keep the pointer inside the loupe (huge countries: follow the pointer instead).
      if (Math.abs(m.x - cx) > span * 0.45 || Math.abs(m.y - cy) > span * 0.45) {
        cx = m.x;
        cy = m.y;
      }
    }
    loupeSvg.setAttribute('viewBox', `${cx - span / 2} ${cy - span / 2} ${span} ${span}`);
    const unitsPerLoupePx = span / LOUPE_SIZE;
    loupeCursor.setAttribute('cx', String(m.x));
    loupeCursor.setAttribute('cy', String(m.y));
    loupeCursor.setAttribute('r', String(4 * unitsPerLoupePx));
    for (const c of loupeMarkers.querySelectorAll('.dot')) c.setAttribute('r', String(MARKER_PX * unitsPerLoupePx));
    const offset = touch ? { x: -LOUPE_SIZE / 2, y: -LOUPE_SIZE - 40 } : { x: 24, y: -LOUPE_SIZE - 12 };
    let lx = px + offset.x;
    let ly = py + offset.y;
    if (ly < 4) ly = touch ? py + 50 : py + 24; // no room above: go below
    lx = Math.max(4, Math.min(rect.width - LOUPE_SIZE - 4, lx));
    loupe.style.transform = `translate(${lx}px, ${ly}px)`;
    loupe.hidden = false;

    const name = code && this.hints ? this.names[code] ?? '' : '';
    tip.hidden = !name;
    if (name) {
      tip.textContent = name;
      tip.style.transform = `translate(${lx}px, ${ly + LOUPE_SIZE + 6}px)`;
    }
  }

  private hideInspect(): void {
    if (this.loupe) this.loupe.hidden = true;
    if (this.tip) this.tip.hidden = true;
    this.setHover(null);
  }

  private select(code: CountryCode | null): void {
    if (this.locked || !code) return;
    if (this.selected) this.mark(this.selected, 'sel', false);
    this.selected = code;
    this.mark(code, 'sel', true);
    this.onSelect(code);
  }

  // ---- events --------------------------------------------------------------------------

  private bindEvents(svg: SVGSVGElement, wrap: HTMLDivElement, zoomBar: HTMLElement): void {
    zoomBar.addEventListener('click', (e) => {
      const z = (e.target as HTMLElement).closest('button')?.dataset.z;
      if (z === 'in') this.zoomIn();
      if (z === 'out') this.zoomOut();
      if (z === 'reset') this.resetView();
    });

    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
      this.inspect(e.clientX, e.clientY, false);
    }, { passive: false });

    svg.addEventListener('pointerdown', (e) => {
      // Capture can fail (unknown pointer id on some browsers): never lose the tap because of it.
      try { svg.setPointerCapture(e.pointerId); } catch { /* keep going without capture */ }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
      if (this.pointers.size === 2) {
        // Pinch: cancel tap and magnifier.
        window.clearTimeout(this.pressTimer);
        this.magnify = false;
        this.dragging = true;
        this.hideInspect();
        this.pinch = this.pinchState();
        return;
      }
      this.dragging = false;
      this.magnify = false;
      if (e.pointerType !== 'mouse') {
        window.clearTimeout(this.pressTimer);
        this.pressTimer = window.setTimeout(() => {
          const first = this.pointers.values().next().value;
          if (!this.dragging && this.pointers.size === 1 && first) {
            this.magnify = true;
            this.inspect(first.x, first.y, true);
          }
        }, LONG_PRESS_MS);
      }
    });

    svg.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) {
        if (e.pointerType === 'mouse') this.inspect(e.clientX, e.clientY, false);
        return;
      }
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;

      if (this.pointers.size === 2 && this.pinch) {
        const now = this.pinchState();
        this.zoomAt(now.dist / this.pinch.dist, now.cx, now.cy);
        this.panBy(now.cx - this.pinch.cx, now.cy - this.pinch.cy);
        this.pinch = now;
        return;
      }
      if (this.magnify) {
        this.inspect(e.clientX, e.clientY, true);
        return;
      }
      if (!this.dragging && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > DRAG_THRESHOLD) {
        this.dragging = true;
        window.clearTimeout(this.pressTimer);
        wrap.classList.add('panning');
      }
      if (this.dragging) this.panBy(dx, dy);
      if (e.pointerType === 'mouse') this.inspect(e.clientX, e.clientY, false);
    });

    const end = (e: PointerEvent): void => {
      const p = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      window.clearTimeout(this.pressTimer);
      if (this.pointers.size < 2) this.pinch = null;
      if (p && e.type === 'pointerup' && this.pointers.size === 0 && !this.dragging) {
        this.select(this.codeAt(e.clientX, e.clientY));
      }
      if (this.pointers.size) return;
      this.dragging = false;
      this.magnify = false;
      wrap.classList.remove('panning');
      if (e.pointerType !== 'mouse') this.hideInspect();
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse' && !this.pointers.size) this.hideInspect();
    });
  }

  private pinchState(): Pinch {
    const [a, b] = [...this.pointers.values()];
    if (!a || !b) return { dist: 1, cx: 0, cy: 0 };
    return { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
  }

  // ---- round lifecycle -----------------------------------------------------------------

  reset(): void {
    if (!this.data) return;
    for (const nodes of this.byCode.values()) {
      for (const n of nodes) n.classList.remove('sel', 'right', 'wrong', 'hover');
    }
    this.selected = null;
    this.hovered = null;
    this.revealedAt = 0;
    this.setLocked(false);
    this.view = { ...this.full };
    this.applyView();
    this.hideInspect();
  }

  // Hides the current selection (the opponent may see this screen) once the answer is sent.
  clearSelection(): void {
    if (this.selected) this.mark(this.selected, 'sel', false);
    this.selected = null;
  }

  setLocked(locked: boolean): void {
    this.locked = locked;
    this.wrap?.classList.toggle('locked', locked);
  }

  reveal(target: CountryCode, pick?: CountryCode): void {
    if (!this.data) return;
    this.revealedAt = Date.now();
    if (pick && pick !== target) this.mark(pick, 'wrong', true);
    this.mark(target, 'right', true);
  }
}
