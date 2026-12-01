// Unit tests for RoomManager: timer, live feedback, resuming a seat, persistence.
import { test, mock } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { load } from '../src/data/library.ts';
import { RoomManager } from '../src/game/room-manager.ts';
import { createStore } from '../src/infra/store.ts';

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

// Two players in a started game with the given settings.
function startedGame(settings: Record<string, unknown>, rooms = new RoomManager(data)) {
  const a = fakeSocket();
  const b = fakeSocket();
  rooms.handleMessage(a, { t: 'create', name: 'Arthur', lang: 'fr' });
  const code = a.last('joined').code;
  rooms.handleMessage(b, { t: 'join', code, name: 'Max', lang: 'de' });
  rooms.handleMessage(a, { t: 'settings', continent: 'europe', count: 10, ...settings });
  rooms.handleMessage(a, { t: 'start' });
  return { rooms, a, b, code, state: () => a.last('state').room };
}

test('timer: unanswered players time out and the game moves on', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { rooms, a, b, state } = startedGame({ timer: 10 });
    assert.strictEqual(state().settings.timer, 10);
    assert.ok(state().game.remainingMs > 9000);

    rooms.handleMessage(a, { t: 'answer', round: 0, text: 'France' });
    mock.timers.tick(10_500);
    assert.strictEqual(state().game.index, 1, 'next flag after time is up');
    assert.ok(state().game.remainingMs > 9000, 'fresh timer for the next flag');

    rooms.handleMessage(b, { t: 'answer', round: 0, text: 'too late' });
    assert.strictEqual(state().game.index, 1, 'late answer for the old flag is ignored');

    rooms.handleMessage(a, { t: 'stop' });
    const round0 = state().results.rounds[0];
    assert.strictEqual(round0.answers[b.last('joined').playerId].timeout, true);
  } finally {
    mock.timers.reset();
  }
});

test('a player losing the connection pauses the game until they are back', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { rooms, b, code, state } = startedGame({ timer: 10 });
    const token = b.last('joined').token;
    rooms.handleClose(b);            // Max's connection drops at t=0
    mock.timers.tick(1000);
    assert.strictEqual(state().game.paused, false, 'a quick refresh does not pause');
    mock.timers.tick(1500);
    assert.strictEqual(state().game.paused, true, 'paused after 2 s offline');
    assert.ok(state().game.pausedRemainingMs >= 7400, 'time left is kept');

    mock.timers.tick(120_000);        // long outage
    assert.strictEqual(state().game.index, 0, 'no flag skipped during the pause');

    const back = fakeSocket();
    rooms.handleMessage(back, { t: 'resume', code, token });
    const room = state();
    assert.strictEqual(room.game.paused, false, 'resumes when Max is back');
    assert.ok(room.game.remainingMs >= 7400 && room.game.remainingMs <= 8000, 'with the time that was left');
  } finally {
    mock.timers.reset();
  }
});

test('a remembered session does not steal a seat that is in use', () => {
  const { rooms, a, code } = startedGame({});
  const { token } = a.last('joined');
  const secondTab = fakeSocket();
  rooms.handleMessage(secondTab, { t: 'resume', code, token, soft: true });
  assert.strictEqual(secondTab.last('resumeFailed').reason, 'inUse');
  rooms.handleClose(a);
  rooms.handleMessage(secondTab, { t: 'resume', code, token, soft: true });
  assert.ok(secondTab.last('state'), 'but it takes the seat back once the player is offline');
});

test('live feedback goes only to the player who answered', () => {
  const { rooms, a, b, state } = startedGame({ feedback: 'live' });
  const flag = state().game.flag;
  rooms.handleMessage(a, { t: 'answer', round: 0, text: 'zzzzzzzz' });
  const fb = a.last('feedback');
  assert.ok(fb, 'answering player gets feedback');
  assert.strictEqual(fb.correct, false);
  assert.strictEqual(fb.kind, 'wrong');
  assert.ok(fb.name.length > 1, 'expected name is given');
  assert.strictEqual(b.last('feedback'), undefined, 'other player gets nothing');
  assert.strictEqual(state().game.flag, flag, 'still waiting for the other player');
});

test('feedback "end" sends nothing during the game', () => {
  const { rooms, a } = startedGame({ feedback: 'end' });
  rooms.handleMessage(a, { t: 'answer', round: 0, text: 'zzzz' });
  assert.strictEqual(a.last('feedback'), undefined);
});

test('a running game can be resumed from another device with the code', () => {
  const { rooms, b, code, state } = startedGame({});
  rooms.handleClose(b); // Max's phone dies
  const newPhone = fakeSocket();
  rooms.handleMessage(newPhone, { t: 'join', code, name: 'max', lang: 'de' });
  assert.ok(newPhone.last('joined'), 'seat taken back');
  assert.strictEqual(newPhone.last('joined').playerId, state().players.find((p: Msg) => p.name === 'max').id);
  assert.ok(state().players.every((p: Msg) => p.connected));

  const stranger = fakeSocket();
  rooms.handleMessage(stranger, { t: 'join', code, name: 'Eve', lang: 'en' });
  assert.strictEqual(stranger.last('error').key, 'error.gameInProgress');
});

test('games survive a server restart', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flag-atlas-'));
  const { rooms, a, b, code } = startedGame({ timer: 20 }, new RoomManager(data, { store: createStore(dir) }));
  rooms.handleMessage(a, { t: 'answer', round: 0, text: 'France' });
  const { token, playerId } = a.last('joined');
  const tokenB = b.last('joined').token;
  rooms.flush();

  const restarted = new RoomManager(data, { store: createStore(dir) });
  const backA = fakeSocket();
  restarted.handleMessage(backA, { t: 'resume', code, token });
  let room = backA.last('state').room;
  assert.strictEqual(room.phase, 'playing');
  assert.strictEqual(room.game.index, 0);
  assert.strictEqual(room.game.submitted[playerId], true, 'answer kept');
  assert.strictEqual(room.game.paused, true, 'waits for both players after a restart');

  restarted.handleMessage(fakeSocket(), { t: 'resume', code, token: tokenB });
  room = backA.last('state').room;
  assert.strictEqual(room.game.paused, false);
  assert.ok(room.game.remainingMs > 19000, 'fresh timer once both are back');
  restarted.flush();
  fs.rmSync(dir, { recursive: true });
});

test('map mode: players place the named country, wrong picks get the distance', () => {
  const { rooms, a, b, state } = startedGame({ mode: 'map', feedback: 'live' });
  const g = state().game;
  assert.strictEqual(g.flag, null, 'no flag shown in map mode');
  assert.ok(g.target, 'target country code is sent');

  rooms.handleMessage(a, { t: 'answer', round: 0, pick: g.target });
  assert.strictEqual(a.last('feedback').correct, true);

  const wrong = g.target === 'FR' ? 'DE' : 'FR';
  rooms.handleMessage(b, { t: 'answer', round: 0, pick: wrong });
  const fb = b.last('feedback');
  assert.strictEqual(fb.correct, false);
  assert.strictEqual(fb.pick, wrong);
  assert.ok(fb.km > 0, 'distance in km');
  assert.strictEqual(state().game.index, 1);

  rooms.handleMessage(a, { t: 'stop' });
  const round = state().results.rounds[0];
  assert.strictEqual(round.answers[b.last('joined').playerId].km, fb.km);
});

test('map mode ignores picks that are not countries', () => {
  const { rooms, a, state } = startedGame({ mode: 'map' });
  rooms.handleMessage(a, { t: 'answer', round: 0, pick: '<script>' });
  rooms.handleMessage(a, { t: 'stop' });
  const answer = state().results.rounds[0].answers[a.last('joined').playerId];
  assert.strictEqual(answer.passed, true);
  assert.strictEqual(answer.correct, false);
});

test('replay mistakes starts a new game with only the countries someone missed', () => {
  const { rooms, a, b, state } = startedGame({ count: 10 });
  const firstFile = rooms.flagFileFor(state().game.flag.split('/')[2], 0);
  rooms.handleMessage(a, { t: 'answer', round: 0, text: 'zzzz' });   // wrong
  rooms.handleMessage(b, { t: 'answer', round: 0, passed: true });
  rooms.handleMessage(a, { t: 'stop' });
  const results = state().results;
  assert.ok(results.id, 'results have an id for the history');

  rooms.handleMessage(b, { t: 'replay' });
  const g = state().game;
  assert.strictEqual(state().phase, 'playing');
  assert.strictEqual(g.total, 1, 'only the missed country');
  assert.strictEqual(rooms.flagFileFor(g.flag.split('/')[2], 0), firstFile, 'same country');
  assert.strictEqual(g.replay, true);
});

test('replay is refused when there were no mistakes', () => {
  const { rooms, a, state } = startedGame({ count: 10 });
  rooms.handleMessage(a, { t: 'stop' }); // nothing answered -> no rounds, nothing to replay
  rooms.handleMessage(a, { t: 'replay' });
  assert.strictEqual(a.last('error').key, 'error.noMistakes');
  assert.strictEqual(state().phase, 'results');
});

test('prototype keys are never accepted as a language', () => {
  const rooms = new RoomManager(data);
  for (const lang of ['__proto__', 'constructor', 'hasOwnProperty', 'toString']) {
    const ws = fakeSocket();
    rooms.handleMessage(ws, { t: 'create', name: 'x', lang });
    assert.strictEqual(ws.last('error')?.key, 'error.generic', lang);
  }
  assert.strictEqual(rooms.rooms.size, 0, 'no half-created room left behind');
});

test('in-game flag URLs do not reveal the country and only allow current/next', () => {
  const { rooms, a, state } = startedGame({ count: 10 });
  const g = state().game;
  assert.match(g.flag, /^\/g\/[a-f0-9]+\/0$/);
  assert.ok(!/[A-Za-z]{2}\.svg/.test(g.flag + g.next), 'no country code in URLs');
  const gameId = g.flag.split('/')[2];
  assert.ok(rooms.flagFileFor(gameId, 0));
  assert.ok(rooms.flagFileFor(gameId, 1), 'next flag can be preloaded');
  assert.strictEqual(rooms.flagFileFor(gameId, 2), null, 'but not further ahead');
  assert.strictEqual(rooms.flagFileFor('nope', 0), null);
  rooms.handleMessage(a, { t: 'stop' });
  assert.strictEqual(rooms.flagFileFor(gameId, 0), null, 'nothing served after the game');
});

test('taking over an offline seat requires the same name', () => {
  const { rooms, b, code } = startedGame({});
  rooms.handleClose(b);
  const intruder = fakeSocket();
  rooms.handleMessage(intruder, { t: 'join', code, name: 'Eve', lang: 'en' });
  assert.strictEqual(intruder.last('error').key, 'error.gameInProgress');
  assert.strictEqual(intruder.last('joined'), undefined);
});

test('a leave sent from a fresh socket (queued offline) still finds the player', () => {
  const { rooms, a, b, code } = startedGame({});
  const { token } = a.last('joined');
  rooms.handleClose(a);
  rooms.handleMessage(fakeSocket(), { t: 'leave', code, token });
  const seenByB = b.last('state').room;
  assert.strictEqual(seenByB.phase, 'results', 'the game ended for the opponent');
  assert.strictEqual(seenByB.players.length, 1);
});

test('a round that starts while a player is offline is paused at once', () => {
  const { rooms, a, b, state } = startedGame({ timer: 10 });
  rooms.handleMessage(b, { t: 'answer', round: 0, text: 'x' });
  rooms.handleClose(b);                                   // B answered then dropped
  rooms.handleMessage(a, { t: 'answer', round: 0, text: 'y' }); // round 1 starts without B
  assert.strictEqual(state().game.index, 1);
  assert.strictEqual(state().game.paused, true);
});

test('room creation is rate limited per connection', () => {
  const rooms = new RoomManager(data);
  const ws = fakeSocket();
  for (let i = 0; i < 6; i++) rooms.handleMessage(ws, { t: 'create', name: 'x', lang: 'fr' });
  assert.strictEqual(ws.last('error').key, 'error.tooMany');
});
