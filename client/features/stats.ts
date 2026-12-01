// Personal statistics computed from the local game history.
import { outcome, type SavedGame } from './history.ts';

export interface Tally { right: number; total: number }

export interface Stats {
  games: number;
  wins: number;
  losses: number;
  ties: number;
  right: number;
  total: number;
  byMode: Record<string, Tally>;
  byContinent: Record<string, Tally>;
  byCountry: Record<string, Tally>;
  recent: number[];
}

export const pct = (right: number, total: number): number => (total ? Math.round((right / total) * 100) : 0);

export function computeStats(history: SavedGame[], continentOf: Record<string, string> = {}): Stats {
  const s: Stats = {
    games: history.length, wins: 0, losses: 0, ties: 0, right: 0, total: 0,
    byMode: {}, byContinent: {}, byCountry: {}, recent: [],
  };
  const add = (bucket: Record<string, Tally>, key: string, ok: number): void => {
    const b = (bucket[key] ??= { right: 0, total: 0 });
    b.right += ok;
    b.total += 1;
  };
  for (const h of history) {
    const o = outcome(h);
    if (o === 'win') s.wins++; else if (o === 'loss') s.losses++; else s.ties++;
    const mode = (s.byMode[h.mode] ??= { right: 0, total: 0 });
    mode.right += h.me.score;
    mode.total += h.answered;
    s.right += h.me.score;
    s.total += h.answered;
    for (const [code, ok] of h.rounds ?? []) {
      const continent = continentOf[code];
      if (continent) add(s.byContinent, continent, ok);
      add(s.byCountry, code, ok);
    }
  }
  // Oldest to newest, last 12 games, as a success rate.
  s.recent = history.slice(0, 12).reverse().map((h) => (h.answered ? h.me.score / h.answered : 0));
  return s;
}

// Countries missed most often (at least once).
export function mostMissed(byCountry: Record<string, Tally>, limit = 10): { code: string; missed: number; total: number }[] {
  return Object.entries(byCountry)
    .map(([code, v]) => ({ code, missed: v.total - v.right, total: v.total }))
    .filter((x) => x.missed > 0)
    .sort((a, b) => b.missed - a.missed || b.total - a.total)
    .slice(0, limit);
}
