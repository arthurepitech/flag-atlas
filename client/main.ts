// Flag Atlas client: entry point.
//
//   state.ts      shared client state            storage.ts   localStorage and sessionStorage
//   i18n.ts       interface texts                dom.ts       escaping, toasts, screen mounting
//   net.ts        WebSocket and reconnection     messages.ts  server messages to state to render
//   router.ts     picks the screen               render.ts    redraw requests, sent to the router
//   session.ts    which seat this browser holds  actions.ts   leave, stop, answer
//   effects.ts    vibration, sounds, confetti    screens/     one file per screen
//   features/     history, stats, mini-maps      map/         interactive world map
//   ai/           the AI opponent driven by this browser
//   ui/           form components (radio groups, select, combobox, switch, tabs, back button)
//   nav.ts        pages with their own address (#about, #stats)
import './styles/tokens.css';
import './styles/base.css';
import './styles/ui.css';
import './styles/home.css';
import './styles/lobby.css';
import './styles/game.css';
import './styles/map.css';
import './styles/results.css';
import './styles/about.css';
import { S, app } from './state.ts';
import { esc, toast } from './dom.ts';
import { migrateStorage } from './storage.ts';
import { loadLanguages, setLanguage, pickDefaultLanguage } from './i18n.ts';
import { connect, onServerMessage, watchConnection } from './net.ts';
import { handleMessage } from './messages.ts';
import { restoreSession } from './session.ts';
import { route } from './router.ts';
import { setRenderer } from './render.ts';
import { enableShortcuts } from './features/keyboard.ts';
import { enableBack } from './ui/back.ts';
import { followAddress, openPage } from './nav.ts';

// Surface unexpected errors on screen (phones have no developer console).
window.addEventListener('error', (e) => toast(`⚠ ${e.message}`));
window.addEventListener('unhandledrejection', (e) => toast(`⚠ ${String((e.reason as Error | undefined)?.message ?? e.reason)}`));

async function boot(): Promise<void> {
  migrateStorage();
  setRenderer(route);
  onServerMessage(handleMessage);
  await loadLanguages();
  await setLanguage(pickDefaultLanguage());
  restoreSession();
  enableBack();
  // The "How it's built" page and the stats have their own address: they can be linked, and
  // the browser's back button works.
  window.addEventListener('popstate', followAddress);
  document.getElementById('aboutNav')?.addEventListener('click', (e) => {
    e.preventDefault();
    openPage('about');
  });
  followAddress();
  watchConnection();
  enableShortcuts();
  connect();
}

boot().catch(() => {
  // Without a language bundle (the server could not be reached), English is all there is.
  app.innerHTML = `<p class="center muted">${esc(S.bundle.ui['error.reload'] ?? 'Error: reload the page.')}</p>`;
});
