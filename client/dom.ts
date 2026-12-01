// DOM helpers: escaping, lookup, toasts and the screen "mount" used by every screen.
import { S, app } from './state.ts';
import { backRow, setBack } from './ui/back.ts';

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// Every value written into HTML goes through esc: names and answers come from other players.
export const esc = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);

// An element of the current screen; a missing one is a bug in that screen, so it throws.
export function $<T extends HTMLElement = HTMLElement>(selector: string): T {
  const found = app.querySelector<T>(selector);
  if (!found) throw new Error(`missing ${selector}`);
  return found;
}

export const $maybe = <T extends HTMLElement = HTMLElement>(selector: string): T | null =>
  app.querySelector<T>(selector);

// An element a component just built inside `root`; missing, it is a bug in that component.
export function within<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`missing ${selector}`);
  return found;
}

let toastTimer: number | undefined;

export function toast(text: string): void {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = text;
  el.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { el.hidden = true; }, 2800);
}

// How the screen uses the shared content column (styles/base.css): a narrower block for one
// task at a time, the whole column, or the map's full height.
export type Layout = 'narrow' | 'wide' | 'map' | 'home';

interface MountOptions {
  back?: () => void; // a secondary page: it starts with the shared back row
}

// Builds a screen once per key; later state updates only patch it (keeps focus + keyboard).
// Returns true when the screen was (re)built, so callers bind their events only then.
export function mount(key: string, html: string, layout: Layout = 'narrow', { back }: MountOptions = {}): boolean {
  if (S.view === key) return false;
  S.view = key;
  document.body.dataset.layout = layout;
  if (layout !== 'map') S.map = null;
  setBack(back ?? null);
  app.innerHTML = html;
  if (back) app.prepend(backRow(back));
  window.scrollTo(0, 0);
  return true;
}
