// Converts rooms to/from the JSON saved in rooms.json (games survive restarts/redeploys).
import type { Library, Country } from '../data/library.ts';
import { log } from '../infra/log.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
import * as random from './random.ts';
import type { Player, Room, SavedRoom } from './types.ts';

export function snapshot(rooms: Map<string, Room>): SavedRoom[] {
  return [...rooms.values()].map((r) => ({
    code: r.code,
    phase: r.phase,
    hostId: r.hostId,
    settings: r.settings,
    createdAt: r.createdAt,
    lastActivity: r.lastActivity,
    players: [...r.players.values()].map(({ id, token, name, lang, kind, level, ownerId, provider, model }) => ({
      id, token, name, lang, kind, ...(level ? { level } : {}), ...(ownerId ? { ownerId } : {}),
      ...(provider ? { provider } : {}), ...(model ? { model } : {}),
    })),
    game: r.game && {
      id: r.game.id,
      order: r.game.order.map((c) => c.code),
      index: r.game.index,
      answers: r.game.answers,
      replay: !!r.game.replay,
    },
    results: r.results,
  }));
}

// Rebuilds live rooms. Everyone starts offline; a running game waits paused until all are back.
export function restore(saved: SavedRoom[], data: Library): Room[] {
  const byCode = new Map(data.countries.map((c) => [c.code, c]));
  const rooms: Room[] = [];
  for (const s of saved) {
    try {
      const players = new Map<string, Player>(s.players
        .filter((p) => data.hasLanguage(p.lang))
        .map((p) => [p.id, { ...p, kind: p.kind ?? 'human', sockets: new Set() } as Player]));
      if (!players.size) continue;
      const room: Room = {
        code: s.code,
        phase: s.phase,
        hostId: s.hostId && players.has(s.hostId) ? s.hostId : players.keys().next().value ?? null,
        players,
        settings: { ...DEFAULT_SETTINGS, ...s.settings },
        game: null,
        results: s.results || null,
        createdAt: s.createdAt || s.lastActivity || Date.now(),
        lastActivity: s.lastActivity || Date.now(),
        timer: null,
        botTimers: [],
      };
      if (s.game) {
        // Countries removed from the library since the save are skipped.
        const keep = s.game.order
          .map((code, i) => [byCode.get(code), s.game!.answers[i] || {}] as const)
          .filter((pair): pair is readonly [Country, typeof pair[1]] => !!pair[0]);
        room.game = {
          id: s.game.id || random.gameId(),
          order: keep.map(([c]) => c),
          answers: keep.map(([, a]) => a),
          index: Math.min(s.game.index, Math.max(0, keep.length - 1)),
          deadline: null,
          paused: true, // the current flag gets a fresh timer when the players are back
          replay: !!s.game.replay,
        };
      }
      if (room.phase === 'playing' && !room.game?.order.length) room.phase = 'lobby';
      rooms.push(room);
    } catch (e) {
      log.warn('skipped a saved room', { code: s?.code, error: (e as Error).message });
    }
  }
  return rooms;
}
