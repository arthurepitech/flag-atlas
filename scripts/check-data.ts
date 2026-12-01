// Validates the flag library: every country has a flag file, a continent, and a
// name in every language; every language has the UI strings of English, with the
// same placeholders, and no others; no alias is shared
// by two countries in the same language (that would make answers ambiguous).
//   npm run check
import fs from 'node:fs';
import path from 'node:path';
import * as lib from './lib.ts';
import { normalize } from '../src/data/matching.ts';

const errors: string[] = [];
const warnings: string[] = [];
const { countries } = lib.readJSON<{ countries: lib.CountryEntry[] }>(lib.COUNTRIES_FILE);
const codes = new Set<string>();

for (const c of countries) {
  if (codes.has(c.code)) errors.push(`countries.json: duplicate code ${c.code}`);
  codes.add(c.code);
  if (!lib.CONTINENTS.includes(c.continent)) errors.push(`${c.code}: unknown continent "${c.continent}"`);
  if (!c.flag || !fs.existsSync(path.join(lib.FLAG_DIR, c.flag))) errors.push(`${c.code}: missing flag file data/flags/${c.flag}`);
}

const langs = lib.languageFiles().map((f) => ({ file: f, ...lib.readJSON<lib.LanguageFile>(path.join(lib.LANG_DIR, f)) }));
const reference = langs.find((l) => l.code === 'en') || langs[0];

for (const lang of langs) {
  const where = `languages/${lang.file}`;
  for (const key of ['code', 'name', 'flag', 'ui', 'continents', 'countries'] as const) {
    if (!lang[key]) errors.push(`${where}: missing "${key}"`);
  }
  if (lang.code && `${lang.code}.json` !== lang.file) errors.push(`${where}: "code" must match the file name`);
  for (const problem of lib.uiTextProblems(reference.ui || {}, lang.ui || {})) errors.push(`${where}: ${problem}`);
  for (const key of ['all', ...lib.CONTINENTS]) {
    if (!lang.continents?.[key]) errors.push(`${where}: missing continent name "${key}"`);
  }
  const seen = new Map<string, string>();
  for (const code of codes) {
    const names = lang.countries?.[code];
    if (!names?.length) { errors.push(`${where}: no name for ${code}`); continue; }
    for (const n of names) {
      const norm = normalize(n);
      const owner = seen.get(norm);
      if (owner && owner !== code) warnings.push(`${where}: "${n}" is used by both ${owner} and ${code}`);
      seen.set(norm, code);
    }
  }
  for (const code of Object.keys(lang.countries || {})) {
    if (!codes.has(code)) warnings.push(`${where}: ${code} is not in countries.json (ignored)`);
  }
}

for (const w of warnings) console.log(`⚠ ${w}`);
for (const e of errors) console.log(`✗ ${e}`);
console.log(`\n${countries.length} countries · ${langs.length} languages (${langs.map((l) => l.code).join(', ')})`);
if (errors.length) {
  console.log(`${errors.length} error(s)`);
  process.exit(1);
}
console.log('✓ data OK');
