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
import './styles/tokens.css';
import './styles/base.css';
import './styles/home.css';
import './styles/lobby.css';
import './styles/game.css';
import './styles/map.css';
import './styles/results.css';
import './styles/about.css';
import { S, app } from './state.ts';
import { toast } from './dom.ts';
import { migrateStorage } from './storage.ts';
import { loadLanguages, setLanguage, pickDefaultLanguage } from './i18n.ts';
import { connect, onServerMessage, watchConnection } from './net.ts';
import { handleMessage } from './messages.ts';
import { restoreSession } from './session.ts';
import { route } from './router.ts';
import { render, setRenderer } from './render.ts';
import { enableShortcuts } from './features/keyboard.ts';

// Surface unexpected errors on screen (phones have no developer console).
window.addEventListener('error', (e) => toast(`⚠ ${e.message}`));
window.addEventListener('unhandledrejection', (e) => toast(`⚠ ${String((e.reason as Error | undefined)?.message ?? e.reason)}`));

// The "How it's built" page has its own address, so it can be linked and the back button works.
function followHash(): void {
  S.showAbout = location.hash === '#about';
  S.view = null;
  render();
}

async function boot(): Promise<void> {
  migrateStorage();
  setRenderer(route);
  onServerMessage(handleMessage);
  await loadLanguages();
  await setLanguage(pickDefaultLanguage());
  restoreSession();
  S.showAbout = location.hash === '#about';
  render();
  window.addEventListener('popstate', followHash);
  watchConnection();
  enableShortcuts();
  connect();
}

boot().catch(() => {
  app.innerHTML = '<p class="center muted">Error: reload the page.</p>';
});
