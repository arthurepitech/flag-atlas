// Interface texts: every language carries the same keys and placeholders as English, the static
// page shell only names keys that exist, and the grading examples of the "How it's built" page
// are graded the way that page says, in every language.
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import * as lib from '../scripts/lib.ts';
import { load } from '../src/data/library.ts';

const languages = lib.languageFiles().map((file) => lib.readJSON<lib.LanguageFile>(path.join(lib.LANG_DIR, file)));
const english = languages.find((l) => l.code === 'en') ?? assert.fail('data/languages/en.json is the reference language');

test('a complete translation has no problem', () => {
  const reference = { waitingFor: 'Waiting for {name}…', answersCount: '{n} flags' };
  assert.deepStrictEqual(lib.uiTextProblems(reference, { waitingFor: 'En attente de {name}…', answersCount: '{n} drapeaux' }), []);
});

test('missing and unknown keys are reported', () => {
  const problems = lib.uiTextProblems({ yes: 'Yes', no: 'No' }, { yes: 'Oui', no: '', maybe: 'Peut-être' });
  assert.deepStrictEqual(problems, ['missing ui text "no"', 'ui text "maybe" is not in the reference language']);
});

test('a translation must keep every placeholder and add none', () => {
  const problems = lib.uiTextProblems({ fbWrong: 'Wrong, it was {name}' }, { fbWrong: 'Raté, c’était {country}' });
  assert.deepStrictEqual(problems, ['ui text "fbWrong" has an unknown placeholder {country}', 'ui text "fbWrong" lacks the placeholder {name}']);
});

test('a singular variant may drop a placeholder but not add one', () => {
  const reference = { remaining: '{n} left' };
  assert.deepStrictEqual(lib.uiTextProblems(reference, { remaining: '{n} restants', remainingOne: 'un seul restant' }), []);
  assert.deepStrictEqual(lib.uiTextProblems(reference, { remaining: '{n} restants', remainingOne: '{n} restant {name}' }),
    ['ui text "remainingOne" has an unknown placeholder {name}']);
  assert.deepStrictEqual(lib.uiTextProblems(reference, { remaining: '{n} restants', strayOne: 'x' }),
    ['ui text "strayOne" is not in the reference language']);
});

test('every language has the interface texts of English, with the same placeholders', () => {
  assert.ok(languages.length >= 3);
  for (const lang of languages) {
    assert.deepStrictEqual(lib.uiTextProblems(english.ui, lang.ui), [], `data/languages/${lang.code}.json`);
  }
});

// Texts that really are the same as in English: names and units in every language, then words a
// language shares with English. Any other text equal to English was left untranslated, e.g. by
// `npm run add-language`, which copies the English texts.
const SAME_EVERYWHERE = ['appTitle', 'levelAtlas', 'kmAway', 'secondsShort'];
const SAME_AS_ENGLISH: Record<string, string[]> = {
  en: Object.keys(english.ui),
  fr: ['levelExpert', 'siteNav', 'about.archTitle', 'about.archBot', 'about.levelsBot'],
  de: ['region', 'offline', 'about.archBrowser', 'about.archServer', 'about.archBot', 'about.levelsBot'],
};

test('every interface text is translated', () => {
  for (const { code, ui } of languages) {
    const allowed = new Set([...SAME_EVERYWHERE, ...SAME_AS_ENGLISH[code] ?? []]);
    const untranslated = Object.keys(english.ui).filter((key) => ui[key] === english.ui[key] && !allowed.has(key));
    assert.deepStrictEqual(untranslated, [], `data/languages/${code}.json: still in English`);
  }
});

test('the static page shell only uses keys that exist', () => {
  const html = fs.readFileSync(path.join(import.meta.dirname, '..', 'client', 'index.html'), 'utf8');
  const keys = [...html.matchAll(/data-i18n(?:-label|-title)?="([^"]+)"/g)].map((m) => m[1] ?? '');
  assert.ok(keys.length >= 3, 'the shell marks its texts');
  for (const key of keys) assert.ok(Object.hasOwn(english.ui, key), `client/index.html uses "${key}"`);
});

test('the grading examples of the architecture page are graded as the page says', () => {
  const data = load();
  for (const { code, ui } of languages) {
    const grade = (typed: string) => data.grade('SK', code, typed);
    for (const typed of (ui['about.gradeExactTyped'] ?? '').split(', ')) {
      assert.deepStrictEqual(grade(typed), { correct: true, kind: 'exact' }, `${code}: ${typed}`);
    }
    assert.deepStrictEqual(grade(ui['about.gradeTypoTyped'] ?? ''), { correct: true, kind: 'typo' }, `${code}: typo`);
    assert.deepStrictEqual(grade(ui['about.gradeSpellingTyped'] ?? ''), { correct: false, kind: 'spelling' }, `${code}: spelling`);
    assert.deepStrictEqual(grade(ui['about.gradeOtherTyped'] ?? ''), { correct: false, kind: 'other', other: 'SI' }, `${code}: other`);
  }
});
