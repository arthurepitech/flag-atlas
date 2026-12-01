// What players are allowed to see. Nothing here may leak an answer before the end:
// no country code in flag URLs, no other player's answer, own result only in "live" mode.
import type { FeedbackMessage, GameView, RoomView } from '../../shared/protocol.ts';
import type { Library } from '../data/library.ts';
import {
  BOT_OPTIONS, COUNT_OPTIONS, FEEDBACK_OPTIONS, MAX_PLAYERS, MIN_PLAYERS, MODE_OPTIONS, TIMER_OPTIONS,
} from './constants.ts';
import type { Player, PlayingRoom, Room } from './types.ts';

// A bot is always there; an AI model is there while the browser that drives it is.
export function isOnline(room: Room, player: Player): boolean {
  if (player.kind === 'bot') return true;
  if (player.kind === 'ai') return !!player.ownerId && (room.players.get(player.ownerId)?.sockets.size ?? 0) > 0;
  return player.sockets.size > 0;
}

function gameView(room: PlayingRoom): GameView {
  const game = room.game;
  const current = game.order[game.index];
  const next = game.order[game.index + 1];
  const submitted: Record<string, boolean> = {};
  for (const id of room.players.keys()) submitted[id] = !!game.answers[game.index][id];
  const map = room.settings.mode === 'map';
  return {
    index: game.index,
    total: game.order.length,
    // Flags mode shows the flag through an opaque URL ("/flags/fr.svg" would give it away);
    // map mode shows the country's name (each player in their own language).
    flag: map ? null : `/g/${game.id}/${game.index}`,
    next: !map && next ? `/g/${game.id}/${game.index + 1}` : null,
    target: map ? current.code : null,
    replay: !!game.replay,
    submitted,
    timeLimit: room.settings.timer,
    // Relative time avoids clock differences between server and phones.
    remainingMs: game.deadline ? Math.max(0, game.deadline - Date.now()) : null,
    paused: !!game.paused,
    pausedRemainingMs: game.paused ? game.pausedRemaining ?? null : null,
  };
}

export function publicState(room: Room): RoomView {
  return {
    code: room.code,
    phase: room.phase,
    hostId: room.hostId,
    maxPlayers: MAX_PLAYERS,
    minPlayers: MIN_PLAYERS,
    options: { bot: BOT_OPTIONS, mode: MODE_OPTIONS, count: COUNT_OPTIONS, timer: TIMER_OPTIONS, feedback: FEEDBACK_OPTIONS },
    settings: room.settings,
    players: [...room.players.values()].map((p) => ({
      id: p.id, name: p.name, lang: p.lang, connected: isOnline(room, p), kind: p.kind,
      ...(p.level ? { level: p.level } : {}),
      ...(p.ownerId ? { ownerId: p.ownerId } : {}),
    })),
    game: room.phase === 'playing' && room.game ? gameView(room as PlayingRoom) : null,
    results: room.phase === 'results' ? room.results : null,
  };
}

// "live" correction for one player: their result and the expected name in their language.
export function feedbackMessage(room: PlayingRoom, player: Player, round: number, data: Library): FeedbackMessage {
  const a = room.game.answers[round][player.id];
  const code = room.game.order[round].code;
  return {
    t: 'feedback',
    round,
    correct: a.correct,
    passed: a.passed,
    timeout: !!a.timeout,
    kind: a.kind,
    other: a.other,
    code,
    pick: a.pick,
    km: a.km,
    name: data.displayName(code, player.lang),
  };
}
