// WebSocket endpoint (/ws): forwards messages to the room manager and keeps connections honest.
import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import type { RoomManager } from '../game/room-manager.ts';
import type { Socket } from '../game/types.ts';
import { log } from '../infra/log.ts';

// Heartbeat every 5 s: a phone that lost the network (no clean close) is detected within
// ~10 s so the game pauses for the opponent. The small "hb" message lets the browser
// notice a dead connection too and reconnect by itself.
const HEARTBEAT_MS = 5000;
const HB = JSON.stringify({ t: 'hb' });

type Client = WebSocket & Socket & { isAlive: boolean };

export function attachSocketServer(server: Server, rooms: RoomManager): WebSocketServer {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4 * 1024 });
  let clientSeq = 0;

  wss.on('connection', (socket, req) => {
    const ws = socket as Client;
    ws.id = `c${++clientSeq}`;
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    log.debug('client connected', { client: ws.id, ip, clients: wss.clients.size });
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('message', (raw) => {
      let msg: unknown;
      try { msg = JSON.parse(String(raw)); } catch { return log.warn('invalid message', { client: ws.id, ip }); }
      rooms.handleMessage(ws, msg);
    });
    ws.on('error', (e) => log.warn('socket error', { client: ws.id, error: e.message }));
    ws.on('close', (code) => {
      log.debug('client disconnected', { client: ws.id, code, clients: wss.clients.size });
      rooms.handleClose(ws);
    });
  });

  setInterval(() => {
    for (const socket of wss.clients) {
      const ws = socket as Client;
      if (!ws.isAlive) {
        log.debug('client timed out', { client: ws.id });
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
      ws.send(HB);
    }
  }, HEARTBEAT_MS).unref();

  return wss;
}
