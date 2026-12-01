// DOM helpers: escaping, lookup, toasts and the screen "mount" used by every screen.
import { S, app } from './state.ts';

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

let toastTimer: number | undefined;

export function toast(text: string): void {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = text;
  el.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { el.hidden = true; }, 2800);
}

export type Layout = 'narrow' | 'wide' | 'map' | 'home';

// Builds a screen once per key; later state updates only patch it (keeps focus + keyboard).
// Returns true when the screen was (re)built, so callers bind their events only then.
export function mount(key: string, html: string, layout: Layout = 'narrow'): boolean {
  if (S.view === key) return false;
  S.view = key;
  app.dataset.layout = layout;
  if (layout !== 'map') S.map = null;
  app.innerHTML = html;
  window.scrollTo(0, 0);
  return true;
}
