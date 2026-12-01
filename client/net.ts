// WebSocket connection: connect, send, and stay connected on flaky mobile networks.
import type { ClientMessage, ServerMessage } from '../shared/protocol.ts';
import { S } from './state.ts';
import { t } from './i18n.ts';
import { toast } from './dom.ts';

const SILENCE_LIMIT_MS = 12_000; // the server sends a heartbeat every 5 s
// Home actions are queued until the socket opens; in-game actions only make sense live.
const QUEUEABLE = new Set<ClientMessage['t']>(['create', 'join', 'leave']);

let retry = 0;
let reconnectTimer: number | undefined;
let onMessage: (msg: ServerMessage) => void | Promise<void> = () => {};

// main.ts plugs in the message handler: net.ts stays below the screens the handler updates.
export function onServerMessage(handler: (msg: ServerMessage) => void | Promise<void>): void {
  onMessage = handler;
}

const banner = (): HTMLElement | null => document.getElementById('conn');

// Banner shown when the server can't be reached, or when the game was opened elsewhere.
export function setConnBanner(): void {
  const el = banner();
  if (!el) return;
  el.classList.toggle('is-action', S.replaced);
  if (S.replaced) {
    el.hidden = false;
    el.textContent = t('replaced');
    return;
  }
  el.hidden = S.connected || !S.connectFailed;
  el.textContent = `${t('offlineServer')} · ${t('reconnecting')}`;
}

export function connect(): void {
  window.clearTimeout(reconnectTimer);
  if (S.ws && S.ws.readyState <= WebSocket.OPEN) return; // already open or opening
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  S.ws = ws;
  S.lastMessageAt = Date.now();
  ws.onopen = () => {
    S.connected = true;
    S.connectFailed = false;
    retry = 0;
    setConnBanner();
    if (S.session) {
      ws.send(JSON.stringify({ t: 'resume', code: S.session.code, token: S.session.token, soft: S.softSession }));
    }
    // Actions clicked while connecting are sent now instead of being lost.
    for (const msg of S.outbox.splice(0)) ws.send(JSON.stringify(msg));
    // A home page open while the connection was down asks for the public games again.
    if (S.watchingPublic) ws.send(JSON.stringify({ t: 'watchPublic' }));
  };
  ws.onmessage = (e: MessageEvent<string>) => {
    S.lastMessageAt = Date.now();
    let msg: ServerMessage;
    try { msg = JSON.parse(e.data) as ServerMessage; } catch { return; }
    if (msg.t !== 'hb') void onMessage(msg);
  };
  ws.onclose = (e) => {
    if (S.ws !== ws) return; // a replaced (dead) socket closing late
    S.connected = false;
    if (e.code === 4000) {
      // The same player opened the game elsewhere: don't fight over the seat.
      S.ws = null;
      S.replaced = true;
      setConnBanner();
      return;
    }
    S.connectFailed = true;
    setConnBanner();
    reconnectTimer = window.setTimeout(connect, Math.min(5000, 500 * 2 ** retry++));
  };
}

// Returns true when the message went out on an open socket. `quiet`: no "connecting" toast,
// for what the app sends by itself.
export function send(msg: ClientMessage, { quiet = false } = {}): boolean {
  if (S.ws && S.ws.readyState === WebSocket.OPEN) {
    S.ws.send(JSON.stringify(msg));
    return true;
  }
  if (QUEUEABLE.has(msg.t)) {
    S.outbox = (S.outbox as ClientMessage[]).filter((m) => m.t !== msg.t);
    S.outbox.push(msg);
  }
  if (!quiet) toast(t('connecting'));
  return false;
}

// The home page lists the public games while it is open, kept up to date by the server.
export function watchPublicGames(on: boolean): void {
  if (S.watchingPublic === on) return;
  S.watchingPublic = on;
  if (!on) S.publicGames = null;
  send({ t: on ? 'watchPublic' : 'unwatchPublic' }, { quiet: true });
}

// Replace a connection that went silent or is stuck "connecting": the new one resumes the game.
function reconnectIfDead(): void {
  if (S.replaced) return;
  const ws = S.ws;
  if (!ws) { retry = 0; connect(); return; } // e.g. back after pagehide without bfcache restore
  const silent = ws.readyState <= WebSocket.OPEN && Date.now() - S.lastMessageAt > SILENCE_LIMIT_MS;
  if (ws.readyState <= WebSocket.OPEN && !silent) return;
  if (silent) {
    S.ws = null;
    try { ws.close(); } catch { /* already dead */ }
    S.connected = false;
    S.connectFailed = true;
    setConnBanner();
  }
  retry = 0;
  connect();
}

export function watchConnection(): void {
  window.setInterval(reconnectIfDead, 3000);
  // Phones suspend background tabs and lose the network: check as soon as it comes back.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reconnectIfDead(); });
  window.addEventListener('online', reconnectIfDead);
  // Leaving the page: close the socket cleanly so the opponent's game pauses right away.
  window.addEventListener('pagehide', () => {
    const ws = S.ws;
    S.ws = null;
    ws?.close();
  });
  window.addEventListener('pageshow', (e) => { if (e.persisted) { retry = 0; connect(); } });
  // Tapping the "opened elsewhere" banner takes the seat back in this tab.
  banner()?.addEventListener('click', () => {
    if (!S.replaced) return;
    S.replaced = false;
    retry = 0;
    connect();
  });
}
