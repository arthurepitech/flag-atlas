// Which seat this browser holds: this tab's session, and the last game (for the game link).
import { S, type Session } from './state.ts';
import { store, KEYS } from './storage.ts';

export function saveSession(msg: Session): void {
  S.session = { code: msg.code, token: msg.token, playerId: msg.playerId };
  S.softSession = false;
  // This tab's session (survives refresh) and the browser's last game (survives closing the tab).
  store.set('sessionStorage', KEYS.session, S.session);
  store.set('localStorage', KEYS.lastGame, S.session);
  history.replaceState(null, '', `/?room=${msg.code}`);
}

function clearSession(): void {
  S.session = null;
  S.room = null;
  store.del('sessionStorage', KEYS.session);
}

// Clean slate: no game in this tab or in the browser's memory, plain home URL.
export function forgetGame(): void {
  clearSession();
  store.del('localStorage', KEYS.lastGame);
  history.replaceState(null, '', '/');
}

// On page load: this tab's seat, or, when opening the game link after closing the tab, the
// browser's last seat for that game (claimed "softly", see the server's resume()).
export function restoreSession(): void {
  S.session = store.get<Session>('sessionStorage', KEYS.session);
  const invited = new URLSearchParams(location.search).get('room');
  if (S.session && invited && invited.toUpperCase() !== S.session.code) clearSession();
  if (!S.session && invited) {
    const last = store.get<Session>('localStorage', KEYS.lastGame);
    if (last?.code === invited.toUpperCase()) {
      S.session = last;
      S.softSession = true;
    }
  }
}
