// Keyboard logic of the form components (client/ui/keys.ts): moves, type-ahead, suggestions.
import { test } from 'node:test';
import assert from 'node:assert';
import { TypeBuffer, filterSuggestions, fold, isPrintable, moveFor, moveIndex, typeAhead } from '../client/ui/keys.ts';

test('arrow keys move along both axes in a radio group, only up and down in a list', () => {
  assert.strictEqual(moveFor('ArrowRight', 'both'), 'next');
  assert.strictEqual(moveFor('ArrowLeft', 'both'), 'prev');
  assert.strictEqual(moveFor('ArrowRight', 'vertical'), null);
  assert.strictEqual(moveFor('ArrowDown', 'vertical'), 'next');
  assert.strictEqual(moveFor('ArrowUp', 'vertical'), 'prev');
  assert.strictEqual(moveFor('Home', 'both'), 'first');
  assert.strictEqual(moveFor('End', 'vertical'), 'last');
  assert.strictEqual(moveFor('PageDown', 'vertical'), 'pageNext');
  assert.strictEqual(moveFor('PageDown', 'both'), null);
  assert.strictEqual(moveFor('a', 'both'), null);
});

test('a radio group wraps around, a list stops at its ends', () => {
  assert.strictEqual(moveIndex(4, 'next', 5, true), 0);
  assert.strictEqual(moveIndex(0, 'prev', 5, true), 4);
  assert.strictEqual(moveIndex(4, 'next', 5, false), 4);
  assert.strictEqual(moveIndex(0, 'prev', 5, false), 0);
  assert.strictEqual(moveIndex(2, 'first', 5, true), 0);
  assert.strictEqual(moveIndex(2, 'last', 5, false), 4);
});

test('page keys jump ten options, without wrapping', () => {
  assert.strictEqual(moveIndex(3, 'pageNext', 40, false), 13);
  assert.strictEqual(moveIndex(35, 'pageNext', 40, false), 39);
  assert.strictEqual(moveIndex(5, 'pagePrev', 40, true), 0);
});

test('with nothing active, next starts at the top and prev at the bottom', () => {
  assert.strictEqual(moveIndex(-1, 'next', 3, false), 0);
  assert.strictEqual(moveIndex(-1, 'prev', 3, false), 2);
  assert.strictEqual(moveIndex(-1, 'next', 0, false), -1);
});

const REGIONS = ['Whole world (197)', 'Africa (54)', 'Americas (35)', 'Asia (48)', 'Europe (46)', 'Oceania (14)'];

test('type-ahead finds the next label starting with the typed text, case and accents aside', () => {
  assert.strictEqual(typeAhead(REGIONS, 'e', 0), 4);
  assert.strictEqual(typeAhead(REGIONS, 'O', 0), 5);
  assert.strictEqual(typeAhead(['Équateur', 'Erythrée'], 'e', -1), 0);
  assert.strictEqual(typeAhead(REGIONS, 'z', 0), -1);
  assert.strictEqual(typeAhead([], 'a', 0), -1);
});

test('typing the same letter again cycles through the labels with that initial', () => {
  assert.strictEqual(typeAhead(REGIONS, 'a', 0), 1);
  assert.strictEqual(typeAhead(REGIONS, 'a', 1), 2);
  assert.strictEqual(typeAhead(REGIONS, 'aa', 2), 3);
  assert.strictEqual(typeAhead(REGIONS, 'a', 3), 1);
});

test('a longer word keeps the current label while it still matches', () => {
  assert.strictEqual(typeAhead(REGIONS, 'am', 2), 2);
  assert.strictEqual(typeAhead(REGIONS, 'as', 2), 3);
});

test('typed letters form one search until a pause', () => {
  const buffer = new TypeBuffer(500);
  assert.strictEqual(buffer.push('a', 1000), 'a');
  assert.strictEqual(buffer.push('s', 1200), 'as');
  assert.strictEqual(buffer.push('e', 1900), 'e');
});

test('only single characters without a shortcut modifier start a type-ahead', () => {
  const key = (k: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) =>
    ({ key: k, ctrlKey: false, metaKey: false, altKey: false, ...mods });
  assert.ok(isPrintable(key('a')));
  assert.ok(isPrintable(key('É')));
  assert.ok(!isPrintable(key(' ')));
  assert.ok(!isPrintable(key('Enter')));
  assert.ok(!isPrintable(key('a', { ctrlKey: true })));
  assert.ok(!isPrintable(key('a', { metaKey: true })));
});

test('suggestions starting with the text come before those containing it', () => {
  const models = ['claude-opus-5-5', 'claude-haiku-5-5', 'gpt-5', 'opus-mini'];
  assert.deepStrictEqual(filterSuggestions(models, 'opus'), ['opus-mini', 'claude-opus-5-5']);
  assert.deepStrictEqual(filterSuggestions(models, '  '), models);
  assert.deepStrictEqual(filterSuggestions(models, 'HAIKU'), ['claude-haiku-5-5']);
  assert.deepStrictEqual(filterSuggestions(models, 'x'), []);
  assert.deepStrictEqual(filterSuggestions(models, '', 2), models.slice(0, 2));
});

test('folding drops case and accents only', () => {
  assert.strictEqual(fold('São Tomé'), 'sao tome');
  assert.strictEqual(fold('Ölberg-ß'), 'olberg-ß');
});
