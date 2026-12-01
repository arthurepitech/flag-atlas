// Pages with their own address (#about, #stats). They are opened with a history entry, so the
// browser's back button and the app's back button do the same thing.
import { S } from './state.ts';
import { render } from './render.ts';

export type Page = 'about' | 'stats';

interface NavState { inApp?: boolean }

// Shows the page the address names (also after the browser's back and forward buttons).
export function followAddress(): void {
  S.showAbout = location.hash === '#about';
  S.showStats = location.hash === '#stats';
  S.view = null;
  render();
}

export function openPage(page: Page): void {
  if (location.hash === `#${page}`) return;
  history.pushState({ inApp: true } satisfies NavState, '', `#${page}`);
  followAddress();
}

// Back where the player came from. A page opened from a link has no such place: back home.
export function goBack(): void {
  if ((history.state as NavState | null)?.inApp) {
    history.back();
    return;
  }
  history.replaceState(null, '', location.pathname + location.search);
  followAddress();
}
