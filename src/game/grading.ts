// Turns a player's raw answer into a stored answer record.
import type { Answer, CountryCode, LangCode } from '../../shared/protocol.ts';
import type { Library } from '../data/library.ts';

// Flags mode: the typed name, graded exact / typo / spelling / other country / wrong.
export function gradeText(data: Library, code: CountryCode, lang: LangCode, text: unknown): Answer {
  const clean = String(text || '').trim().slice(0, 60);
  const g = clean ? data.grade(code, lang, clean) : { correct: false, kind: 'wrong' as const };
  const a: Answer = { text: clean, passed: !clean, correct: g.correct, kind: g.kind };
  // Name of the country actually typed, in the player's language ("that's Slovenia").
  if ('other' in g && g.other) a.other = data.displayName(g.other, lang);
  return a;
}

// Map mode: the country clicked on the map; wrong picks record the distance to the target.
export function gradePick(data: Library, code: CountryCode, lang: LangCode, pick: unknown): Answer {
  if (!data.onMap(pick)) return { text: '', passed: true, correct: false, kind: 'wrong' };
  const correct = pick === code;
  const a: Answer = { text: data.displayName(pick, lang), pick, passed: false, correct, kind: correct ? 'exact' : 'other' };
  if (!correct) {
    a.other = a.text;
    a.km = data.distanceKm(pick, code);
  }
  return a;
}

export const timedOut = (): Answer => ({ text: '', passed: false, timeout: true, correct: false });
