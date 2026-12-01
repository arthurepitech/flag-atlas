// End-to-end: two WebSocket players against a real server process.
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import { spawn, type ChildProcess } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

// Server messages are asserted field by field; `any` keeps the test code short.
type Msg = any;

const PORT = 3999;
let server: ChildProcess;

before(async () => {
  server = spawn(process.execPath, [path.join(import.meta.dirname, '..', 'server.ts')], {
    env: { ...process.env, PORT: String(PORT), STATE_DIRECTORY: `${os.tmpdir()}/flag-atlas-test-${process.pid}` },
  });
  await new Promise<void>((resolve, reject) => {
    server.stdout!.on('data', (d: Buffer) => { if (String(d).includes('running')) resolve(); });
    server.on('exit', reject);
  });
});

after(() => server.kill());

function client() {
  const ws = new WebSocket(`ws://localhost:${PORT}/ws`);
  const waiters: { pred: (m: Msg) => boolean; resolve: (m: Msg) => void }[] = [];
  ws.on('message', (raw) => {
    const msg: Msg = JSON.parse(String(raw));
    for (const w of [...waiters]) if (w.pred(msg)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(msg); }
  });
  return {
    open: () => new Promise<void>((r) => ws.on('open', () => r())),
    send: (m: object) => ws.send(JSON.stringify(m)),
    // Next message (received from now on) that matches.
    next: (pred: (m: Msg) => boolean) => new Promise<Msg>((resolve) => waiters.push({ pred, resolve })),
    close: () => ws.close(),
  };
}

const statePhase = (phase: string, extra: (room: Msg) => boolean = () => true) =>
  (m: Msg) => m.t === 'state' && m.room.phase === phase && extra(m.room);

test('two players play synchronized rounds and see results only at the end', async () => {
  const a = client();
  const b = client();
  await Promise.all([a.open(), b.open()]);

  const aJoined = a.next((m) => m.t === 'joined');
  a.send({ t: 'create', name: 'Arthur', lang: 'fr' });
  const { code, playerId: aId } = await aJoined;

  const lobbyWith2 = a.next(statePhase('lobby', (r) => r.players.length === 2));
  const bJoined = b.next((m) => m.t === 'joined');
  b.send({ t: 'join', code, name: 'Max', lang: 'de' });
  const { playerId: bId } = await bJoined;
  await lobbyWith2;

  a.send({ t: 'settings', continent: 'europe', count: 10 });
  await a.next(statePhase('lobby', (r) => r.settings.count === 10));
  const aPlaying = a.next(statePhase('playing'));
  const bPlaying = b.next(statePhase('playing'));
  a.send({ t: 'start' });
  const [sa, sb] = await Promise.all([aPlaying, bPlaying]);
  assert.strictEqual(sa.room.game.total, 10);
  assert.strictEqual(sa.room.game.flag, sb.room.game.flag, 'both players see the same flag');
  assert.strictEqual(sa.room.results, null);

  // Round 0: A answers -> still round 0 and no answer leaked; B passes -> round 1.
  const afterA = b.next(statePhase('playing', (r) => r.game.submitted[aId]));
  a.send({ t: 'answer', round: 0, text: 'France' });
  const mid = await afterA;
  assert.strictEqual(mid.room.game.index, 0);
  assert.ok(!JSON.stringify(mid).includes('France'), 'answers are not revealed live');

  const round1 = a.next(statePhase('playing', (r) => r.game.index === 1));
  b.send({ t: 'answer', round: 0, passed: true });
  await round1;

  // Round 1: only A answers, then B stops the game.
  a.send({ t: 'answer', round: 1, text: 'zzz' });
  await b.next(statePhase('playing', (r) => r.game.submitted[aId]));
  const results = a.next(statePhase('results'));
  b.send({ t: 'stop' });
  const { room } = await results;

  assert.strictEqual(room.results.stoppedBy, 'Max');
  assert.strictEqual(room.results.rounds.length, 2, 'only rounds someone answered are revealed');
  assert.strictEqual(room.results.rounds[0].answers[bId].passed, true);
  assert.strictEqual(room.results.rounds[1].answers[aId].correct, false);
  assert.ok(room.results.rounds[0].names.fr && room.results.rounds[0].names.de, 'names in both languages');

  // Rematch goes back to the lobby with the same players.
  const lobbyAgain = b.next(statePhase('lobby'));
  a.send({ t: 'lobby' });
  assert.strictEqual((await lobbyAgain).room.players.length, 2);

  a.close();
  b.close();
});

test('join errors and reconnection', async () => {
  const a = client();
  const b = client();
  const c = client();
  await Promise.all([a.open(), b.open(), c.open()]);

  const notFound = a.next((m) => m.t === 'error');
  a.send({ t: 'join', code: 'ZZZZ', name: 'x', lang: 'fr' });
  assert.strictEqual((await notFound).key, 'error.roomNotFound');

  const aJoined = a.next((m) => m.t === 'joined');
  a.send({ t: 'create', name: 'A', lang: 'fr' });
  const { code, token } = await aJoined;
  const bJoined = b.next((m) => m.t === 'joined');
  b.send({ t: 'join', code, name: 'B', lang: 'de' });
  await bJoined;

  // A third player is welcome: a room has up to 16 seats.
  const third = c.next((m) => m.t === 'state' && m.room.players.length === 3);
  c.send({ t: 'join', code, name: 'C', lang: 'en' });
  assert.deepStrictEqual((await third).room.players.map((p: Msg) => p.name), ['A', 'B', 'C']);

  // A drops and comes back with its token.
  const offline = b.next(statePhase('lobby', (r) => r.players.some((p: Msg) => !p.connected)));
  a.close();
  await offline;
  const a2 = client();
  await a2.open();
  const back = b.next(statePhase('lobby', (r) => r.players.every((p: Msg) => p.connected)));
  a2.send({ t: 'resume', code, token });
  await back;

  a2.close();
  b.close();
  c.close();
});

test('flags and API are served', async () => {
  const base = `http://localhost:${PORT}`;
  const langs = (await (await fetch(`${base}/api/languages`)).json()) as Msg[];
  assert.deepStrictEqual(langs.map((l: Msg) => l.code).sort(), ['de', 'en', 'fr']);
  assert.strictEqual((await fetch(`${base}/flags/fr.svg`)).status, 200);
  assert.strictEqual((await fetch(`${base}/flags/..%2Fcountries.json`)).status, 404);
  assert.strictEqual((await fetch(`${base}/`)).status, 200);
});

test('hostile HTTP requests do not crash the server', async () => {
  const base = `http://localhost:${PORT}`;
  for (const p of ['/%00', '/api/lang/__proto__', '/api/lang/constructor', '/g/zz/0', '/flags/%2e%2e%2fserver.js']) {
    const res = await fetch(base + p);
    assert.ok(res.status === 404 || res.status === 500, `${p} -> ${res.status}`);
  }
  assert.strictEqual((await fetch(`${base}/healthz`)).status, 200, 'still alive');
});
