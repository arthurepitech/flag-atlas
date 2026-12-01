// Adds a country to the library.
//
//   npm run add-country -- <ISO code> <continent> [--flag path/to/flag.svg]
//   e.g. npm run add-country -- GL americas
//
// - downloads the flag from flagcdn.com (or copies --flag),
// - adds the entry to data/countries.json,
// - fills the name in every data/languages/*.json from the system's ICU data
//   (edit the files afterwards to fix names or add accepted aliases),
// then run `npm run build-map` so the map mode knows it too.
import fs from 'node:fs';
import path from 'node:path';
import * as lib from './lib.ts';
import type { Continent } from '../shared/protocol.ts';

const args = process.argv.slice(2);
const flagIdx = args.indexOf('--flag');
const localFlag = flagIdx >= 0 ? args.splice(flagIdx, 2)[1] : null;
const code = String(args[0] || '').toUpperCase();
const continent = args[1] as Continent;

if (!/^[A-Z0-9-]{2,10}$/.test(code) || !lib.CONTINENTS.includes(continent)) {
  console.error(`Usage: npm run add-country -- <CODE> <${lib.CONTINENTS.join('|')}> [--flag file.svg]`);
  process.exit(1);
}

const db = lib.readJSON<{ countries: lib.CountryEntry[] }>(lib.COUNTRIES_FILE);
if (db.countries.some((c) => c.code === code)) {
  console.error(`${code} already exists in countries.json`);
  process.exit(1);
}

let flag: string;
if (localFlag) {
  flag = `${code.toLowerCase()}${path.extname(localFlag)}`;
  fs.copyFileSync(localFlag, path.join(lib.FLAG_DIR, flag));
} else {
  flag = await lib.downloadFlag(code);
}
console.log(`✓ flag  data/flags/${flag}`);

db.countries.push({ code, flag, continent });
db.countries.sort((a, b) => a.code.localeCompare(b.code));
lib.writeJSON(lib.COUNTRIES_FILE, db);
console.log('✓ added to data/countries.json');

for (const file of lib.languageFiles()) {
  const full = path.join(lib.LANG_DIR, file);
  const lang = lib.readJSON<lib.LanguageFile>(full);
  const name = lib.intlCountryName(code, lang.code);
  lang.countries[code] = name ? [name.replace(/’/g, "'")] : [];
  console.log(name ? `✓ ${lang.code}: ${name}` : `⚠ ${lang.code}: no automatic name — fill "${code}" in data/languages/${file}`);
  lib.writeJSON(full, lang);
}
console.log('\nNext: `npm run build-map`, `npm run check`, then restart the server.');
