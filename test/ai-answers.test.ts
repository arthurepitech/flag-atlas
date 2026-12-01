// The AI opponent's prompts and reply parsing (client/ai/answers.ts).
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { cleanAnswer, flagPrompt, nearest, parseLatLon } from '../client/ai/answers.ts';
import { load } from '../src/data/library.ts';

test('a model reply becomes a bare country name', () => {
  assert.strictEqual(cleanAnswer('  **Romania.**\nThe flag has three stripes.'), 'Romania');
  assert.strictEqual(cleanAnswer(`"Côte d'Ivoire"`), "Côte d'Ivoire");
  assert.strictEqual(cleanAnswer('\n\n'), '');
  assert.ok(cleanAnswer('x'.repeat(200)).length <= 60);
});

test("the prompt asks for the name in the player's language", () => {
  assert.match(flagPrompt('Français'), /in Français, and nothing else/);
});

test('coordinates are read from a reply, and absurd ones refused', () => {
  assert.deepStrictEqual(parseLatLon('46.8, 8.2'), { lat: 46.8, lon: 8.2 });
  assert.deepStrictEqual(parseLatLon('Latitude -14.2; longitude -51.9'), { lat: -14.2, lon: -51.9 });
  assert.deepStrictEqual(parseLatLon('About 14.2°S, 51.9°W.'), { lat: -14.2, lon: -51.9 });
  assert.strictEqual(parseLatLon('somewhere in Europe'), null);
  assert.strictEqual(parseLatLon('120, 400'), null);
});

test('a point on the globe maps to the nearest country', () => {
  const world = JSON.parse(fs.readFileSync(load().mapFile, 'utf8')) as {
    countries: { code: string; lat: number; lon: number }[];
  };
  assert.strictEqual(nearest(world.countries, 46.8, 8.2), 'CH');
  assert.strictEqual(nearest(world.countries, -25.3, 133.8), 'AU');
});
