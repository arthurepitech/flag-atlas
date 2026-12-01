// Creates a new language file with every country name pre-filled.
//
//   npm run add-language -- <code> "<Language name>" <emoji flag> [--from en]
//   e.g. npm run add-language -- es "Español" 🇪🇸
//
// Country names come from the system's ICU data. The interface texts ("ui") and
// continent names are copied from the --from language (English by default):
// translate them in data/languages/<code>.json, then restart the server.
import fs from 'node:fs';
import path from 'node:path';
import * as lib from './lib.ts';

const args = process.argv.slice(2);
const fromIdx = args.indexOf('--from');
const from = fromIdx >= 0 ? args.splice(fromIdx, 2)[1] : 'en';
const [code, name, flag] = args;

if (!/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(code || '') || !name) {
  console.error('Usage: npm run add-language -- <code> "<Language name>" <emoji flag> [--from en]');
  process.exit(1);
}

const target = path.join(lib.LANG_DIR, `${code}.json`);
if (fs.existsSync(target)) {
  console.error(`data/languages/${code}.json already exists`);
  process.exit(1);
}

const template = lib.readJSON<lib.LanguageFile>(path.join(lib.LANG_DIR, `${from}.json`));
const { countries } = lib.readJSON<{ countries: lib.CountryEntry[] }>(lib.COUNTRIES_FILE);

const names: Record<string, string[]> = {};
const missing: string[] = [];
for (const c of countries) {
  const n = lib.intlCountryName(c.code, code);
  names[c.code] = n ? [n.replace(/’/g, "'")] : [];
  if (!n) missing.push(c.code);
}

const file: lib.LanguageFile = {
  code, name, flag: flag || '🏳️', ui: template.ui, continents: template.continents, countries: names,
};
lib.writeJSON(target, file);

console.log(`✓ created data/languages/${code}.json (${countries.length - missing.length}/${countries.length} names)`);
if (missing.length) console.log(`⚠ fill these names by hand: ${missing.join(', ')}`);
console.log(`→ translate "ui" and "continents" (copied from ${from}), then run \`npm run check\` and \`npm test\` (test/i18n.test.ts lists the texts still in English).`);
