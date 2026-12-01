// Finished games kept in this browser (home list and stats page).
import type { Mode, Results } from '../../shared/protocol.ts';
import { store, KEYS } from '../storage.ts';

export interface Score {
  id: string;
  name: string;
  lang: string;
  kind?: string;
  correct: number;
}

export interface SavedGame {
  id: string;
  at: number;
  mode: Mode;
  replay: boolean;
  answered: number;
  rounds: [code: string, right: 0 | 1][]; // feeds the stats page
  me: { name: string; score: number };
  others: { name: string; lang: string; score: number; kind?: string }[];
}

const HISTORY_MAX = 100;

export const loadHistory = (): SavedGame[] => store.get<SavedGame[]>('localStorage', KEYS.history) ?? [];
export const clearHistory = (): void => store.del('localStorage', KEYS.history);

// Called when a results screen is shown; each game is recorded once (by results id).
export function recordGame(results: Results, scores: Score[], myId: string): void {
  if (!results.id || !results.rounds.length) return;
  const history = loadHistory();
  if (history.some((h) => h.id === results.id)) return;
  const mine = scores.find((s) => s.id === myId);
  if (!mine) return;
  history.unshift({
    id: results.id,
    at: Date.now(),
    mode: results.mode,
    replay: results.replay,
    answered: results.rounds.length,
    rounds: results.rounds.map((x) => [x.code, x.answers[myId]?.correct ? 1 : 0]),
    me: { name: mine.name, score: mine.correct },
    others: scores.filter((s) => s.id !== myId)
      .map((s) => ({ name: s.name, lang: s.lang, score: s.correct, ...(s.kind ? { kind: s.kind } : {}) })),
  });
  store.set('localStorage', KEYS.history, history.slice(0, HISTORY_MAX));
}

export type Outcome = 'win' | 'loss' | 'tie';

export function outcome(game: SavedGame): Outcome {
  const best = Math.max(...game.others.map((o) => o.score), -1);
  return game.me.score > best ? 'win' : game.me.score < best ? 'loss' : 'tie';
}
