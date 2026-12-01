// Game rooms: lobby -> playing (same flag for everyone, synchronized) -> results.
//
// Answers stay on the server; with feedback "live", each player only learns their own result.
// This file orchestrates connections, actions and the round clock; the rules live in
// ./constants, grading in ./grading, what clients see in ./view, results in ./results and
// save/restore in ./persistence. Incoming messages are untrusted: every field is checked.
import type { Continent, CountOption, FeedbackMode, Mode, ServerMessage } from '../../shared/protocol.ts';
import type { Country, Library } from '../data/library.ts';
import { log } from '../infra/log.ts';
import type { Store } from '../infra/store.ts';
import * as C from './constants.ts';
import * as random from './random.ts';
import { gradePick, gradeText, timedOut } from './grading.ts';
import { buildResults, logResults, missedCodes } from './results.ts';
import { feedbackMessage, isOnline, publicState } from './view.ts';
import { BOT_LEVELS, isBotLevel, planMove } from './bot.ts';
import * as persistence from './persistence.ts';
import type { Player, PlayingRoom, Room, SavedRoom, Socket } from './types.ts';

type Incoming = Record<string, unknown>;
type Handler = (ws: Socket, msg: Incoming) => string | void;
interface Context { room: Room; player: Player }

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const cleanName = (name: unknown, fallback: string): string =>
  str(name).replace(/\s+/g, ' ').trim().slice(0, 20) || fallback;
const anyoneOffline = (room: Room): boolean => [...room.players.values()].some((p) => !isOnline(room, p));
const humansOf = (room: Room): Player[] => [...room.players.values()].filter((p) => p.kind === 'human');
const isPlaying = (room: Room): room is PlayingRoom => room.phase === 'playing' && !!room.game;

function send(ws: Socket, msg: ServerMessage): void {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}

export class RoomManager {
  readonly data: Library;
  readonly store: Store<SavedRoom> | null;
  readonly rooms = new Map<string, Room>();
  // Multiplies the bots' thinking time: 1 in production, 0 in tests (answer at once).
  private readonly botDelayScale: number;

  constructor(data: Library, { store, botDelayScale = 1 }: { store?: Store<SavedRoom>; botDelayScale?: number } = {}) {
    this.data = data;
    this.store = store ?? null;
    this.botDelayScale = botDelayScale;
    if (this.store) {
      for (const room of persistence.restore(this.store.load(), data)) this.rooms.set(room.code, room);
      if (this.rooms.size) log.info('rooms restored', { rooms: this.rooms.size, file: this.store.file });
    }
    setInterval(() => this.cleanup(), 10 * 60 * 1000).unref();
  }

  // ---- connection entry points -------------------------------------------

  private readonly handlers: Record<string, Handler> = {
    create: (ws, m) => this.create(ws, m),
    join: (ws, m) => this.join(ws, m),
    resume: (ws, m) => this.resume(ws, m),
    settings: (ws, m) => this.updateSettings(ws, m),
    start: (ws) => this.start(ws),
    answer: (ws, m) => this.answer(ws, m),
    stop: (ws) => this.stop(ws),
    lobby: (ws) => this.backToLobby(ws),
    leave: (ws, m) => this.leave(ws, m),
    replay: (ws) => this.replay(ws),
    addBot: (ws, m) => this.addBot(ws, m),
    addAi: (ws, m) => this.addAi(ws, m),
    removePlayer: (ws, m) => this.removePlayer(ws, m),
  };

  handleMessage(ws: Socket, msg: unknown): void {
    const m = (msg && typeof msg === 'object' ? msg : {}) as Incoming;
    const type = str(m.t);
    const handler = Object.hasOwn(this.handlers, type) ? this.handlers[type] : undefined;
    if (!handler) return log.debug('unknown message', { t: type, client: ws.id });
    let error: string | void;
    try {
      error = handler(ws, m);
    } catch (e) {
      const err = e as Error;
      log.error('action crashed', { action: type, client: ws.id, room: ws.ctx?.code, error: err.stack || err.message });
      error = 'error.generic';
    }
    if (typeof error === 'string') {
      log.warn('action refused', { action: type, reason: error, code: str(m.code), client: ws.id });
      send(ws, { t: 'error', key: error });
    }
  }

  handleClose(ws: Socket): void {
    const ctx = this.context(ws);
    if (!ctx) return;
    const { room, player } = ctx;
    player.sockets.delete(ws);
    if (!player.sockets.size) {
      log.scope(room.code).info('player disconnected', { player: player.name, phase: room.phase });
      // Pause the game if they don't come back quickly (a refresh takes ~1 s).
      if (room.phase === 'playing') {
        setTimeout(() => this.safely(room, 'pause', () => {
          if (isPlaying(room) && !player.sockets.size && this.rooms.has(room.code)) {
            this.pause(room);
            this.broadcast(room);
          }
        }), C.PAUSE_AFTER_MS).unref();
      }
    }
    this.broadcast(room);
  }

  // Save everything right now (called on shutdown).
  flush(): void {
    this.save();
    this.store?.flush();
  }

  // ---- actions (return an error key, or nothing on success) ---------------

  private create(ws: Socket, { name, lang }: Incoming): string | void {
    if (!this.data.hasLanguage(lang)) return 'error.generic';
    // Flood guard: a few rooms per connection per minute, and a global cap.
    const now = Date.now();
    ws.creates = (ws.creates || []).filter((at) => now - at < 60_000);
    if (ws.creates.length >= C.MAX_CREATES_PER_MINUTE || this.rooms.size >= C.MAX_ROOMS) return 'error.tooMany';
    ws.creates.push(now);
    this.detach(ws);
    const code = random.roomCode(this.rooms);
    const room: Room = {
      code, phase: 'lobby', hostId: null, players: new Map(),
      settings: { ...C.DEFAULT_SETTINGS }, game: null, results: null, lastActivity: now, timer: null, botTimers: [],
    };
    this.rooms.set(code, room);
    const player = this.addPlayer(room, ws, name, lang);
    room.hostId = player.id;
    log.scope(code).info('room created', { host: player.name, lang, rooms: this.rooms.size });
    this.broadcast(room);
  }

  // Joins a lobby, or takes back the seat of a disconnected player with the same name —
  // this is how a game is resumed from another device.
  private join(ws: Socket, { code, name, lang }: Incoming): string | void {
    const room = this.rooms.get(str(code).toUpperCase().trim());
    if (!room) return 'error.roomNotFound';
    if (!this.data.hasLanguage(lang)) return 'error.generic';

    // Taking back a seat needs the same name: anyone who only knows the code can't grab it.
    const wanted = cleanName(name, '').toLowerCase();
    const offline = humansOf(room).filter((p) => p.sockets.size === 0);
    const canAddNew = room.phase === 'lobby' && room.players.size < C.MAX_PLAYERS;
    const seat = wanted ? offline.find((p) => p.name.toLowerCase() === wanted) : undefined;

    this.detach(ws);
    if (seat) {
      seat.token = random.token(); // the old device loses the seat
      seat.lang = lang;
      seat.name = cleanName(name, seat.name);
      this.attach(ws, room, seat);
      log.scope(room.code).info('player resumed seat', { player: seat.name, lang, phase: room.phase });
      return this.broadcast(room);
    }
    if (!canAddNew) return room.phase === 'lobby' ? 'error.roomFull' : 'error.gameInProgress';
    const player = this.addPlayer(room, ws, name, lang);
    log.scope(room.code).info('player joined', { player: player.name, lang, players: room.players.size });
    this.broadcast(room);
  }

  // Reconnect after a page reload / network drop, using the secret player token.
  // `soft`: a session remembered by the browser (not this tab's own) — only reclaim the seat
  // if that player is really offline, so a second tab on the same computer can still join.
  private resume(ws: Socket, { code, token, soft }: Incoming): void {
    const ctx = this.contextFromToken(code, token);
    if (!ctx) {
      log.debug('resume failed', { code: str(code), client: ws.id });
      return send(ws, { t: 'resumeFailed', reason: 'gone' });
    }
    const { room, player } = ctx;
    if (soft === true && player.sockets.size) return send(ws, { t: 'resumeFailed', reason: 'inUse' });
    const wasOffline = player.sockets.size === 0;
    this.attach(ws, room, player);
    if (wasOffline) log.scope(room.code).info('player reconnected', { player: player.name, phase: room.phase });
    this.broadcast(room);
  }

  private updateSettings(ws: Socket, patch: Incoming): void {
    const ctx = this.context(ws);
    if (!ctx || ctx.room.phase !== 'lobby' || ctx.room.hostId !== ctx.player.id) return;
    const s = ctx.room.settings;
    const continents = new Set<string>(this.data.countries.map((c) => c.continent));
    if (patch.continent === 'all' || (typeof patch.continent === 'string' && continents.has(patch.continent))) {
      s.continent = patch.continent as Continent | 'all';
    }
    if (C.COUNT_OPTIONS.includes(patch.count as CountOption)) s.count = patch.count as CountOption;
    if (C.TIMER_OPTIONS.includes(patch.timer as number)) s.timer = patch.timer as number;
    if (C.FEEDBACK_OPTIONS.includes(patch.feedback as FeedbackMode)) s.feedback = patch.feedback as FeedbackMode;
    if (C.MODE_OPTIONS.includes(patch.mode as Mode)) s.mode = patch.mode as Mode;
    if (typeof patch.mapHints === 'boolean') s.mapHints = patch.mapHints;
    this.broadcast(ctx.room);
  }

  private start(ws: Socket): string | void {
    const ctx = this.context(ws);
    if (!ctx || ctx.room.phase !== 'lobby' || ctx.room.hostId !== ctx.player.id) return;
    const { room } = ctx;
    if (room.players.size < C.MIN_PLAYERS) return 'error.needPlayers';
    if (anyoneOffline(room)) return 'error.opponentOffline';
    const { mode, continent, count, timer, feedback } = room.settings;
    let pool = this.data.countries.filter((c) => (continent === 'all' || c.continent === continent)
      && (mode !== 'map' || this.data.onMap(c.code)));
    if (!pool.length) return 'error.noCountries';
    pool = random.shuffle(pool);
    if (count !== 'all') pool = pool.slice(0, count);
    log.scope(room.code).info('game started', {
      mode, flags: pool.length, region: continent, timer: timer ? `${timer}s` : 'off', feedback,
      players: [...room.players.values()].map((p) => `${p.name}(${p.lang})`).join(','),
    });
    this.beginGame(room, pool, false);
  }

  // From the results screen: a new game with only the countries someone got wrong.
  private replay(ws: Socket): string | void {
    const ctx = this.context(ws);
    if (!ctx || ctx.room.phase !== 'results' || !ctx.room.results) return;
    const { room } = ctx;
    if (anyoneOffline(room)) return 'error.opponentOffline';
    const byCode = new Map(this.data.countries.map((c) => [c.code, c]));
    const missed = missedCodes(ctx.room.results)
      .map((code) => byCode.get(code))
      .filter((c): c is Country => !!c && (room.settings.mode !== 'map' || this.data.onMap(c.code)));
    if (!missed.length) return 'error.noMistakes';
    log.scope(room.code).info('replaying mistakes', { flags: missed.length, by: ctx.player.name });
    this.beginGame(room, random.shuffle(missed), true);
  }

  // `as`: the host's browser answering for the AI model it drives (and for nobody else).
  private answer(ws: Socket, { round, text, passed, pick, as }: Incoming): void {
    const ctx = this.context(ws);
    if (!ctx || !isPlaying(ctx.room)) return;
    const room = ctx.room as PlayingRoom;
    let player = ctx.player;
    if (as !== undefined) {
      const seat = room.players.get(str(as));
      if (!seat || seat.kind !== 'ai' || seat.ownerId !== ctx.player.id) return;
      player = seat;
    }
    if (round !== room.game.index) return; // stale
    this.recordAnswer(room, player, { text, passed, pick });
  }

  private recordAnswer(room: PlayingRoom, player: Player, { text, passed, pick }: Incoming): void {
    const game = room.game;
    if (game.answers[game.index][player.id]) return; // duplicate
    if (game.deadline && Date.now() > game.deadline + C.TIMER_GRACE_MS) return; // too late, timeUp handles it
    const i = game.index;
    const country = game.order[i];
    const a = room.settings.mode === 'map'
      ? gradePick(this.data, country.code, player.lang, passed === true ? null : pick)
      : gradeText(this.data, country.code, player.lang, passed === true ? '' : text);
    game.answers[i][player.id] = a;
    log.scope(room.code).debug('answer', {
      round: i + 1, flag: country.code, player: player.name, result: a.passed ? 'passed' : a.kind, text: a.text,
    });
    this.sendFeedback(room, player, i);
    if ([...room.players.keys()].every((id) => game.answers[i][id])) return this.advance(room);
    this.broadcast(room);
  }

  // ---- opponents: the built-in bot, or an AI model driven by the host's browser ----

  private hostInLobby(ws: Socket): Context | null {
    const ctx = this.context(ws);
    return ctx && ctx.room.phase === 'lobby' && ctx.room.hostId === ctx.player.id ? ctx : null;
  }

  private addBot(ws: Socket, { level }: Incoming): string | void {
    const ctx = this.hostInLobby(ws);
    if (!ctx || !isBotLevel(level)) return;
    if (ctx.room.players.size >= C.MAX_PLAYERS) return 'error.roomFull';
    const bot: Player = {
      id: random.playerId(), token: random.token(), name: BOT_LEVELS[level].name,
      lang: ctx.player.lang, sockets: new Set(), kind: 'bot', level,
    };
    ctx.room.players.set(bot.id, bot);
    log.scope(ctx.room.code).info('bot added', { level, by: ctx.player.name });
    this.broadcast(ctx.room);
  }

  // The model's name only: the API key stays in the host's browser and never comes here.
  private addAi(ws: Socket, { label }: Incoming): string | void {
    const ctx = this.hostInLobby(ws);
    if (!ctx) return;
    if (ctx.room.players.size >= C.MAX_PLAYERS) return 'error.roomFull';
    const ai: Player = {
      id: random.playerId(), token: random.token(), name: cleanName(label, 'AI'),
      lang: ctx.player.lang, sockets: new Set(), kind: 'ai', ownerId: ctx.player.id,
    };
    ctx.room.players.set(ai.id, ai);
    log.scope(ctx.room.code).info('ai model added', { model: ai.name, by: ctx.player.name });
    this.broadcast(ctx.room);
  }

  private removePlayer(ws: Socket, { id }: Incoming): void {
    const ctx = this.hostInLobby(ws);
    const seat = ctx?.room.players.get(str(id));
    if (!ctx || !seat || seat.kind === 'human') return;
    ctx.room.players.delete(seat.id);
    this.broadcast(ctx.room);
  }

  private stop(ws: Socket): void {
    const ctx = this.context(ws);
    if (!ctx || !isPlaying(ctx.room)) return;
    this.finish(ctx.room, ctx.player.id);
  }

  private backToLobby(ws: Socket): void {
    const ctx = this.context(ws);
    if (!ctx || ctx.room.phase !== 'results') return;
    this.clearTimer(ctx.room);
    ctx.room.phase = 'lobby';
    ctx.room.game = null;
    ctx.room.results = null;
    this.broadcast(ctx.room);
  }

  // `code` + `token` let a "leave" queued while offline still find its player after reconnecting.
  private leave(ws: Socket, { code, token }: Incoming): void {
    const ctx = this.context(ws) || this.contextFromToken(code, token);
    if (!ctx) return;
    const { room, player } = ctx;
    if (isPlaying(room)) this.finish(room, player.id);
    room.players.delete(player.id);
    // An AI model leaves with the browser that drives it.
    for (const seat of [...room.players.values()]) {
      if (seat.kind === 'ai' && seat.ownerId === player.id) room.players.delete(seat.id);
    }
    for (const s of player.sockets) s.ctx = null;
    log.scope(room.code).info('player left', { player: player.name, players: room.players.size });
    const humans = humansOf(room);
    if (!humans.length) {
      this.deleteRoom(room);
      return void log.scope(room.code).info('room closed', { rooms: this.rooms.size });
    }
    if (room.hostId === player.id) room.hostId = humans[0].id;
    this.broadcast(room);
  }

  // Flag file behind /g/<game id>/<round>: only the current flag and the next one (preload).
  flagFileFor(gameId: string, index: number): string | null {
    for (const room of this.rooms.values()) {
      const game = room.game;
      if (!game || game.id !== gameId || room.phase !== 'playing') continue;
      if (!Number.isInteger(index) || index < 0 || index > game.index + 1) return null;
      return game.order[index]?.flag || null;
    }
    return null;
  }

  // ---- rounds & clock --------------------------------------------------------

  private beginGame(room: Room, pool: Country[], replay: boolean): void {
    room.game = { id: random.gameId(), order: pool, index: 0, answers: pool.map(() => ({})), deadline: null, replay };
    room.results = null;
    room.phase = 'playing';
    this.startRound(room as PlayingRoom);
    this.broadcast(room);
  }

  // Starts the clock for the current flag (full time, or `ms` when resuming after a pause).
  private startRound(room: PlayingRoom, ms?: number): void {
    const game = room.game;
    this.clearTimer(room);
    game.paused = false;
    game.pausedRemaining = null;
    const seconds = room.settings.timer;
    const duration = ms ?? seconds * 1000;
    game.deadline = seconds ? Date.now() + duration : null;
    // Someone already offline when the round starts (answered, then dropped): pause right away.
    if (anyoneOffline(room)) return this.pause(room);
    this.scheduleBots(room);
    if (!seconds) return;
    const round = game.index;
    room.timer = setTimeout(() => this.safely(room, 'timer', () => this.timeUp(room, round)), duration + C.TIMER_GRACE_MS);
    room.timer.unref(); // the HTTP server keeps the process alive, not pending rounds
  }

  // Time is over: everyone who hasn't answered gets "timeout", then next flag.
  private timeUp(room: PlayingRoom, round: number): void {
    room.timer = null;
    if (!isPlaying(room) || room.game.index !== round || !this.rooms.has(room.code)) return;
    // Someone just dropped: don't count it as "time is up" for them, pause instead.
    if (anyoneOffline(room)) {
      this.pause(room);
      return this.broadcast(room);
    }
    const answers = room.game.answers[round];
    const late = [...room.players.values()].filter((p) => !answers[p.id]);
    for (const p of late) {
      answers[p.id] = timedOut();
      this.sendFeedback(room, p, round);
    }
    log.scope(room.code).debug('time up', { round: round + 1, late: late.map((p) => p.name).join(',') });
    this.advance(room);
  }

  private advance(room: PlayingRoom): void {
    const game = room.game;
    game.index++;
    if (game.index >= game.order.length) return this.finish(room, null);
    this.startRound(room);
    this.broadcast(room);
  }

  // A player is offline: freeze the clock (keeping the time left) until everyone is back.
  private pause(room: PlayingRoom): void {
    const game = room.game;
    if (game.paused) return;
    game.pausedRemaining = game.deadline ? Math.max(0, game.deadline - Date.now()) : null;
    this.clearTimer(room);
    game.deadline = null;
    game.paused = true;
    const away = [...room.players.values()].filter((p) => !p.sockets.size).map((p) => p.name);
    log.scope(room.code).info('game paused', { round: game.index + 1, waitingFor: away.join(',') });
  }

  // Everyone is back: restart the clock with the time that was left.
  private resumeIfReady(room: Room): void {
    if (!isPlaying(room) || !room.game.paused || anyoneOffline(room)) return;
    const left = room.game.pausedRemaining == null ? undefined : Math.max(room.game.pausedRemaining, C.MIN_RESUME_MS);
    this.startRound(room, left);
    log.scope(room.code).info('game resumed', { round: room.game.index + 1 });
  }

  private clearTimer(room: Room): void {
    if (room.timer) clearTimeout(room.timer);
    room.timer = null;
    for (const timer of room.botTimers) clearTimeout(timer);
    room.botTimers = [];
  }

  // Each bot answers the current flag after its own thinking time (see ./bot.ts).
  private scheduleBots(room: PlayingRoom): void {
    const game = room.game;
    const round = game.index;
    for (const bot of room.players.values()) {
      if (bot.kind !== 'bot' || !bot.level || game.answers[round][bot.id]) continue;
      const move = planMove({
        level: bot.level, country: game.order[round], mode: room.settings.mode, lang: bot.lang,
        timeLeftMs: game.deadline ? game.deadline - Date.now() : null, data: this.data,
      });
      const timer = setTimeout(() => this.safely(room, 'bot', () => {
        if (!isPlaying(room) || room.game.index !== round || room.game.paused || !this.rooms.has(room.code)) return;
        this.recordAnswer(room, bot, { ...move });
      }), Math.round(move.delayMs * this.botDelayScale));
      timer.unref();
      room.botTimers.push(timer);
    }
  }

  private finish(room: PlayingRoom, stoppedById: string | null): void {
    this.clearTimer(room);
    room.results = buildResults(room, this.data, stoppedById);
    room.phase = 'results';
    logResults(room.code, room.results);
    this.broadcast(room);
  }

  // "live" feedback: tell only this player whether they were right, with the expected name.
  private sendFeedback(room: PlayingRoom, player: Player, round: number): void {
    if (room.settings.feedback !== 'live') return;
    const msg = feedbackMessage(room, player, round, this.data);
    for (const s of player.sockets) send(s, msg);
  }

  // Timer callbacks run outside handleMessage's try/catch: never let one crash the server.
  private safely(room: Room, what: string, fn: () => void): void {
    try {
      fn();
    } catch (e) {
      const err = e as Error;
      log.scope(room.code).error(`${what} crashed`, { error: err.stack || err.message });
    }
  }

  // ---- players & sockets -------------------------------------------------------

  private addPlayer(room: Room, ws: Socket, name: unknown, lang: string): Player {
    const player: Player = {
      id: random.playerId(),
      token: random.token(),
      name: cleanName(name, this.data.languages[lang].ui.defaultName),
      lang,
      sockets: new Set(),
      kind: 'human',
    };
    room.players.set(player.id, player);
    this.attach(ws, room, player);
    return player;
  }

  private attach(ws: Socket, room: Room, player: Player): void {
    this.detach(ws);
    // One live connection per player: an older one (other tab, zombie socket of a page the
    // browser kept in cache) would otherwise make a gone player look connected.
    for (const old of player.sockets) {
      old.ctx = null;
      try { old.close(4000, 'replaced'); } catch { /* already closed */ }
    }
    player.sockets.clear();
    ws.ctx = { code: room.code, playerId: player.id };
    player.sockets.add(ws);
    send(ws, { t: 'joined', code: room.code, token: player.token, playerId: player.id, lang: player.lang });
    this.resumeIfReady(room);
  }

  // A socket belongs to at most one player at a time.
  private detach(ws: Socket): void {
    const ctx = this.context(ws);
    if (ctx) ctx.player.sockets.delete(ws);
    ws.ctx = null;
  }

  private context(ws: Socket): Context | null {
    const room = ws.ctx ? this.rooms.get(ws.ctx.code) : undefined;
    const player = room && ws.ctx ? room.players.get(ws.ctx.playerId) : undefined;
    if (!room || !player) return null;
    room.lastActivity = Date.now();
    return { room, player };
  }

  private contextFromToken(code: unknown, token: unknown): Context | null {
    if (typeof code !== 'string' || typeof token !== 'string') return null;
    const room = this.rooms.get(code.toUpperCase());
    const player = room && [...room.players.values()].find((p) => p.token === token);
    return room && player ? { room, player } : null;
  }

  // ---- broadcast, persistence, cleanup ------------------------------------------

  private broadcast(room: Room): void {
    const msg: ServerMessage = { t: 'state', room: publicState(room) };
    for (const p of room.players.values()) for (const s of p.sockets) send(s, msg);
    this.save();
  }

  private save(): void {
    this.store?.save(() => persistence.snapshot(this.rooms));
  }

  private deleteRoom(room: Room): void {
    this.clearTimer(room);
    this.rooms.delete(room.code);
    this.save();
  }

  private cleanup(): void {
    const now = Date.now();
    for (const room of [...this.rooms.values()]) {
      const online = humansOf(room).some((p) => p.sockets.size);
      if (!online && now - room.lastActivity > C.ROOM_TTL_MS) {
        this.deleteRoom(room);
        log.scope(room.code).info('room expired', { phase: room.phase });
      }
    }
  }
}
