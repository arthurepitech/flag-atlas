// The single client state, shared by every module. Typed by the protocol the server speaks.
import type { CountryCode, LanguageBundle, LanguageInfo, PublicGame, RoomView } from '../shared/protocol.ts';
import type { WorldMap } from './map/world-map.ts';

export interface Session {
  code: string;
  token: string;
  playerId: string;
}

// Local countdown: running until `end`, or frozen with `frozen` ms left (game paused).
export type Countdown = { end: number; limit: number } | { frozen: number; limit: number };

// Until the first language arrives; the app renders nothing before that.
const EMPTY_BUNDLE: LanguageBundle = {
  code: 'en', name: '', ui: {}, continents: {}, counts: {}, countryNames: {}, continentOf: {}, flagOf: {},
};

export const S = {
  languages: [] as LanguageInfo[],
  bundle: EMPTY_BUNDLE,
  ws: null as WebSocket | null,
  connected: false,
  connectFailed: false,
  replaced: false,          // the same player opened the game elsewhere
  lastMessageAt: 0,
  outbox: [] as object[],   // messages waiting for the socket to open
  session: null as Session | null,
  softSession: false,       // session remembered by the browser, not this tab's own
  room: null as RoomView | null,
  view: null as string | null, // key of the screen currently built
  showStats: false,
  showAbout: false,
  mistakesOnly: false,
  answeredRound: -1,
  timer: null as Countdown | null,
  map: null as WorldMap | null,
  pick: null as CountryCode | null, // country selected on the map, not sent yet
  mapResetPending: false,
  watchingPublic: false,    // the home page listens to the public games
  publicGames: null as PublicGame[] | null,
};

export const app = document.getElementById('app') as HTMLElement;

// Screens behind a session can rely on it: the router only shows them with one.
export function mySession(): Session {
  if (!S.session) throw new Error('no session');
  return S.session;
}
