// The built-in computer player. Pure decisions: which answer it gives and after how long.
// The room manager schedules them. A good bot is not a perfect one: it knows famous flags
// better than tiny island states, hesitates longer on hard ones, mixes up flags that really
// look alike, and sometimes makes a typo, exactly the mistakes a person makes.
import type { BotLevel, CountryCode, LangCode, Mode } from '../../shared/protocol.ts';
import type { Country, Library } from '../data/library.ts';

export type Difficulty = 'easy' | 'medium' | 'hard';

export interface BotProfile {
  name: string;                              // shown in the lobby and the results
  knows: Record<Difficulty, number>;         // probability of knowing a flag
  minMs: number;                             // thinking time on a medium flag
  maxMs: number;
  passWhenUnsure: number;                    // probability of passing instead of guessing
  typoRate: number;                          // probability of a typo in a right answer
}

export const BOT_LEVELS: Record<BotLevel, BotProfile> = {
  novice: { name: 'Pip', knows: { easy: 0.75, medium: 0.35, hard: 0.08 }, minMs: 4500, maxMs: 9000, passWhenUnsure: 0.35, typoRate: 0.15 },
  casual: { name: 'Marco', knows: { easy: 0.93, medium: 0.62, hard: 0.25 }, minMs: 3000, maxMs: 6500, passWhenUnsure: 0.2, typoRate: 0.1 },
  expert: { name: 'Magellan', knows: { easy: 0.99, medium: 0.88, hard: 0.62 }, minMs: 1800, maxMs: 4200, passWhenUnsure: 0.05, typoRate: 0.05 },
  atlas: { name: 'Atlas', knows: { easy: 1, medium: 0.98, hard: 0.92 }, minMs: 900, maxMs: 2400, passWhenUnsure: 0, typoRate: 0.01 },
};

export const BOT_LEVEL_ORDER: BotLevel[] = ['novice', 'casual', 'expert', 'atlas'];

export const isBotLevel = (value: unknown): value is BotLevel =>
  typeof value === 'string' && Object.hasOwn(BOT_LEVELS, value);

// Flags everyone has seen.
const EASY = new Set([
  'US', 'GB', 'FR', 'DE', 'IT', 'ES', 'PT', 'NL', 'BE', 'CH', 'AT', 'SE', 'NO', 'DK', 'FI', 'IE', 'GR', 'PL',
  'UA', 'RU', 'TR', 'CA', 'MX', 'BR', 'AR', 'JP', 'CN', 'KR', 'IN', 'AU', 'ZA', 'EG', 'IL', 'SA', 'MA', 'JM',
  'CU', 'NZ', 'CZ', 'HR', 'NG', 'KE', 'VN', 'TH',
]);

// Micro-states, small islands, and flags few people could draw.
const HARD = new Set([
  'TV', 'NR', 'KI', 'FM', 'MH', 'PW', 'SB', 'VU', 'WS', 'TO', 'KN', 'LC', 'VC', 'AG', 'DM', 'GD', 'BB', 'BS',
  'ST', 'KM', 'SZ', 'LS', 'DJ', 'ER', 'GW', 'GQ', 'BI', 'CF', 'TG', 'BJ', 'GM', 'SL', 'LR', 'MR', 'MW', 'ZM',
  'BW', 'SS', 'SM', 'LI', 'AD', 'VA', 'MC', 'MD', 'BN', 'TL', 'MV', 'BT', 'KG', 'TJ', 'TM', 'UZ', 'SR', 'GY',
  'BZ', 'TT', 'FJ', 'PG', 'SC', 'MU', 'CV', 'TD', 'NE', 'BF', 'GA', 'CG', 'MN', 'LA', 'KH',
]);

// Flags that really look alike: the confusion a person makes.
const LOOKALIKES: CountryCode[][] = [
  ['TD', 'RO', 'AD', 'MD'], ['ID', 'MC', 'PL'], ['AU', 'NZ'], ['IE', 'CI', 'IT'], ['NL', 'LU'],
  ['NO', 'IS', 'DK', 'FI', 'SE'], ['SN', 'ML', 'GN', 'CM'], ['VE', 'EC', 'CO'], ['SK', 'SI', 'RU', 'RS'],
  ['HT', 'LI'], ['JO', 'PS', 'SD', 'AE', 'KW'], ['US', 'LR', 'MY'], ['AT', 'LV', 'LB'], ['BE', 'DE'],
  ['NE', 'IN'], ['BO', 'GH', 'LT'], ['EE', 'BW'], ['SV', 'NI', 'HN', 'GT'], ['QA', 'BH'], ['DZ', 'PK'],
  ['KP', 'KR'], ['CR', 'TH'], ['TN', 'TR'], ['UY', 'GR', 'AR'], ['BG', 'HU'], ['NP', 'BT'],
];

export function difficultyOf(code: CountryCode): Difficulty {
  if (EASY.has(code)) return 'easy';
  if (HARD.has(code)) return 'hard';
  return 'medium';
}

const SLOWER: Record<Difficulty, number> = { easy: 0.7, medium: 1, hard: 1.4 };

export interface BotMove {
  delayMs: number;
  text?: string;
  pick?: CountryCode;
  passed?: boolean;
}

export interface MoveInput {
  level: BotLevel;
  country: Country;
  mode: Mode;
  lang: LangCode;
  timeLeftMs: number | null; // null: no timer
  data: Library;
  rng?: () => number;
}

const pickOne = <T>(list: readonly T[], rng: () => number): T => list[Math.floor(rng() * list.length)];

// One wrong letter, as a hurried typist does: swapped, doubled or missing.
export function withTypo(name: string, rng: () => number): string {
  const letters = [...name];
  if (letters.length < 6) return name;
  const i = 1 + Math.floor(rng() * (letters.length - 2));
  const kind = Math.floor(rng() * 3);
  if (kind === 0) [letters[i], letters[i + 1]] = [letters[i + 1], letters[i]];
  else if (kind === 1) letters.splice(i, 0, letters[i]);
  else letters.splice(i, 1);
  return letters.join('');
}

// A plausible wrong country: a look-alike flag, or a country of the same region.
function confusion(input: MoveInput, rng: () => number): CountryCode | null {
  const { country, data } = input;
  const group = LOOKALIKES.find((g) => g.includes(country.code));
  const lookalikes = (group ?? []).filter((c) => c !== country.code && data.countries.some((x) => x.code === c));
  if (lookalikes.length && rng() < 0.7) return pickOne(lookalikes, rng);
  const sameRegion = data.countries.filter((c) => c.continent === country.continent && c.code !== country.code);
  return sameRegion.length ? pickOne(sameRegion, rng).code : null;
}

// Map mode: a wrong click lands near the right country, as a hesitating player's would.
function nearbyPick(input: MoveInput, rng: () => number): CountryCode | null {
  const { country, data } = input;
  const near = data.countries
    .filter((c) => c.code !== country.code && data.onMap(c.code))
    .map((c) => ({ code: c.code, km: data.distanceKm(c.code, country.code) ?? Infinity }))
    .sort((a, b) => a.km - b.km)
    .slice(0, 6);
  return near.length ? pickOne(near, rng).code : null;
}

function thinkingTime(input: MoveInput, profile: BotProfile, difficulty: Difficulty, rng: () => number): number {
  const base = profile.minMs + rng() * (profile.maxMs - profile.minMs);
  const wanted = Math.round(base * SLOWER[difficulty]);
  // With a timer, answer before it runs out (a bot that always times out is no fun).
  if (input.timeLeftMs == null) return wanted;
  return Math.max(250, Math.min(wanted, input.timeLeftMs - 600));
}

export function planMove(input: MoveInput): BotMove {
  const rng = input.rng ?? Math.random;
  const profile = BOT_LEVELS[input.level];
  const difficulty = difficultyOf(input.country.code);
  const knows = rng() < profile.knows[difficulty];
  const delayMs = thinkingTime(input, profile, knows ? difficulty : 'hard', rng);
  const { country, data, lang } = input;

  if (!knows && rng() < profile.passWhenUnsure) return { delayMs, passed: true };

  if (input.mode === 'map') {
    const pick = knows ? country.code : nearbyPick(input, rng);
    return pick ? { delayMs, pick } : { delayMs, passed: true };
  }
  if (knows) {
    const name = data.displayName(country.code, lang);
    return { delayMs, text: rng() < profile.typoRate ? withTypo(name, rng) : name };
  }
  const wrong = confusion(input, rng);
  return wrong ? { delayMs, text: data.displayName(wrong, lang) } : { delayMs, passed: true };
}
