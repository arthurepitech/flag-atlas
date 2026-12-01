// End-of-game results: what every player sees, plus two compact log lines.
import type { Answer, CountryCode, ResultRound, Results } from '../../shared/protocol.ts';
import type { Library } from '../data/library.ts';
import { log } from '../infra/log.ts';
import type { PlayingRoom } from './types.ts';

// Only rounds where at least one player still in the game answered (or timed out) are
// revealed; flags nobody reached stay hidden.
export function buildResults(room: PlayingRoom, data: Library, stoppedById: string | null): Results {
  const game = room.game;
  const players = [...room.players.values()];
  const langs = [...new Set(players.map((p) => p.lang))];
  const rounds: ResultRound[] = [];
  game.order.forEach((country, i) => {
    if (!players.some((p) => game.answers[i][p.id])) return;
    const names: Record<string, string> = {};
    for (const l of langs) names[l] = data.displayName(country.code, l);
    rounds.push({ code: country.code, flag: `/flags/${country.flag}`, names, answers: game.answers[i] });
  });
  const stopper = stoppedById ? room.players.get(stoppedById) : undefined;
  return {
    id: `${room.code}-${Date.now()}`, // lets browsers keep a history without duplicates
    mode: room.settings.mode,
    replay: !!game.replay,
    stoppedBy: stopper ? stopper.name : null,
    finished: !stoppedById,
    total: game.order.length,
    players: players.map(({ id, name, lang, kind, level, provider }) => ({
      id, name, lang, kind, ...(level ? { level } : {}), ...(provider ? { provider } : {}),
    })),
    rounds,
  };
}

// e.g.  INFO [ABCD] game stopped by=Arthur answered=19/197 scores=Arthur:5,Max:15
//       INFO [ABCD] results players=Arthur/Max flags="FR=ok/other:"Espagne" DE=pass/ok …"
export function logResults(code: string, results: Results): void {
  const { players, rounds } = results;
  log.scope(code).info(results.stoppedBy ? 'game stopped' : 'game finished', {
    by: results.stoppedBy,
    answered: `${rounds.length}/${results.total}`,
    scores: players.map((p) => `${p.name}:${rounds.filter((r) => r.answers[p.id]?.correct).length}`).join(','),
  });
  const mark = (a: Answer | undefined): string => (!a ? '-' : a.timeout ? 'time' : a.passed ? 'pass'
    : a.kind === 'exact' ? 'ok'
      : a.pick ? `${a.pick}:${a.km}km` : `${a.kind}:${JSON.stringify(a.text)}`);
  log.scope(code).info('results', {
    players: players.map((p) => p.name).join('/'),
    flags: rounds.map((r) => `${r.code}=${players.map((p) => mark(r.answers[p.id])).join('/')}`).join(' '),
  });
}

// Countries at least one player got wrong ("replay mistakes").
export function missedCodes(results: Results): CountryCode[] {
  return results.rounds
    .filter((r) => results.players.some((p) => !r.answers[p.id]?.correct))
    .map((r) => r.code);
}
