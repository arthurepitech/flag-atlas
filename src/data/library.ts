// Loads the flag library from data/: countries, flag images, every language file and the map.
// Adding a language = dropping a new JSON file in data/languages/ (see README).
import fs from 'node:fs';
import path from 'node:path';
import type {
  CountryCode, Continent, LangCode, LanguageBundle, LanguageInfo, WorldMapData,
} from '../../shared/protocol.ts';
import { createMatcher, type Grade } from './matching.ts';

const DATA_DIR = path.join(import.meta.dirname, '..', '..', 'data');
const FLAG_DIR = path.join(DATA_DIR, 'flags');
const MAP_FILE = path.join(DATA_DIR, 'map', 'world.json');

export interface Country {
  code: CountryCode;
  flag: string;         // file name in data/flags
  continent: Continent;
  enabled?: boolean;
}

export interface Language {
  code: LangCode;
  name: string;
  flag: string;
  ui: Record<string, string>;
  continents: Record<string, string>;
  countries: Record<CountryCode, string[]>; // first = display name, others = accepted aliases
  match: (answer: string, target: CountryCode) => Grade;
}

const readJSON = <T>(file: string): T => JSON.parse(fs.readFileSync(file, 'utf8')) as T;

export function load() {
  const countries = readJSON<{ countries: Country[] }>(path.join(DATA_DIR, 'countries.json')).countries
    .filter((c) => c.enabled !== false && fs.existsSync(path.join(FLAG_DIR, c.flag)));

  // No prototype: "__proto__" or "constructor" are never languages.
  const languages: Record<LangCode, Language> = Object.create(null);
  const langDir = path.join(DATA_DIR, 'languages');
  for (const file of fs.readdirSync(langDir).filter((f) => f.endsWith('.json')).sort()) {
    const raw = readJSON<Omit<Language, 'match'>>(path.join(langDir, file));
    languages[raw.code] = { ...raw, match: createMatcher(raw.countries) };
  }

  // A country is playable only when every language can name it.
  const playable = countries.filter((c) => Object.values(languages).every((l) => l.countries[c.code]?.length));

  // Label points of the blank world map (map mode); optional.
  const mapPoints = new Map<CountryCode, { lon: number; lat: number }>();
  if (fs.existsSync(MAP_FILE)) {
    for (const c of readJSON<WorldMapData>(MAP_FILE).countries) mapPoints.set(c.code, { lon: c.lon, lat: c.lat });
  }

  return {
    countries: playable,
    languages,
    flagDir: FLAG_DIR,
    mapFile: MAP_FILE,

    hasLanguage(code: unknown): code is LangCode {
      return typeof code === 'string' && Object.hasOwn(languages, code);
    },

    onMap(code: unknown): code is CountryCode {
      return typeof code === 'string' && mapPoints.has(code);
    },

    // Great-circle distance between two countries' label points, in km.
    distanceKm(a: CountryCode, b: CountryCode): number | null {
      const p = mapPoints.get(a);
      const q = mapPoints.get(b);
      if (!p || !q) return null;
      const rad = Math.PI / 180;
      const dLat = (q.lat - p.lat) * rad;
      const dLon = (q.lon - p.lon) * rad;
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(p.lat * rad) * Math.cos(q.lat * rad) * Math.sin(dLon / 2) ** 2;
      return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)));
    },

    languageList(): LanguageInfo[] {
      return Object.values(languages).map(({ code, name, flag }) => ({ code, name, flag }));
    },

    // Everything the browser needs for one language (GET /api/lang/:code).
    clientBundle(code: string): LanguageBundle | null {
      if (!Object.hasOwn(languages, code)) return null;
      const lang = languages[code];
      const counts: Record<string, number> = { all: playable.length };
      const countryNames: Record<CountryCode, string> = {};
      const continentOf: Record<CountryCode, Continent> = {};
      const flagOf: Record<CountryCode, string> = {};
      for (const c of playable) {
        counts[c.continent] = (counts[c.continent] || 0) + 1;
        countryNames[c.code] = lang.countries[c.code][0];
        continentOf[c.code] = c.continent;
        flagOf[c.code] = c.flag;
      }
      return { code: lang.code, name: lang.name, ui: lang.ui, continents: lang.continents, counts, countryNames, continentOf, flagOf };
    },

    displayName(code: CountryCode, langCode: LangCode): string {
      return languages[langCode]?.countries[code]?.[0] || code;
    },

    grade(code: CountryCode, langCode: LangCode, answer: string): Grade {
      const lang = languages[langCode];
      return lang ? lang.match(answer, code) : { correct: false, kind: 'wrong' };
    },

    isCorrect(code: CountryCode, langCode: LangCode, answer: string): boolean {
      return this.grade(code, langCode, answer).correct;
    },
  };
}

export type Library = ReturnType<typeof load>;
