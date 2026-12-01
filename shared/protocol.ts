// Types shared by the server and the browser: game settings, what players see, and every
// WebSocket message in both directions. Changing a field here is checked on both sides.

export type LangCode = string;
export type CountryCode = string; // ISO 3166-1 alpha-2 (+ XK for Kosovo)

export type Mode = 'flags' | 'map';
export type FeedbackMode = 'end' | 'live';
export type Phase = 'lobby' | 'playing' | 'results';
export type CountOption = number | 'all';
// Private: reached with the code or the link. Public: also listed on everyone's home page.
export type Visibility = 'private' | 'public';
export type Continent = 'africa' | 'americas' | 'asia' | 'europe' | 'oceania';

// Who sits in a seat: a person, the built-in computer player, or an AI model driven by the
// host's browser with the host's own API key (the key never reaches the server).
export type PlayerKind = 'human' | 'bot' | 'ai';
export type BotLevel = 'novice' | 'casual' | 'expert' | 'atlas';

// The AI providers a host can bring a key for (client/ai/providers.ts talks to them).
export type AiProviderId = 'openai' | 'anthropic' | 'gemini' | 'openrouter';
export const AI_PROVIDER_IDS: readonly AiProviderId[] = ['openai', 'anthropic', 'gemini', 'openrouter'];

export interface Settings {
  mode: Mode;
  continent: Continent | 'all';
  count: CountOption;
  timer: number; // seconds per flag, 0 = no timer
  feedback: FeedbackMode;
  mapHints: boolean; // map mode: show the hovered country's name
  visibility: Visibility;
}

// exact / typo count as right; spelling / other / wrong don't.
export type AnswerKind = 'exact' | 'typo' | 'spelling' | 'other' | 'wrong';

export interface Answer {
  text: string;        // what was typed, or the picked country's name (map mode)
  passed: boolean;
  correct: boolean;
  kind?: AnswerKind;
  other?: string;      // name of the other country that was given
  pick?: CountryCode;  // map mode: the country clicked
  km?: number | null;  // map mode: distance from the pick to the right country
  timeout?: boolean;
}

export interface PlayerView {
  id: string;
  name: string;
  lang: LangCode;
  connected: boolean;
  kind: PlayerKind;
  level?: BotLevel;   // bot only
  ownerId?: string;   // ai only: the player whose browser answers for it
  provider?: AiProviderId; // ai only
  model?: string;          // ai only: the model's id at that provider
}

export interface GameView {
  index: number;
  total: number;
  flag: string | null;   // opaque image URL (flags mode)
  next: string | null;   // next flag, for preloading
  target: CountryCode | null; // map mode: country to find
  replay: boolean;
  submitted: Record<string, boolean>;
  timeLimit: number;
  remainingMs: number | null;
  paused: boolean;
  pausedRemainingMs: number | null;
}

export interface ResultPlayer {
  id: string;
  name: string;
  lang: LangCode;
  kind?: PlayerKind;
  level?: BotLevel;
  provider?: AiProviderId;
}

export interface ResultRound {
  code: CountryCode;
  flag: string;
  names: Record<LangCode, string>;
  answers: Record<string, Answer>; // by player id
}

export interface Results {
  id: string;
  mode: Mode;
  replay: boolean;
  stoppedBy: string | null;
  finished: boolean;
  total: number;
  players: ResultPlayer[];
  rounds: ResultRound[];
}

interface RoomOptions {
  bot: BotLevel[];
  mode: Mode[];
  count: CountOption[];
  timer: number[];
  feedback: FeedbackMode[];
  visibility: Visibility[];
}

export interface RoomView {
  code: string;
  phase: Phase;
  hostId: string | null;
  maxPlayers: number;
  minPlayers: number;
  options: RoomOptions;
  settings: Settings;
  players: PlayerView[];
  game: GameView | null;
  results: Results | null;
}

// A public game waiting for players, as the home page lists it: nothing private, no player id.
export interface PublicGame {
  code: string;
  host: string;
  players: number;
  seats: number;
  mode: Mode;
  continent: Continent | 'all';
  count: CountOption;
  timer: number;
}

// ---- messages -------------------------------------------------------------------------

export type ClientMessage =
  | { t: 'create'; name: string; lang: LangCode; visibility?: Visibility }
  | { t: 'join'; code: string; name: string; lang: LangCode }
  | { t: 'resume'; code: string; token: string; soft?: boolean }
  | ({ t: 'settings' } & Partial<Settings>)
  | { t: 'start' }
  | { t: 'stop' }
  | { t: 'lobby' }
  | { t: 'replay' }
  | { t: 'answer'; round: number; text?: string; passed?: boolean; pick?: CountryCode; as?: string }
  | { t: 'addBot'; level: BotLevel }
  | { t: 'addAi'; provider: AiProviderId; model: string }
  | { t: 'removePlayer'; id: string }
  | { t: 'leave'; code?: string; token?: string }
  | { t: 'watchPublic' }    // the home page is open: send the public games, then every change
  | { t: 'unwatchPublic' };

export interface FeedbackMessage {
  t: 'feedback';
  round: number;
  correct: boolean;
  passed: boolean;
  timeout: boolean;
  kind?: AnswerKind;
  other?: string;
  code: CountryCode;
  pick?: CountryCode;
  km?: number | null;
  name: string; // the right country, in the player's language
}

export type ServerMessage =
  | { t: 'joined'; code: string; token: string; playerId: string; lang: LangCode }
  | { t: 'state'; room: RoomView }
  | { t: 'resumeFailed'; reason: 'gone' | 'inUse' }
  | FeedbackMessage
  | { t: 'error'; key: string }
  | { t: 'publicGames'; games: PublicGame[] }
  | { t: 'kicked' }          // the host removed this player from the lobby
  | { t: 'hb' };

// ---- HTTP API -------------------------------------------------------------------------

export interface LanguageInfo {
  code: LangCode;
  name: string;
  flag: string;
}

// GET /api/lang/:code
export interface LanguageBundle {
  code: LangCode;
  name: string;
  ui: Record<string, string>;
  continents: Record<string, string>;
  counts: Record<string, number>;          // flags per region, "all" included
  countryNames: Record<CountryCode, string>;
  continentOf: Record<CountryCode, Continent>;
  flagOf: Record<CountryCode, string>;     // flag file name
}

// GET /map/world.json (built by scripts/build-map.ts)
export interface MapCountry {
  code: CountryCode;
  d: string;      // SVG path
  x: number;      // label point, map units
  y: number;
  lon: number;
  lat: number;
  tiny: boolean;  // needs a clickable marker
}

export interface WorldMapData {
  width: number;
  height: number;
  countries: MapCountry[];
  land: string[]; // territories that aren't playable countries
}
