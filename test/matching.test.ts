// Answer grading: accents never count, typos are accepted but flagged, and wrong
// answers are told apart (spelling mistake vs another country vs unrelated).
import { test } from 'node:test';
import assert from 'node:assert';
import { load } from '../src/data/library.ts';

const data = load();

const cases = [
  // [country, lang, answer, expected kind]
  ['DE', 'fr', 'allemagne', 'exact'],
  ['DE', 'de', 'DEUTSCHLAND', 'exact'],
  ['BR', 'fr', 'Bresil', 'exact'],
  ['CI', 'de', 'Elfenbeinkuste', 'exact'],
  ['CI', 'de', 'Elfenbeinkueste', 'exact'],
  ['TR', 'de', 'Tuerkei', 'exact'],
  ['GB', 'de', 'Grossbritannien', 'exact'],
  ['NL', 'fr', 'les pays-bas', 'exact'],
  ['LC', 'de', 'St. Lucia', 'exact'],
  ['US', 'fr', 'etats unis', 'exact'],
  ['SK', 'fr', 'slovaqie', 'typo'],
  ['CH', 'de', 'schweitz', 'typo'],
  ['GQ', 'de', 'Aquatorialguinea', 'exact'],
  ['NG', 'fr', 'nigéria', 'exact'],
  ['NE', 'fr', 'Nigeria', 'other'],
  ['SK', 'fr', 'Slovénie', 'other'],
  ['AT', 'fr', 'Australie', 'other'],
  ['IR', 'fr', 'Irak', 'other'],
  ['CD', 'fr', 'Congo', 'other'],
  ['KZ', 'fr', 'Kazakstaan', 'typo'],
  ['KG', 'fr', 'Kirgistn', 'spelling'],
  ['AZ', 'de', 'Aserbeitschahn', 'spelling'],
  ['ME', 'fr', 'France', 'other'],
  ['ME', 'fr', 'zzzz', 'wrong'],
  ['ME', 'fr', 'Bonjour', 'wrong'],
];

for (const [code, lang, answer, kind] of cases) {
  test(`${lang} ${code}: "${answer}" → ${kind}`, () => {
    const g = data.grade(code, lang, answer);
    assert.strictEqual(g.kind, kind);
    assert.strictEqual(g.correct, kind === 'exact' || kind === 'typo');
  });
}
