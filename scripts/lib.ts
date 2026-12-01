// Shared helpers for the data maintenance scripts.
import fs from 'node:fs';
import path from 'node:path';
import type { Continent } from '../shared/protocol.ts';

export const DATA_DIR = path.join(import.meta.dirname, '..', 'data');
export const COUNTRIES_FILE = path.join(DATA_DIR, 'countries.json');
export const LANG_DIR = path.join(DATA_DIR, 'languages');
export const FLAG_DIR = path.join(DATA_DIR, 'flags');
export const CONTINENTS: Continent[] = ['africa', 'americas', 'asia', 'europe', 'oceania'];

export interface CountryEntry { code: string; flag: string; continent: Continent; enabled?: boolean }
export interface LanguageFile {
  code: string;
  name: string;
  flag: string;
  ui: Record<string, string>;
  continents: Record<string, string>;
  countries: Record<string, string[]>;
}

export const readJSON = <T>(file: string): T => JSON.parse(fs.readFileSync(file, 'utf8')) as T;

export function writeJSON(file: string, value: unknown): void {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

export const languageFiles = (): string[] => fs.readdirSync(LANG_DIR).filter((f) => f.endsWith('.json')).sort();

const placeholders = (text: string): Set<string> => new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? ''));

// One language's interface texts against the reference (English): every key present, no key the
// reference lacks, the same {placeholders}. "<key>One", the optional singular of <key> (see
// client/i18n.ts), may leave a placeholder out ("one flag") but never add one.
export function uiTextProblems(reference: Record<string, string>, ui: Record<string, string>): string[] {
  const missing = Object.keys(reference).filter((key) => !ui[key]).map((key) => `missing ui text "${key}"`);
  const others = Object.entries(ui).flatMap(([key, text]) => {
    const singularOf = key.endsWith('One') && !Object.hasOwn(reference, key) ? key.slice(0, -'One'.length) : null;
    const modelKey = singularOf ?? key;
    if (!Object.hasOwn(reference, modelKey)) return [`ui text "${key}" is not in the reference language`];
    return placeholderProblems(key, text, reference[modelKey] ?? '', singularOf !== null);
  });
  return [...missing, ...others];
}

function placeholderProblems(key: string, text: string, model: string, singular: boolean): string[] {
  const expected = placeholders(model);
  const found = placeholders(text);
  const unknown = [...found].filter((name) => !expected.has(name)).map((name) => `ui text "${key}" has an unknown placeholder {${name}}`);
  if (singular) return unknown;
  return [...unknown, ...[...expected].filter((name) => !found.has(name)).map((name) => `ui text "${key}" lacks the placeholder {${name}}`)];
}

// Country name from the ICU data built into Node. Returns null when unknown.
export function intlCountryName(code: string, lang: string): string | null {
  try {
    const name = new Intl.DisplayNames([lang], { type: 'region', fallback: 'none' }).of(code);
    return name && name !== code ? name : null;
  } catch {
    return null;
  }
}

export async function downloadFlag(code: string): Promise<string> {
  const file = path.join(FLAG_DIR, `${code.toLowerCase()}.svg`);
  const res = await fetch(`https://flagcdn.com/${code.toLowerCase()}.svg`);
  if (!res.ok) throw new Error(`Flag download failed for ${code}: HTTP ${res.status}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return path.basename(file);
}
