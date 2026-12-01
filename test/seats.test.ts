// Seats: nicknames, unique names, AI models (src/game/seats.ts), and the results' ranking.
import { test } from 'node:test';
import assert from 'node:assert';
import { aiSeatName, checkModel, checkName, isAiProvider, uniqueName } from '../src/game/seats.ts';
import { ranking } from '../client/features/ranking.ts';

test('a nickname is trimmed, its spaces collapsed, and an empty one becomes the default', () => {
  assert.deepStrictEqual(checkName('  Anne   Marie ', 'Player'), { ok: true, name: 'Anne Marie' });
  assert.deepStrictEqual(checkName('', 'Player'), { ok: true, name: 'Player' });
  assert.deepStrictEqual(checkName(undefined, 'Joueur'), { ok: true, name: 'Joueur' });
});

test('a nickname may use any alphabet, digits and a few signs', () => {
  for (const name of ['Zoë', 'José-Luis', "O'Neil", 'Ana_92', 'Jürgen', '李小龍', 'Ελένη', 'J.R.']) {
    assert.deepStrictEqual(checkName(name, 'x'), { ok: true, name }, name);
  }
});

test('markup, links, control characters and long nicknames are refused', () => {
  for (const name of ['<script>', 'a&b', 'http://x.y', 'tab\u0000', 'emoji 😀', '"quoted"', 'x'.repeat(21), 'a/b']) {
    assert.deepStrictEqual(checkName(name, 'x'), { ok: false }, name);
  }
  assert.deepStrictEqual(checkName('x'.repeat(20), 'y'), { ok: true, name: 'x'.repeat(20) });
});

test('a name already taken gets the next free number, whatever its case', () => {
  assert.strictEqual(uniqueName('Pip', []), 'Pip');
  assert.strictEqual(uniqueName('Pip', ['Pip']), 'Pip 2');
  assert.strictEqual(uniqueName('Pip', ['pip', 'Pip 2', 'Marco']), 'Pip 3');
  assert.strictEqual(uniqueName('Alex', ['Alex 2']), 'Alex');
});

test('AI seats: known providers only, model ids without spaces or markup', () => {
  assert.ok(isAiProvider('openai') && isAiProvider('openrouter'));
  assert.ok(!isAiProvider('skynet') && !isAiProvider(undefined) && !isAiProvider('__proto__'));
  assert.strictEqual(checkModel(' gpt-5 '), 'gpt-5');
  assert.strictEqual(checkModel('meta-llama/llama-4-maverick:free'), 'meta-llama/llama-4-maverick:free');
  for (const model of ['', 'two words', '<b>', 'x'.repeat(81), 42]) assert.strictEqual(checkModel(model), null, String(model));
  assert.strictEqual(aiSeatName('gpt-5'), 'gpt-5');
  assert.strictEqual(aiSeatName('m'.repeat(60)).length, 40);
});

test('the ranking puts the best first and gives equal scores the same rank', () => {
  const ranks = ranking([
    { id: 'a', correct: 4 }, { id: 'b', correct: 7 }, { id: 'c', correct: 7 }, { id: 'd', correct: 2 }, { id: 'e', correct: 4 },
  ]).map((r) => `${r.id}${r.rank}`);
  assert.deepStrictEqual(ranks, ['b1', 'c1', 'a3', 'e3', 'd5']);
  assert.deepStrictEqual(ranking([]), []);
});
