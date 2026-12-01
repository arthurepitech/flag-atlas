// Answer normalization and grading.
//
// Accents, case, punctuation, articles, ß/ss and ü/ue never count as mistakes.
// Each answer gets a `kind`:
//   exact    – right (after normalization)
//   typo     – right, with 1–2 letters off (accepted)
//   spelling – wrong: close to the right name but too many letters off
//   other    – wrong: it's the name of another country
//   wrong    – wrong: nothing close
import type { AnswerKind, CountryCode } from '../../shared/protocol.ts';

export interface Grade {
  correct: boolean;
  kind: AnswerKind;
  other?: CountryCode;
}

const LEADING_ARTICLES = /^(le|la|les|l|the|die|der|das|el)\s+/;

export function normalize(text: unknown): string {
  return String(text || '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\bst\.?\s/g, 'saint ') // "St. Lucia" == "Sankt Lucia" == "Saint Lucia"
    .replace(/\bsankt\b/g, 'saint')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(LEADING_ARTICLES, '')
    .replace(/\s+/g, '')
    // German keyboards without umlauts: "Tuerkei" == "Türkei" == "Turkei".
    .replace(/([aou])e/g, '$1');
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

// Typos accepted as correct for a name of this (normalized) length.
function typoTolerance(length: number): number {
  if (length >= 10) return 2;
  if (length >= 5) return 1;
  return 0;
}

// Beyond typos but still "you clearly meant this country": a spelling mistake.
const spellingTolerance = (length: number) => Math.max(2, Math.round(length * 0.4));

// Builds a grader for one language: { code: [alias, ...] } -> grade(answer, targetCode).
export function createMatcher(countryNames: Record<CountryCode, string[]>) {
  const entries: { code: CountryCode; norm: string }[] = [];
  const byCode = new Map<CountryCode, string[]>();
  for (const [code, aliases] of Object.entries(countryNames)) {
    const norms = aliases.map(normalize).filter(Boolean);
    byCode.set(code, norms);
    for (const norm of norms) entries.push({ code, norm });
  }

  // Closest country within typo tolerance, across ALL countries, so that
  // "Niger" never counts as "Nigeria" just because it is only 2 letters away.
  function closest(input: string): { code: CountryCode; dist: number } | null {
    let best: { code: CountryCode; dist: number } | null = null;
    for (const { code, norm } of entries) {
      if (Math.abs(norm.length - input.length) > 2) continue;
      const dist = levenshtein(input, norm);
      if (dist <= typoTolerance(norm.length) && (!best || dist < best.dist)) {
        best = { code, dist };
        if (dist === 0) break;
      }
    }
    return best;
  }

  return function grade(answer: string, target: CountryCode): Grade {
    const input = normalize(answer);
    if (!input) return { correct: false, kind: 'wrong' };
    const hit = closest(input);
    if (hit && hit.code === target) return { correct: true, kind: hit.dist === 0 ? 'exact' : 'typo' };
    if (hit) return { correct: false, kind: 'other', other: hit.code };
    const near = (byCode.get(target) || []).some((n) => levenshtein(input, n) <= spellingTolerance(n.length));
    return { correct: false, kind: near ? 'spelling' : 'wrong' };
  };
}
