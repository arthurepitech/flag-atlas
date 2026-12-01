// The built-in bot (pure decisions) and the opponent seats in a room (bot, AI model).
import { test, mock } from 'node:test';
import assert from 'node:assert';
import { load } from '../src/data/library.ts';
import { BOT_LEVEL_ORDER, difficultyOf, planMove, withTypo } from '../src/game/bot.ts';
import { RoomManager } from '../src/game/room-manager.ts';
import * as persistence from '../src/game/persistence.ts';

const data = load();
type Msg = any;

// Deterministic random numbers (mulberry32): the same seed always plays the same game.
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fakeSocket() {
  const sent: Msg[] = [];
  return {
    readyState: 1,
    sent,
    send(raw: string) { sent.push(JSON.parse(raw)); },
    close() { /* not needed */ },
    last(t: string): Msg { return [...sent].reverse().find((m) => m.t === t); },
  };
}

function accuracy(level: (typeof BOT_LEVEL_ORDER)[number], seed: number): number {
  const rng = seeded(seed);
  let right = 0;
  for (const country of data.countries) {
    const move = planMove({ level, country, mode: 'flags', lang: 'en', timeLeftMs: null, data, rng });
    if (move.text && data.grade(country.code, 'en', move.text).correct) right++;
  }
  return right / data.countries.length;
}

test('bot: stronger levels know more flags', () => {
  const scores = BOT_LEVEL_ORDER.map((level) => accuracy(level, 7));
  for (let i = 1; i < scores.length; i++) assert.ok(scores[i] > scores[i - 1], `${scores.join(' < ')}`);
  assert.ok(scores[0] < 0.6, `novice ${scores[0]}`);
  assert.ok(scores[3] > 0.9, `atlas ${scores[3]}`);
});

test('bot: famous flags are easier than tiny states', () => {
  assert.strictEqual(difficultyOf('FR'), 'easy');
  assert.strictEqual(difficultyOf('TV'), 'hard');
  assert.strictEqual(difficultyOf('PE'), 'medium');
});

test('bot: always answers before the timer runs out', () => {
  const rng = seeded(3);
  for (const level of BOT_LEVEL_ORDER) {
    for (const country of data.countries.slice(0, 60)) {
      const move = planMove({ level, country, mode: 'flags', lang: 'fr', timeLeftMs: 5000, data, rng });
      assert.ok(move.delayMs >= 250 && move.delayMs <= 4400, `${level} ${country.code} ${move.delayMs}`);
    }
  }
});

test('bot: wrong answers are real countries, look-alikes first', () => {
  const rng = seeded(11);
  const chad = data.countries.find((c) => c.code === 'TD')!;
  const guesses = new Map<string, number>();
  for (let i = 0; i < 400; i++) {
    const move = planMove({ level: 'novice', country: chad, mode: 'flags', lang: 'en', timeLeftMs: null, data, rng });
    if (!move.text) continue;
    const grade = data.grade('TD', 'en', move.text);
    if (grade.correct) continue;
    assert.strictEqual(grade.kind, 'other', `"${move.text}" should name another country`);
    guesses.set(move.text, (guesses.get(move.text) ?? 0) + 1);
  }
  const top = [...guesses.entries()].sort((a, b) => b[1] - a[1])[0];
  assert.ok(['Romania', 'Andorra', 'Moldova'].includes(top[0]), `most common confusion: ${top[0]}`);
});

test('bot: on the map, a wrong click lands near the right country', () => {
  const rng = seeded(5);
  const france = data.countries.find((c) => c.code === 'FR')!;
  for (let i = 0; i < 200; i++) {
    const move = planMove({ level: 'novice', country: france, mode: 'map', lang: 'en', timeLeftMs: null, data, rng });
    if (!move.pick || move.pick === 'FR') continue;
    assert.ok(data.onMap(move.pick));
    assert.ok((data.distanceKm(move.pick, 'FR') ?? Infinity) < 1500, `${move.pick} is too far`);
  }
});

test('bot: a typo changes one letter of a long name', () => {
  const rng = seeded(9);
  for (let i = 0; i < 50; i++) {
    const typo = withTypo('Switzerland', rng);
    assert.notStrictEqual(typo, 'Switzerland');
    assert.ok(Math.abs(typo.length - 'Switzerland'.length) <= 1);
  }
  assert.strictEqual(withTypo('Chad', rng), 'Chad', 'short names stay as they are');
});

test('room: a full game against the bot, which never pauses it', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const rooms = new RoomManager(data, { botDelayScale: 1 });
    const me = fakeSocket();
    rooms.handleMessage(me, { t: 'create', name: 'Arthur', lang: 'en' });
    rooms.handleMessage(me, { t: 'addBot', level: 'expert' });
    const lobby = me.last('state').room;
    const bot = lobby.players.find((p: Msg) => p.kind === 'bot');
    assert.deepStrictEqual([bot.name, bot.level, bot.connected], ['Magellan', 'expert', true]);
    assert.deepStrictEqual(lobby.options.bot, BOT_LEVEL_ORDER);

    rooms.handleMessage(me, { t: 'settings', continent: 'europe', count: 10, timer: 20 });
    rooms.handleMessage(me, { t: 'start' });
    for (let round = 0; round < 10; round++) {
      rooms.handleMessage(me, { t: 'answer', round, passed: true });
      mock.timers.tick(20_000); // longer than any thinking time
    }
    const results = me.last('state').room.results;
    assert.ok(results, 'the game reached the results');
    assert.strictEqual(results.rounds.length, 10);
    assert.ok(results.rounds.every((r: Msg) => r.answers[bot.id] && !r.answers[bot.id].timeout), 'the bot answered every flag in time');
    assert.strictEqual(results.players.find((p: Msg) => p.id === bot.id).kind, 'bot');
  } finally {
    mock.timers.reset();
  }
});

test('room: only the host adds or removes seats, and never removes itself', () => {
  const rooms = new RoomManager(data);
  const host = fakeSocket();
  const guest = fakeSocket();
  rooms.handleMessage(host, { t: 'create', name: 'Arthur', lang: 'fr' });
  const code = host.last('joined').code;
  rooms.handleMessage(guest, { t: 'join', code, name: 'Max', lang: 'de' });
  rooms.handleMessage(guest, { t: 'removePlayer', id: host.last('joined').playerId });
  assert.strictEqual(host.last('state').room.players.length, 2, 'a guest removes nobody');
  rooms.handleMessage(guest, { t: 'addBot', level: 'novice' });
  assert.strictEqual(host.last('state').room.players.length, 2, 'a guest adds nobody');
  rooms.handleMessage(host, { t: 'removePlayer', id: host.last('joined').playerId });
  assert.strictEqual(host.last('state').room.players.length, 2, 'the host stays');
  rooms.handleMessage(guest, { t: 'leave' });
  rooms.handleMessage(host, { t: 'addBot', level: 'grandmaster' });
  assert.strictEqual(host.last('state').room.players.length, 1, 'unknown level ignored');
  rooms.handleMessage(host, { t: 'addBot', level: 'atlas' });
  const bot = host.last('state').room.players.find((p: Msg) => p.kind === 'bot');
  rooms.handleMessage(host, { t: 'removePlayer', id: bot.id });
  assert.strictEqual(host.last('state').room.players.length, 1);
});

test('room: the host answers for its AI model, nobody else can', () => {
  const rooms = new RoomManager(data);
  const host = fakeSocket();
  rooms.handleMessage(host, { t: 'create', name: 'Arthur', lang: 'en' });
  rooms.handleMessage(host, { t: 'addAi', provider: 'anthropic', model: 'claude-opus-5-5', apiKey: 'sk-must-be-ignored' });
  const room = host.last('state').room;
  const ai = room.players.find((p: Msg) => p.kind === 'ai');
  assert.deepStrictEqual([ai.name, ai.provider, ai.model], ['claude-opus-5-5', 'anthropic', 'claude-opus-5-5']);
  assert.strictEqual(ai.ownerId, host.last('joined').playerId);
  assert.ok(!JSON.stringify(host.sent).includes('sk-must-be-ignored'), 'an API key never comes back');

  rooms.handleMessage(host, { t: 'settings', continent: 'europe', count: 10 });
  rooms.handleMessage(host, { t: 'start' });
  rooms.handleMessage(host, { t: 'answer', round: 0, text: 'France', as: ai.id });
  let game = host.last('state').room.game;
  assert.strictEqual(game.submitted[ai.id], true);
  assert.strictEqual(game.submitted[host.last('joined').playerId], false);

  const intruder = fakeSocket();
  rooms.handleMessage(intruder, { t: 'create', name: 'Eve', lang: 'en' });
  rooms.handleMessage(intruder, { t: 'answer', round: 0, text: 'Spain', as: ai.id });
  game = host.last('state').room.game;
  assert.strictEqual(game.index, 0, 'nothing changed for the first room');
});

test('room: the AI seat goes offline with its owner, and the game pauses', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const rooms = new RoomManager(data);
    const host = fakeSocket();
    rooms.handleMessage(host, { t: 'create', name: 'Arthur', lang: 'en' });
    rooms.handleMessage(host, { t: 'addAi', provider: 'openai', model: 'gpt-5' });
    rooms.handleMessage(host, { t: 'settings', continent: 'europe', count: 10, timer: 30 });
    rooms.handleMessage(host, { t: 'start' });
    const watcher = fakeSocket();
    rooms.handleMessage(watcher, { t: 'resume', code: host.last('joined').code, token: host.last('joined').token });
    rooms.handleClose(watcher);
    rooms.handleClose(host);
    mock.timers.tick(3000);
    const ai = persistence.snapshot(rooms.rooms)[0].players.find((p) => p.kind === 'ai');
    assert.ok(ai, 'the AI seat is saved with its kind');
    assert.strictEqual([...rooms.rooms.values()][0].game?.paused, true);
  } finally {
    mock.timers.reset();
  }
});

test('persistence: bots keep their level after a restart', () => {
  const rooms = new RoomManager(data);
  const host = fakeSocket();
  rooms.handleMessage(host, { t: 'create', name: 'Arthur', lang: 'en' });
  rooms.handleMessage(host, { t: 'addBot', level: 'casual' });
  const [restored] = persistence.restore(persistence.snapshot(rooms.rooms), data);
  const bot = [...restored.players.values()].find((p) => p.kind === 'bot');
  assert.deepStrictEqual([bot?.name, bot?.level], ['Marco', 'casual']);
});
