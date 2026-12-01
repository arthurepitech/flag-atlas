// Rooms from 2 to 16 seats: people, several bots of a level, several AI seats, someone dropping
// or leaving mid-game, persistence; public games listed live on the home pages, kicks, names
// and flood guards.
import { test, mock } from 'node:test';
import assert from 'node:assert';
import { load } from '../src/data/library.ts';
import { RoomManager } from '../src/game/room-manager.ts';
import { MAX_PUBLIC_LISTED, MAX_SEATS } from '../src/game/constants.ts';
import * as persistence from '../src/game/persistence.ts';

const data = load();

// Server messages are asserted field by field; `any` keeps the test code short.
type Msg = any;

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
type Sock = ReturnType<typeof fakeSocket>;

// A host, then `guests` people joining, in a room of `rooms`.
function room(rooms = new RoomManager(data), guests: string[] = [], settings: Record<string, unknown> = {}) {
  const host = fakeSocket();
  rooms.handleMessage(host, { t: 'create', name: 'Ada', lang: 'en', ...settings });
  const code = host.last('joined').code;
  const people: Sock[] = guests.map((name) => {
    const ws = fakeSocket();
    rooms.handleMessage(ws, { t: 'join', code, name, lang: 'fr' });
    return ws;
  });
  return { rooms, host, people, code, state: () => host.last('state').room };
}

const withClock = (fn: () => void): void => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try { fn(); } finally { mock.timers.reset(); }
};

test('a room takes up to 16 seats of any kind, and says so when full', () => {
  const { rooms, host, people, code, state } = room(undefined, ['Ben', 'Chloé']);
  for (const level of ['novice', 'novice', 'casual', 'expert', 'atlas']) rooms.handleMessage(host, { t: 'addBot', level });
  for (let i = 0; i < 4; i++) rooms.handleMessage(host, { t: 'addAi', provider: 'openai', model: `gpt-model-${i}` });
  for (let i = state().players.length; i < MAX_SEATS; i++) rooms.handleMessage(host, { t: 'addBot', level: 'atlas' });
  assert.strictEqual(state().players.length, MAX_SEATS);
  assert.strictEqual(state().maxPlayers, MAX_SEATS);

  rooms.handleMessage(host, { t: 'addBot', level: 'novice' });
  assert.strictEqual(host.last('error').key, 'error.seatsFull');
  rooms.handleMessage(host, { t: 'addAi', provider: 'gemini', model: 'gemini-2.5-pro' });
  assert.strictEqual(host.last('error').key, 'error.seatsFull');
  const late = fakeSocket();
  rooms.handleMessage(late, { t: 'join', code, name: 'Zed', lang: 'en' });
  assert.strictEqual(late.last('error').key, 'error.roomFull');
  assert.strictEqual(people.length, 2);
});

test('several bots of one level get their own names and each answers every flag', () => withClock(() => {
  const { rooms, host, state } = room(new RoomManager(data, { botDelayScale: 1 }));
  for (let i = 0; i < 3; i++) rooms.handleMessage(host, { t: 'addBot', level: 'novice' });
  rooms.handleMessage(host, { t: 'addBot', level: 'atlas' });
  const bots = state().players.filter((p: Msg) => p.kind === 'bot');
  assert.deepStrictEqual(bots.map((b: Msg) => b.name), ['Pip', 'Pip 2', 'Pip 3', 'Atlas']);

  rooms.handleMessage(host, { t: 'settings', continent: 'europe', count: 10, timer: 30 });
  rooms.handleMessage(host, { t: 'start' });
  for (let round = 0; round < 10; round++) {
    rooms.handleMessage(host, { t: 'answer', round, passed: true });
    mock.timers.tick(30_000);
  }
  const results = state().results;
  assert.strictEqual(results.players.length, 5);
  for (const r of results.rounds) for (const b of bots) assert.ok(r.answers[b.id] && !r.answers[b.id].timeout, `${b.name} answered`);
}));

test('a game of 5 seats goes round after round once everyone answered', () => {
  const { rooms, host, people, state } = room(undefined, ['Ben', 'Chloé']);
  rooms.handleMessage(host, { t: 'addAi', provider: 'anthropic', model: 'claude-opus-5-5' });
  rooms.handleMessage(host, { t: 'addAi', provider: 'openrouter', model: 'google/gemini-2.5-pro' });
  rooms.handleMessage(host, { t: 'settings', continent: 'europe', count: 10 });
  rooms.handleMessage(host, { t: 'start' });
  const ai = state().players.filter((p: Msg) => p.kind === 'ai');
  assert.strictEqual(state().players.length, 5);

  rooms.handleMessage(host, { t: 'answer', round: 0, text: 'France' });
  rooms.handleMessage(people[0]!, { t: 'answer', round: 0, text: 'Espagne' });
  rooms.handleMessage(host, { t: 'answer', round: 0, text: 'Italy', as: ai[0].id });
  assert.strictEqual(state().game.index, 0, 'waits for the others');
  assert.deepStrictEqual(Object.values(state().game.submitted).filter(Boolean).length, 3);
  rooms.handleMessage(people[1]!, { t: 'answer', round: 0, text: 'Portugal' });
  rooms.handleMessage(host, { t: 'answer', round: 0, passed: true, as: ai[1].id });
  assert.strictEqual(state().game.index, 1, 'all five answered: next flag');
});

test('a 16 seat game reaches its results with an answer for every seat', () => withClock(() => {
  const { rooms, host, state } = room(new RoomManager(data, { botDelayScale: 1 }));
  for (let i = 1; i < MAX_SEATS; i++) rooms.handleMessage(host, { t: 'addBot', level: i % 2 ? 'casual' : 'expert' });
  rooms.handleMessage(host, { t: 'settings', continent: 'africa', count: 10, timer: 10 });
  rooms.handleMessage(host, { t: 'start' });
  for (let round = 0; round < 10; round++) mock.timers.tick(11_000); // the host never answers
  const results = state().results;
  assert.strictEqual(results.players.length, MAX_SEATS);
  assert.strictEqual(new Set(results.players.map((p: Msg) => p.name)).size, MAX_SEATS, 'unique names');
  for (const r of results.rounds) assert.strictEqual(Object.keys(r.answers).length, MAX_SEATS);
}));

test('AI seats: one per provider and model, driven by the host only', () => {
  const { rooms, host, people, state } = room(undefined, ['Ben']);
  rooms.handleMessage(host, { t: 'addAi', provider: 'openai', model: 'gpt-5' });
  rooms.handleMessage(host, { t: 'addAi', provider: 'openai', model: 'gpt-5' });
  assert.strictEqual(host.last('error').key, 'error.aiTaken');
  rooms.handleMessage(host, { t: 'addAi', provider: 'openrouter', model: 'openai/gpt-5' });
  rooms.handleMessage(host, { t: 'addAi', provider: 'skynet', model: 'x' });
  rooms.handleMessage(host, { t: 'addAi', provider: 'gemini', model: '<img src=x>' });
  rooms.handleMessage(people[0]!, { t: 'addAi', provider: 'gemini', model: 'gemini-2.5-pro' });
  const ai = state().players.filter((p: Msg) => p.kind === 'ai');
  assert.deepStrictEqual(ai.map((p: Msg) => `${p.provider}:${p.model}`), ['openai:gpt-5', 'openrouter:openai/gpt-5']);
  assert.ok(ai.every((p: Msg) => p.ownerId === host.last('joined').playerId));

  rooms.handleMessage(host, { t: 'settings', continent: 'europe', count: 10 });
  rooms.handleMessage(host, { t: 'start' });
  rooms.handleMessage(people[0]!, { t: 'answer', round: 0, text: 'France', as: ai[0].id });
  assert.strictEqual(state().game.submitted[ai[0].id], false, "a guest cannot answer for the host's model");
  rooms.handleMessage(host, { t: 'answer', round: 0, text: 'France', as: 'no-such-seat' });
  rooms.handleMessage(host, { t: 'answer', round: 0, text: 'France', as: ai[0].id });
  rooms.handleMessage(host, { t: 'answer', round: 0, text: 'Spain', as: ai[1].id });
  assert.ok(state().game.submitted[ai[0].id] && state().game.submitted[ai[1].id]);
});

test('a person dropping mid-round pauses everyone after 2 s; answers already given are kept', () => withClock(() => {
  const { rooms, host, people, code, state } = room(undefined, ['Ben', 'Chloé']);
  rooms.handleMessage(host, { t: 'settings', continent: 'europe', count: 10, timer: 20 });
  rooms.handleMessage(host, { t: 'start' });
  rooms.handleMessage(host, { t: 'answer', round: 0, text: 'France' });
  const chloe = people[1]!;
  const { token } = chloe.last('joined');
  rooms.handleClose(chloe);
  mock.timers.tick(1500);
  assert.strictEqual(state().game.paused, false, 'a quick refresh does not pause');
  mock.timers.tick(1000);
  assert.strictEqual(state().game.paused, true);
  rooms.handleMessage(people[0]!, { t: 'answer', round: 0, text: 'Italie' });
  mock.timers.tick(60_000);
  assert.strictEqual(state().game.index, 0, 'no flag skipped while she is away');

  const back = fakeSocket();
  rooms.handleMessage(back, { t: 'resume', code, token });
  assert.strictEqual(state().game.paused, false);
  assert.deepStrictEqual(Object.values(state().game.submitted), [true, true, false], 'the answers given are kept');
  rooms.handleMessage(back, { t: 'answer', round: 0, text: 'Portugal' });
  assert.strictEqual(state().game.index, 1);
}));

test('someone leaving mid-game: the others play on, without them in the results', () => {
  const { rooms, host, people, state } = room(undefined, ['Ben', 'Chloé']);
  rooms.handleMessage(host, { t: 'settings', continent: 'europe', count: 10 });
  rooms.handleMessage(host, { t: 'start' });
  rooms.handleMessage(host, { t: 'answer', round: 0, text: 'France' });
  rooms.handleMessage(people[0]!, { t: 'answer', round: 0, text: 'France' });
  rooms.handleMessage(people[1]!, { t: 'leave' });
  assert.strictEqual(state().phase, 'playing');
  assert.strictEqual(state().game.index, 1, 'the round only waited for her: it ends');
  assert.deepStrictEqual(state().players.map((p: Msg) => p.name), ['Ada', 'Ben']);
  rooms.handleMessage(host, { t: 'stop' });
  assert.deepStrictEqual(state().results.players.map((p: Msg) => p.name), ['Ada', 'Ben']);
});

test('the last opponent leaving ends the game, with them in the results', () => {
  const { rooms, host, people, state } = room(undefined, ['Ben']);
  rooms.handleMessage(host, { t: 'settings', continent: 'europe', count: 10 });
  rooms.handleMessage(host, { t: 'start' });
  rooms.handleMessage(people[0]!, { t: 'leave' });
  assert.strictEqual(state().phase, 'results');
  assert.deepStrictEqual(state().results.players.map((p: Msg) => p.name), ['Ada', 'Ben']);
});

test('a room of many seats survives a restart, names, levels and models included', () => {
  const first = room(undefined, ['Ben']);
  first.rooms.handleMessage(first.host, { t: 'addBot', level: 'novice' });
  first.rooms.handleMessage(first.host, { t: 'addBot', level: 'novice' });
  first.rooms.handleMessage(first.host, { t: 'addAi', provider: 'gemini', model: 'gemini-2.5-flash' });
  first.rooms.handleMessage(first.host, { t: 'settings', continent: 'europe', count: 10, visibility: 'public' });
  first.rooms.handleMessage(first.host, { t: 'start' });
  first.rooms.handleMessage(first.host, { t: 'answer', round: 0, text: 'France' });

  const [restored] = persistence.restore(JSON.parse(JSON.stringify(persistence.snapshot(first.rooms.rooms))), data);
  assert.ok(restored);
  const seats = [...restored.players.values()];
  assert.deepStrictEqual(seats.map((p) => p.name), ['Ada', 'Ben', 'Pip', 'Pip 2', 'gemini-2.5-flash']);
  assert.deepStrictEqual(seats.map((p) => p.kind), ['human', 'human', 'bot', 'bot', 'ai']);
  assert.deepStrictEqual([seats[4]?.provider, seats[4]?.model], ['gemini', 'gemini-2.5-flash']);
  assert.strictEqual(restored.settings.visibility, 'public');
  assert.strictEqual(restored.game?.paused, true, 'waits for everyone');
  assert.ok(restored.game?.answers[0]?.[first.host.last('joined').playerId], 'the answer given is kept');
});

// ---- public games -----------------------------------------------------------------------

const listOf = (ws: Sock): Msg[] => ws.last('publicGames').games;

test('public games are listed on the home pages, private ones never', () => {
  const rooms = new RoomManager(data);
  const home = fakeSocket();
  rooms.handleMessage(home, { t: 'watchPublic' });
  assert.deepStrictEqual(listOf(home), []);
  room(rooms, [], { visibility: 'private' });
  const open = room(rooms, [], { visibility: 'public' });
  const games = listOf(home);
  assert.strictEqual(games.length, 1);
  assert.deepStrictEqual(Object.keys(games[0]).sort(), ['code', 'continent', 'count', 'host', 'mode', 'players', 'seats', 'timer']);
  assert.deepStrictEqual([games[0].code, games[0].host, games[0].players, games[0].seats], [open.code, 'Ada', 1, MAX_SEATS]);
  assert.ok(!JSON.stringify(home.sent).includes(open.host.last('joined').token), 'no token');
  assert.ok(!JSON.stringify(home.sent).includes(open.host.last('joined').playerId), 'no player id');
});

test('the list follows every change live: joins, settings, private, start, full', () => {
  const rooms = new RoomManager(data);
  const home = fakeSocket();
  rooms.handleMessage(home, { t: 'watchPublic' });
  const open = room(rooms, ['Ben'], { visibility: 'public' });
  assert.strictEqual(listOf(home)[0].players, 2);
  open.rooms.handleMessage(open.host, { t: 'settings', mode: 'map', timer: 30 });
  assert.deepStrictEqual([listOf(home)[0].mode, listOf(home)[0].timer], ['map', 30]);
  open.rooms.handleMessage(open.host, { t: 'settings', visibility: 'private' });
  assert.deepStrictEqual(listOf(home), [], 'made private');
  open.rooms.handleMessage(open.host, { t: 'settings', visibility: 'public' });
  assert.strictEqual(listOf(home).length, 1);
  open.rooms.handleMessage(open.host, { t: 'start' });
  assert.deepStrictEqual(listOf(home), [], 'no joining mid-game');

  const full = room(rooms, [], { visibility: 'public' });
  for (let i = 1; i < MAX_SEATS; i++) full.rooms.handleMessage(full.host, { t: 'addBot', level: 'novice' });
  assert.deepStrictEqual(listOf(home), [], 'full');
  const sends = home.sent.length;
  open.rooms.handleMessage(open.host, { t: 'answer', round: 0, text: 'France' });
  assert.strictEqual(home.sent.length, sends, 'nothing sent when the list did not change');
  rooms.handleMessage(home, { t: 'unwatchPublic' });
  full.rooms.handleMessage(full.host, { t: 'removePlayer', id: full.state().players[1].id });
  assert.strictEqual(home.sent.length, sends, 'a closed home page hears nothing');
});

test('asking for the list again on the same connection sends nothing more', () => {
  const rooms = new RoomManager(data);
  const home = fakeSocket();
  for (let i = 0; i < 5; i++) rooms.handleMessage(home, { t: 'watchPublic' });
  assert.strictEqual(home.sent.filter((m: Msg) => m.t === 'publicGames').length, 1);
});

test('a public game whose host is offline is not listed', () => {
  const rooms = new RoomManager(data);
  const home = fakeSocket();
  rooms.handleMessage(home, { t: 'watchPublic' });
  const open = room(rooms, [], { visibility: 'public' });
  rooms.handleClose(open.host);
  assert.deepStrictEqual(listOf(home), []);
});

test(`at most ${MAX_PUBLIC_LISTED} public games are listed, the newest first`, () => withClock(() => {
  const rooms = new RoomManager(data);
  const codes: string[] = [];
  for (let i = 0; i < MAX_PUBLIC_LISTED + 5; i++) {
    mock.timers.tick(10);
    codes.push(room(rooms, [], { visibility: 'public' }).code);
  }
  const home = fakeSocket();
  rooms.handleMessage(home, { t: 'watchPublic' });
  assert.strictEqual(listOf(home).length, MAX_PUBLIC_LISTED);
  assert.strictEqual(listOf(home)[0].code, codes.at(-1));
}));

test('the host removes a person from the lobby, who is told so', () => {
  const rooms = new RoomManager(data);
  const home = fakeSocket();
  rooms.handleMessage(home, { t: 'watchPublic' });
  const open = room(rooms, ['Ben', 'Chloé'], { visibility: 'public' });
  const ben = open.state().players.find((p: Msg) => p.name === 'Ben');
  rooms.handleMessage(open.people[1]!, { t: 'removePlayer', id: ben.id });
  assert.strictEqual(open.state().players.length, 3, 'only the host removes');
  rooms.handleMessage(open.host, { t: 'removePlayer', id: ben.id });
  assert.ok(open.people[0]!.last('kicked'));
  assert.deepStrictEqual(open.state().players.map((p: Msg) => p.name), ['Ada', 'Chloé']);
  assert.strictEqual(listOf(home)[0].players, 2);
  const stateCount = open.people[0]!.sent.filter((m: Msg) => m.t === 'state').length;
  rooms.handleMessage(open.host, { t: 'settings', timer: 10 });
  assert.strictEqual(open.people[0]!.sent.filter((m: Msg) => m.t === 'state').length, stateCount, 'no more room updates');
  rooms.handleMessage(open.people[0]!, { t: 'answer', round: 0, text: 'x' });
  assert.strictEqual(open.state().players.length, 2);
});

test('nicknames are checked and made unique in the room', () => {
  const rooms = new RoomManager(data);
  const bad = fakeSocket();
  rooms.handleMessage(bad, { t: 'create', name: '<img src=x onerror=alert(1)>', lang: 'en' });
  assert.strictEqual(bad.last('error').key, 'error.badName');
  assert.strictEqual(rooms.rooms.size, 0);
  const { code, state } = room(rooms);
  for (const name of ['  Ada ', 'ada', 'Zoë']) rooms.handleMessage(fakeSocket(), { t: 'join', code, name, lang: 'en' });
  assert.deepStrictEqual(state().players.map((p: Msg) => p.name), ['Ada', 'Ada 2', 'ada 3', 'Zoë']);
  const long = fakeSocket();
  rooms.handleMessage(long, { t: 'join', code, name: 'x'.repeat(30), lang: 'en' });
  assert.strictEqual(long.last('error').key, 'error.badName');
  const anonymous = fakeSocket();
  rooms.handleMessage(anonymous, { t: 'join', code, name: '', lang: 'fr' });
  assert.strictEqual(state().players.at(-1).name, 'Joueur');
});

test('joins are limited per connection and per minute', () => withClock(() => {
  const rooms = new RoomManager(data);
  const prober = fakeSocket();
  for (let i = 0; i < 10; i++) rooms.handleMessage(prober, { t: 'join', code: `ZZ${String.fromCharCode(65 + i)}A`, name: 'x', lang: 'en' });
  assert.strictEqual(prober.last('error').key, 'error.roomNotFound');
  rooms.handleMessage(prober, { t: 'join', code: 'ZZZZ', name: 'x', lang: 'en' });
  assert.strictEqual(prober.last('error').key, 'error.tooMany');
  mock.timers.tick(61_000);
  rooms.handleMessage(prober, { t: 'join', code: 'ZZZZ', name: 'x', lang: 'en' });
  assert.strictEqual(prober.last('error').key, 'error.roomNotFound', 'allowed again a minute later');
}));
