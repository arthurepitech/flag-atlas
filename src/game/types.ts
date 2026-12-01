// Server-side game state (what the room manager works on; clients only see ./view.ts output).
import type { AiProviderId, Answer, BotLevel, LangCode, Phase, PlayerKind, Results, Settings } from '../../shared/protocol.ts';
import type { Country } from '../data/library.ts';

// The part of a WebSocket the game needs (tests use plain objects with the same shape).
export interface Socket {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  id?: string;
  ctx?: { code: string; playerId: string } | null; // which seat this connection holds
  creates?: number[]; // timestamps of rooms created (flood guard)
  joins?: number[];   // timestamps of joins (flood guard)
}

export interface Player {
  id: string;
  token: string; // secret: lets this player reconnect
  name: string;
  lang: LangCode;
  sockets: Set<Socket>; // at most one live connection (humans only)
  kind: PlayerKind;
  level?: BotLevel;     // bot: how strong it plays
  ownerId?: string;     // ai: the human whose browser answers for it
  provider?: AiProviderId; // ai
  model?: string;          // ai
}

interface Game {
  id: string; // opaque, used in flag image URLs
  order: Country[];
  index: number;
  answers: Record<string, Answer>[]; // per round, by player id
  deadline: number | null;
  paused?: boolean;
  pausedRemaining?: number | null;
  replay: boolean;
}

export interface Room {
  code: string;
  phase: Phase;
  hostId: string | null;
  players: Map<string, Player>;
  settings: Settings;
  game: Game | null;
  results: Results | null;
  createdAt: number;
  lastActivity: number;
  timer: NodeJS.Timeout | null;
  botTimers: NodeJS.Timeout[]; // the bots' pending answers for the current round
}

// A room while a game is running (game is set).
export type PlayingRoom = Room & { game: Game };

// rooms.json entry.
export interface SavedRoom {
  code: string;
  phase: Phase;
  hostId: string | null;
  settings: Settings;
  createdAt?: number;
  lastActivity: number;
  players: {
    id: string; token: string; name: string; lang: LangCode; kind?: PlayerKind; level?: BotLevel; ownerId?: string;
    provider?: AiProviderId; model?: string;
  }[];
  game: { id: string; order: string[]; index: number; answers: Record<string, Answer>[]; replay: boolean } | null;
  results: Results | null;
}
