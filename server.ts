// Entry point: wires the flag library, the game rooms, HTTP and WebSocket together.
//
//   shared/        types shared with the browser (protocol)
//   src/data/      flag library (countries, languages, map) + answer grading
//   src/game/      rooms, rounds, results, persistence
//   src/http/      static files and JSON API
//   src/realtime/  WebSocket endpoint
//   src/infra/     logging and on-disk storage
//
// Runs as-is with Node ≥ 22.18 (built-in TypeScript type stripping): `node server.ts`.
import http from 'node:http';
import path from 'node:path';
import { log } from './src/infra/log.ts';
import { createStore } from './src/infra/store.ts';
import { load } from './src/data/library.ts';
import { RoomManager } from './src/game/room-manager.ts';
import type { SavedRoom } from './src/game/types.ts';
import { createRouter } from './src/http/routes.ts';
import { missingBuild } from './src/http/static.ts';
import { attachSocketServer } from './src/realtime/socket-server.ts';

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(import.meta.dirname, 'public');
// Where games are saved: /state in the container (see Dockerfile); locally ./.state
const STATE_DIR = process.env.STATE_DIRECTORY || path.join(import.meta.dirname, '.state');

let rooms: RoomManager | null = null;

process.on('uncaughtException', (e) => {
  log.error('uncaught exception', { error: e.stack || e.message });
  try { rooms?.flush(); } catch { /* nothing to save */ }
  process.exit(1); // Docker (restart: unless-stopped) starts it again
});
process.on('unhandledRejection', (e) => log.error('unhandled rejection', { error: (e as Error)?.stack || e }));

// Without the built browser app, every page would be a 404: say so and stop.
const unbuilt = missingBuild(PUBLIC_DIR);
if (unbuilt) {
  log.error('the browser app is not built', { problem: unbuilt });
  process.exit(1);
}

const data = load();
// Tests and local demos can speed the computer opponent up (0.05 = twenty times faster).
const botScale = Number(process.env.BOT_DELAY_SCALE ?? 1);
const botDelayScale = Number.isFinite(botScale) && botScale >= 0 && botScale <= 1 ? botScale : 1;
const manager = new RoomManager(data, { store: createStore<SavedRoom>(STATE_DIR), botDelayScale });
rooms = manager;

const server = http.createServer(createRouter({ data, rooms: manager, publicDir: PUBLIC_DIR }));
attachSocketServer(server, manager);

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    manager.flush();
    log.info('shutting down, rooms saved', { signal, rooms: manager.rooms.size });
    process.exit(0);
  });
}

server.on('error', (e) => {
  log.error('server failed to start', { port: PORT, error: e.message });
  process.exit(1);
});

server.listen(PORT, () => {
  log.info(`Flag Atlas running on http://localhost:${PORT}`, {
    countries: data.countries.length,
    languages: Object.keys(data.languages).join(','),
    level: process.env.LOG_LEVEL || 'info',
  });
});
